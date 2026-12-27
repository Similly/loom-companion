// SPDX-License-Identifier: MPL-2.0
import AVFoundation
import LoomKit
import Combine

/// A queue of complete tap blocks avoids copying a 30-second buffer on every callback.
private final class Tape: @unchecked Sendable {
    private let lock = NSLock()
    private var blocks = [[Float]]()
    private var frames = 0
    private var take: [Float]?
    private var peak: Float = 0
    let rate: Int
    let channel: Int
    let history: History

    init(rate: Int, channel: Int) { self.rate = rate; self.channel = channel; history = History(rate: rate) }

    func append(_ buffer: AVAudioPCMBuffer, time: AVAudioTime) {
        let block = StudioFiles.mono(buffer, channel: channel)
        guard !block.isEmpty else { return }
        let now = AVAudioTime.seconds(forHostTime: time.isHostTimeValid ? time.hostTime : mach_absolute_time())
        block.withUnsafeBufferPointer { history.write($0.baseAddress!,nil,count:block.count,time:now) }
        let level = block.reduce(Float.zero) { max($0, abs($1)) }
        lock.lock()
        defer { lock.unlock() }
        blocks.append(block)
        frames += block.count
        while let first = blocks.first, frames - first.count >= 30 * rate {
            frames -= first.count
            blocks.removeFirst()
        }
        peak = max(level, peak * 0.9)
        if let count = take?.count { take?.append(contentsOf: block.prefix(max(0, rate * 120 - count))) }
    }

    func stats() -> (Float, Int, Int) {
        lock.lock()
        defer { lock.unlock() }
        return (peak, min(frames, 30 * rate), take?.count ?? 0)
    }

    func record() { lock.lock(); take = []; lock.unlock() }

    func finish() -> [Float] {
        lock.lock()
        defer { lock.unlock() }
        let result = take ?? []
        take = nil
        return result
    }

    func grab(_ seconds: Int) -> [Float] {
        lock.lock()
        let copy = blocks
        lock.unlock()
        return Array(copy.joined().suffix(seconds * rate))
    }
}

@MainActor final class Recorder: ObservableObject {
    @Published var inputs: [AVAudioSessionPortDescription] = []
    @Published var input = ""
    @Published var channel = 0
    @Published var channels = 0
    @Published var rate = 0
    @Published var active = false
    @Published var starting = false
    @Published var recording = false
    @Published var peak: Float = 0
    @Published var available = 0.0
    @Published var elapsed = 0.0
    var captured: (([Float], Int) -> Void)?
    var failure: ((String) -> Void)?
    private var engine: AVAudioEngine?
    private var tape: Tape?
    var history: History? { active ? tape?.history : nil }
    private var meter: Task<Void, Never>?
    private var configObserver: NSObjectProtocol?
    private var reconfigureTask: Task<Void, Never>?
    private var preferredName: String?
    private let session = AVAudioSession.sharedInstance()

    func start(uid: String? = nil, record: Bool = false) async {
        guard !starting, !recording else { return }
        starting = true
        defer { starting = false }
        guard await AVAudioApplication.requestRecordPermission() else {
            failure?("Mikrofon in Einstellungen → Datenschutz & Sicherheit freigeben.")
            return
        }
        reconfigureTask?.cancel()
        reconfigureTask = nil
        stop(resetSession: false)
        do {
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .mixWithOthers])
            try session.setActive(true)
            inputs = session.availableInputs ?? []
            if let uid, let port = inputs.first(where: { $0.uid == uid }) {
                preferredName = port.portName
                try session.setPreferredInput(port)
            } else if uid != nil, let preferredName, let port = inputs.first(where: { $0.portName == preferredName }) {
                try session.setPreferredInput(port)
            } else if uid == nil {
                preferredName = nil
                try session.setPreferredInput(nil)
            }
            let maximum = session.maximumInputNumberOfChannels
            if maximum > 1 { try? session.setPreferredInputNumberOfChannels(min(10, maximum)) }
            let next = AVAudioEngine()
            let node = next.inputNode
            let format = node.outputFormat(forBus: 0)
            guard format.channelCount > 0, format.sampleRate > 0 else { throw StudioError("Kein Audioeingang verfügbar.") }
            if let current = session.currentRoute.inputs.first {
                input = current.uid
                if preferredName == nil { preferredName = current.portName }
            } else {
                input = ""
            }
            channels = Int(format.channelCount)
            rate = Int(format.sampleRate.rounded())
            if channel > channels { channel = 0 }
            let tap = Tape(rate: rate, channel: channel)
            node.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, time in tap.append(buffer, time: time) }
            engine = next
            tape = tap
            try next.start()
            configObserver = NotificationCenter.default.addObserver(
                forName: .AVAudioEngineConfigurationChange, object: next, queue: .main
            ) { [weak self] _ in
                Task { @MainActor in self?.engineConfigurationChanged() }
            }
            active = true
            if record { begin() }
            meter = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .milliseconds(65))
                    guard let self, !Task.isCancelled else { break }
                    self.update()
                }
            }
        } catch {
            stop(resetSession: true)
            failure?(error.localizedDescription)
        }
    }

    private func engineConfigurationChanged() {
        guard active, !starting else { return }
        if recording {
            stop()
            failure?("Audio-Route geändert. Die laufende Aufnahme wurde als Take gesichert.")
            return
        }
        scheduleRestart(preferNewRoute: false)
    }

    func routeChanged(reason: UInt?) {
        if reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
            stop()
        } else if reason == AVAudioSession.RouteChangeReason.newDeviceAvailable.rawValue, active, !recording, !starting {
            scheduleRestart(preferNewRoute: true)
        }
    }

    private func scheduleRestart(preferNewRoute: Bool) {
        reconfigureTask?.cancel()
        let keepUID = preferNewRoute ? nil : (input.isEmpty ? nil : input)
        reconfigureTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(120))
            guard let self, !Task.isCancelled, self.active, !self.recording, !self.starting else { return }
            self.reconfigureTask = nil
            await self.start(uid: keepUID)
        }
    }

    private func update() {
        if starting || reconfigureTask != nil { return }
        guard engine?.isRunning == true, let tape else {
            stop()
            failure?("Audioeingang getrennt. Bitte Eingang erneut aktivieren.")
            return
        }
        let (level, history, frames) = tape.stats()
        peak = level
        available = Double(history) / Double(rate)
        elapsed = Double(frames) / Double(rate)
        if frames >= rate * 120 { finish() }
    }

    func begin() { tape?.record(); recording = tape != nil }

    func finish() {
        guard recording, let tape else { return }
        recording = false
        let samples = tape.finish()
        elapsed = 0
        if !samples.isEmpty { captured?(samples, rate) }
    }

    func grab(seconds: Int) {
        if let tape { captured?(tape.grab(seconds), rate) }
    }

    func stop(resetSession: Bool = true) {
        if resetSession {
            reconfigureTask?.cancel()
            reconfigureTask = nil
        }
        if let configObserver {
            NotificationCenter.default.removeObserver(configObserver)
            self.configObserver = nil
        }
        meter?.cancel()
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        finish()
        tape = nil
        engine = nil
        active = false
        peak = 0
        available = 0
        if resetSession && session.category == .playAndRecord {
            try? session.setCategory(.playback, options: [.mixWithOthers])
        }
    }
}
