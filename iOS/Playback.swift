// SPDX-License-Identifier: MPL-2.0
import AVFoundation
import LoomKit

/// The serial playback queue owns transport, voice state and the running graph.
/// Neither UI updates nor disk access are part of the clock-to-trigger path.
final class Playback: @unchecked Sendable {
    enum Update {
        case step(Int?, Double?)
        case hit(Int)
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
    private var following = true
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

    func set(_ next: Performance) {
        queue.async { [self] in
            if next.tempo != pattern.tempo, let local {
                let interval = 15.0 / Double(next.tempo)
                local.schedule(deadline: .now() + interval, repeating: interval)
            }
            pattern = next
            for i in pattern.pads.indices where pattern.pads[i].muted { nodes[i].stop() }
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
                engine.mainMixerNode.outputVolume = 0.8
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

    private func play(_ i: Int, velocity: Int = 127, time: UInt64 = 0) {
        guard let buffer = buffers[i] else { return }
        if i < 16 && pattern.pads[i].muted { return }
        prepare()
        guard engine.isRunning else { return }
        let node = nodes[i]
        node.volume = i == 16 ? 1 : pattern.pads[i].volume * Float(velocity) / 127
        let when = time > mach_absolute_time() ? AVAudioTime(hostTime: time) : nil
        node.scheduleBuffer(buffer, at: when, options: .interrupts)
        if !node.isPlaying { node.play() }
        if i < 16 && pattern.mode != .controller { report?(.hit(i)) }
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
        for i in pattern.pads.indices where pattern.pads[i].active(position) { play(i, time: time) }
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
                self.fire(self.step)
                self.step = (self.step + 1) % 16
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
                    guard let i = pattern.route(event, selectedChannel: selectedChannel) else { continue }
                    if pattern.mode == .controller { report?(.hit(i)) }
                    else { play(i, velocity: velocity, time: host) }
                    continue
                }
                guard following else { continue }
                if event == .start || event == .resume {
                    local?.cancel()
                    local = nil
                    lastTick = ProcessInfo.processInfo.systemUptime
                }
                if event == .stop && local == nil { halt(); continue }
                if event == .tick { lastTick = ProcessInfo.processInfo.systemUptime }
                if let index = clock.receive(event, seconds: time) { fire(index, time: host) }
            }
        }
    }

    func checkClock() {
        queue.async { [self] in
            if clock.running && ProcessInfo.processInfo.systemUptime - lastTick > 0.75 { halt() }
        }
    }

    private func halt() {
        local?.cancel()
        local = nil
        _ = clock.receive(.stop, seconds: 0)
        nodes.forEach { $0.stop() }
        report?(.step(nil, nil))
    }

    func stop() { queue.async { self.halt() } }
    func follow(_ on: Bool) { queue.async { self.halt(); self.following = on } }
}
