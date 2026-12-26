// SPDX-License-Identifier: MPL-2.0
import AVFoundation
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

    init(rate: Int, channel: Int) { self.rate = rate; self.channel = channel }

    func append(_ buffer: AVAudioPCMBuffer) {
        let block = StudioFiles.mono(buffer, channel: channel)
        guard !block.isEmpty else { return }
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
    private var meter: Task<Void, Never>?
    private let session = AVAudioSession.sharedInstance()

    func start(uid: String? = nil, record: Bool = false) async {
        guard !starting, !recording else { return }
        starting = true
        defer { starting = false }
        guard await AVAudioApplication.requestRecordPermission() else {
            failure?("Mikrofon in Einstellungen → Datenschutz & Sicherheit freigeben.")
            return
        }
        stop()
        do {
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .mixWithOthers])
            try session.setActive(true)
            inputs = session.availableInputs ?? []
            if let uid, let port = inputs.first(where: { $0.uid == uid }) { try session.setPreferredInput(port) }
            let maximum = session.maximumInputNumberOfChannels
            if maximum > 1 { try? session.setPreferredInputNumberOfChannels(min(10, maximum)) }
            let next = AVAudioEngine()
            let node = next.inputNode
            let format = node.outputFormat(forBus: 0)
            guard format.channelCount > 0, format.sampleRate > 0 else { throw StudioError("Kein Audioeingang verfügbar.") }
            input = session.currentRoute.inputs.first?.uid ?? ""
            channels = Int(format.channelCount)
            rate = Int(format.sampleRate.rounded())
            if channel > channels { channel = 0 }
            let tap = Tape(rate: rate, channel: channel)
            node.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in tap.append(buffer) }
            engine = next
            tape = tap
            try next.start()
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
            stop()
            failure?(error.localizedDescription)
        }
    }

    private func update() {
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

    func stop() {
        meter?.cancel()
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        finish()
        tape = nil
        engine = nil
        active = false
        peak = 0
        available = 0
        if session.category == .playAndRecord { try? session.setCategory(.playback, options: [.mixWithOthers]) }
    }
}
