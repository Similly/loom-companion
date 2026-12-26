// SPDX-License-Identifier: MPL-2.0
import AVFoundation
import LoomKit

/// The serial playback queue owns transport, voice state and the running graph.
/// Neither UI updates nor disk access are part of the clock-to-trigger path.
final class Playback: @unchecked Sendable {
    enum Update {
        case step(Int?, Double?)
        case hit(Int)
        case waitingForDownbeat(Bool)
        case gate(LoopGate.State)
        case failure(String)
    }

    private let queue = DispatchQueue(label: "loom.playback", qos: .userInteractive)
    private let engine = AVAudioEngine()
    private let nodes = (0...16).map { _ in AVAudioPlayerNode() }
    private static let format = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 1)!
    private var buffers: [Int: AVAudioPCMBuffer] = [:]
    private var pattern = Performance()
    private var clock = BeatClock()
    private var local: DispatchSourceTimer?
    private var step = 0
    private var lastTick = 0.0
    private var awaitingDownbeat = false
    private var gate = LoopGate()
    private var solos = Set<Int>()
    private var loopVoices = Set<Int>()
    private var selectedChannel: Int?
    func resetTarget() { queue.async { self.selectedChannel = nil } }
    private var needsReconnect = false
    private var configObserver: NSObjectProtocol?
    var report: ((Update) -> Void)?

    init() {
        for node in nodes {
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: Self.format)
        }
        engine.mainMixerNode.outputVolume = 0.8
        configObserver = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
        ) { [weak self] _ in
            self?.reconfigure()
        }
    }

    deinit {
        if let configObserver { NotificationCenter.default.removeObserver(configObserver) }
    }

    static func buffer(_ samples: ArraySlice<Float>, rate: Int) throws -> AVAudioPCMBuffer {
        let target = Self.format
        let capacity = Int(ceil(Double(samples.count) * target.sampleRate / Double(rate)))
        guard !samples.isEmpty, capacity < 6_000_000,
              let source = AVAudioFormat(standardFormatWithSampleRate: Double(rate), channels: 1),
              let input = AVAudioPCMBuffer(pcmFormat: source, frameCapacity: AVAudioFrameCount(samples.count)),
              let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: AVAudioFrameCount(capacity)),
              let converter = AVAudioConverter(from: source, to: target) else {
            throw StudioError("Der Ausschnitt kann nicht geladen werden. Bitte kürzen.")
        }
        input.frameLength = input.frameCapacity
        samples.withUnsafeBufferPointer { input.floatChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
        if rate == 48000 { return input }
        var error: NSError?
        var sent = false
        let status = converter.convert(to: out, error: &error) { _, flag in
            if sent { flag.pointee = .endOfStream; return nil }
            sent = true
            flag.pointee = .haveData
            return input
        }
        if let error { throw error }
        guard status != .error, out.frameLength > 0 else { throw StudioError("Audio-Konvertierung fehlgeschlagen.") }
        return out
    }

    func set(_ next: Performance, solos: Set<Int> = []) {
        queue.async { [self] in
            if next.tempo != pattern.tempo, let local {
                let interval = 15.0 / Double(next.tempo)
                local.schedule(deadline: .now() + interval, repeating: interval)
            }
            if pattern.follow != next.follow { halt() }
            self.solos = solos
            pattern = next
            engine.mainMixerNode.outputVolume = next.master
            for i in pattern.pads.indices where !audible(i) { nodes[i].stop() }
        }
    }

    func install(_ buffer: AVAudioPCMBuffer?, on i: Int) {
        queue.async { [self] in
            nodes[i].stop()
            buffers[i] = buffer
            if buffer != nil { prepare() }
        }
    }

    private func prepare(silent: Bool = false) {
        if engine.isRunning && !needsReconnect { return }
        do {
            let session = AVAudioSession.sharedInstance()
            if session.category != .playAndRecord && session.category != .playback {
                try session.setCategory(.playback, options: [.mixWithOthers])
            }
            try? session.setPreferredIOBufferDuration(0.005)
            try session.setActive(true)
            if needsReconnect {
                engine.stop()
                nodes.forEach { $0.stop() }
                let out = engine.outputNode.inputFormat(forBus: 0)
                if out.channelCount > 0 && out.sampleRate > 0 {
                    engine.connect(engine.mainMixerNode, to: engine.outputNode, format: out)
                }
                for node in nodes {
                    engine.connect(node, to: engine.mainMixerNode, format: Self.format)
                }
                engine.mainMixerNode.outputVolume = pattern.master
                needsReconnect = false
            }
            if !engine.isRunning { try engine.start() }
        } catch {
            needsReconnect = true
            if !silent { report?(.failure(error.localizedDescription)) }
        }
    }

    func reconfigure() {
        queue.async { [self] in
            engine.stop()
            nodes.forEach { $0.stop() }
            needsReconnect = true
            if local != nil || clock.running { prepare(silent: true) }
        }
    }

    private func audible(_ i: Int) -> Bool { !pattern.pads[i].muted && (solos.isEmpty || solos.contains(i)) }

    private func play(_ i: Int, velocity: Int = 127, time: UInt64 = 0, sequenced: Bool = false) {
        guard let buffer = buffers[i] else { return }
        if i < 16 && !audible(i) { return }
        prepare()
        guard engine.isRunning else { return }
        if sequenced { loopVoices.insert(i) } else { loopVoices.remove(i) }
        let node = nodes[i]
        node.volume = i == 16 ? 1 : pattern.pads[i].volume * Float(velocity) / 127
        let when = time > mach_absolute_time() ? AVAudioTime(hostTime: time) : nil
        node.scheduleBuffer(buffer, at: when, options: .interrupts)
        if !node.isPlaying { node.play() }
        if i < 16 && pattern.destination.local { report?(.hit(i)) }
    }

    func trigger(_ index: Int) { queue.async { self.play(index) } }

    func preview(_ audio: ArraySlice<Float>, rate: Int, loop: Bool = false) throws {
        let buffer = try Self.buffer(audio, rate: rate)
        queue.async { [self] in
            prepare()
            guard engine.isRunning else { return }
            nodes[16].stop()
            nodes[16].scheduleBuffer(buffer, at: nil, options: loop ? .loops : [])
            nodes[16].play()
        }
    }

    func silencePreview() { queue.async { self.nodes[16].stop() } }

    private func fire(_ position: Int, time: UInt64 = 0) {
        let previous = gate.state
        if gate.allows(position) {
            for i in pattern.pads.indices where pattern.pads[i].active(position) { play(i, time: time, sequenced: true) }
        }
        if previous != gate.state { report?(.gate(gate.state)) }
        report?(.step(position, local == nil ? clock.bpm : Double(pattern.tempo)))
    }

    func startLocal() {
        queue.async { [self] in
            halt()
            prepare()
            step = 0
            let timer = DispatchSource.makeTimerSource(flags: .strict, queue: queue)
            timer.schedule(deadline: .now(), repeating: 15.0 / Double(pattern.tempo), leeway: .milliseconds(1))
            timer.setEventHandler { [weak self] in
                guard let self else { return }
                self.fire(self.step % self.pattern.length)
                self.step = (self.step + 1) % 64
            }
            local = timer
            timer.resume()
        }
    }

    func midi(_ events: [PerformanceEvent], host: UInt64) {
        queue.async { [self] in
            let time = AVAudioTime.seconds(forHostTime: host == 0 ? mach_absolute_time() : host)
            for event in events {
                if case let .selectedChannel(channel) = event {
                    selectedChannel = channel
                    continue
                }
                if case let .note(_, _, velocity) = event {
                    switch pattern.route(event, selectedChannel: selectedChannel) {
                    case .sample(let i): play(i, velocity: velocity, time: host)
                    case .feedback(let i): report?(.hit(i))
                    case nil: break
                    }
                    continue
                }
                guard pattern.follow else { continue }
                if event == .start || event == .resume {
                    setWaiting(false)
                    local?.cancel()
                    local = nil
                    lastTick = ProcessInfo.processInfo.systemUptime
                }
                if event == .stop && local == nil { halt(); continue }
                if event == .tick {
                    lastTick = ProcessInfo.processInfo.systemUptime
                    if !clock.running && local == nil { setWaiting(true) }
                }
                if let index = clock.receive(event, seconds: time, length: pattern.length) { fire(index, time: host) }
            }
        }
    }

    func checkClock() {
        queue.async { [self] in
            if (clock.running || awaitingDownbeat) && ProcessInfo.processInfo.systemUptime - lastTick > 0.75 { halt() }
        }
    }

    private func setWaiting(_ waiting: Bool) {
        guard awaitingDownbeat != waiting else { return }
        awaitingDownbeat = waiting
        report?(.waitingForDownbeat(waiting))
    }

    func joinOnOne() {
        queue.async { [self] in
            guard awaitingDownbeat && pattern.follow else { return }
            setWaiting(false)
            _ = clock.receive(.start, seconds: 0)
        }
    }

    func toggleLoop() {
        queue.async { [self] in
            gate.toggle(running: local != nil || clock.running)
            if gate.state == .muted {
                for index in loopVoices { nodes[index].stop() }
                loopVoices.removeAll()
            }
            report?(.gate(gate.state))
        }
    }

    private func halt() {
        setWaiting(false)
        local?.cancel()
        local = nil
        _ = clock.receive(.stop, seconds: 0)
        nodes.forEach { $0.stop() }
        report?(.step(nil, nil))
    }

    func stop() { queue.async { self.halt() } }
    func connected() { queue.async { if self.pattern.follow { self.halt() } } }
}
