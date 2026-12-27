// SPDX-License-Identifier: MPL-2.0
import AVFoundation
import LoomKit

/// The serial playback queue owns transport, voice state and the running graph.
/// Neither UI updates nor disk access are part of the clock-to-trigger path.
final class Playback: @unchecked Sendable {
    enum Update {
        case step(Int?, Double?)
        case bar(Double)
        case hit(Int)
        case waitingForDownbeat(Bool)
        case gate(LoopGate.State)
        case failure(String)
    }

    private let queue = DispatchQueue(label: "loom.playback", qos: .userInteractive)
    private let engine = AVAudioEngine()
    let rack = Rack()
    private let monitor = AVAudioPlayerNode()
    private static let format = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 1)!
    private var pattern = Performance()
    private var clock = BeatClock()
    private var local: DispatchSourceTimer?
    private var step = 0
    private var lastTick = 0.0
    private var awaitingDownbeat = false
    private var gate = LoopGate()
    private var midiGates = [Int:Int]()
    private var selectedChannel: Int?
    private var tracks: FMTracks?
    private var conductor: Conductor?
    func resetTarget() { queue.async { self.selectedChannel = nil; self.tracks = nil; self.conductor = nil; self.rack.harmony(nil) } }
    private var needsReconnect = false
    private var configObserver: NSObjectProtocol?
    var report: ((Update) -> Void)?

    init() {
        let source = rack.source()
        engine.attach(source)
        engine.connect(source, to: engine.mainMixerNode, format: AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 2)!)
        engine.attach(monitor)
        engine.connect(monitor, to: engine.mainMixerNode, format: Self.format)
        monitor.volume = 0.8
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
            pattern = next
            rack.set(next, solos: solos)
            if !clock.running { rack.tempo(Double(next.tempo)) }
            monitor.volume = next.master
        }
    }

    func install(_ clip: Clip?, on i: Int) {
        queue.async { [self] in
            rack.install(clip, slot: i)
            if clip != nil { prepare() }
        }
    }

    func activate() { queue.async { self.prepare() } }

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
                monitor.stop(); rack.stop()
                let out = engine.outputNode.inputFormat(forBus: 0)
                if out.channelCount > 0 && out.sampleRate > 0 {
                    engine.connect(engine.mainMixerNode, to: engine.outputNode, format: out)
                }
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
            monitor.stop(); rack.stop()
            needsReconnect = true
            if local != nil || clock.running { prepare(silent: true) }
        }
    }

    private func play(_ i: Int, velocity: Int = 127, time: UInt64 = 0) {
        prepare()
        if rack.start(i+pattern.offset, velocity: velocity) { report?(.hit(i)) }
    }

    func key(_ note: Int, sample: Int, root: Int, velocity: Int) {
        queue.async { [self] in
            prepare()
            rack.start(sample+pattern.offset,velocity:velocity/2,key:note,transpose:note-root)
        }
    }

    func keyOff(_ note: Int) { queue.async { self.rack.keyOff(note) } }
    func keysOff() { queue.async { self.rack.keyOff(nil) } }
    func up(_ index: Int) { queue.async { self.rack.up(index+self.pattern.offset) } }
    func trigger(_ index: Int) { queue.async { self.play(index) } }

    func preview(_ audio: ArraySlice<Float>, rate: Int, loop: Bool = false) throws {
        let buffer = try Self.buffer(audio, rate: rate)
        queue.async { [self] in
            prepare()
            guard engine.isRunning else { return }
            monitor.stop()
            monitor.scheduleBuffer(buffer, at: nil, options: loop ? .loops : [])
            monitor.play()
        }
    }

    func previewTime() -> Double? {
        guard monitor.isPlaying, let ts = monitor.lastRenderTime,
              let pos = monitor.playerTime(forNodeTime:ts), pos.sampleRate > 0 else { return nil }
        return max(0,Double(pos.sampleTime)/pos.sampleRate)
    }

    func silencePreview() { queue.async { self.monitor.stop() } }

    private func fire(_ position: Int, time: UInt64 = 0) {
        let tempo = local == nil ? clock.bpm : Double(pattern.tempo)
        if let tempo { rack.tempo(tempo) }
        if position % 16 == 0 { report?(.bar(AVAudioTime.seconds(forHostTime: time == 0 ? mach_absolute_time() : time))) }
        let previous = gate.state
        if gate.allows(position) {
            for i in pattern.slots.indices {
                let pad = pattern.slots[i]
                let frozen = position % 16 == 0 && (pad.sound?.frozenBars ?? 0) > 0
                guard pad.active(position) || frozen else { continue }
                if rack.start(i,velocity:127,step:position,auto:frozen && !pad.active(position)),
                   i/16 == pattern.bank { report?(.hit(i%16)) }
            }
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
            if !engine.isRunning && events.contains(.start) { prepare() }
            let time = AVAudioTime.seconds(forHostTime: host == 0 ? mach_absolute_time() : host)
            for event in events {
                if case let .conductor(state) = event { conductor = state; rack.harmony(state); continue }
                if case let .tracks(map) = event { tracks = map; continue }
                if case let .selectedChannel(channel) = event {
                    selectedChannel = channel
                    continue
                }
                if case let .note(channel, number, velocity) = event {
                    let token = channel*128+number
                    if velocity == 0 {
                        if let slot = midiGates.removeValue(forKey:token) { rack.up(slot) }
                        continue
                    }
                    var routing = pattern
                    if let track = tracks?.track(conductor?.target(pattern) ?? pattern.target) {
                        routing.target = track.channel
                        if track.kit || track.sliced { routing.base = track.root }
                    }
                    switch routing.route(event, selectedChannel: selectedChannel) {
                    case .sample(let i):
                        midiGates[token] = pattern.offset+i
                        play(i,velocity:velocity,time:host)
                    case .feedback(let i): report?(.hit(i))
                    case nil: break
                    }
                    continue
                }
                guard pattern.follow else { continue }
                if event == .start || event == .resume {
                    if event == .start { rack.stop(sequenced:true) }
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
                rack.stop(sequenced: true)
            }
            report?(.gate(gate.state))
        }
    }

    private func halt() {
        setWaiting(false)
        local?.cancel()
        local = nil
        _ = clock.receive(.stop, seconds: 0)
        midiGates.removeAll()
        monitor.stop(); rack.stop()
        report?(.step(nil, nil))
    }

    func stop() { queue.async { self.halt() } }
    func connected() { queue.async { if self.pattern.follow { self.halt() } } }
}
