// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit
import AVFoundation

/// Bound peak memory when distributing all 16 slices of a long recording at once.
private actor PadLoader {
    func buffer(take: Take, slice: Int?) throws -> Clip {
        var range = take.bounds
        if let slice {
            guard take.slices.indices.contains(slice) else { throw StudioError("Slice fehlt.") }
            range = take.slices[slice]
        }
        let data = try NSData(contentsOf: StudioFiles.audio(take.id), options: .mappedIfSafe)
        guard let clip = Clip(data,range:range,rate:take.rate,root:take.root) else { throw StudioError("Sample ist unvollständig.") }
        return clip
    }
}

@MainActor final class Studio: ObservableObject {
    @Published var fullPlay = false
    enum Page { case live, sampler, sequence, perform, mix, record, library, device }
    @Published var page = Page.live
    @Published var selected = 0
    @Published var editor: Take?
    @Published var assignPad: Int?
    @Published var error: String?
    @Published var sharing: URL?
    @Published var project = Project()
    @Published var playing: Int?
    @Published var bpm: Double?
    @Published var hits: [Int: Date] = [:]
    @Published var waitingForDownbeat = false
    @Published var gate = LoopGate.State.on
    @Published var solos = Set<Int>() { didSet { player.set(project.performance, solos: solos) } }
    @Published var routing = false
    @Published var importing = false
    @Published var working = false
    @Published var pending: Set<Int> = []
    @Published var outputRoute = ""
    let player = Playback()
    let recorder = Recorder()
    let sampling = SamplingSession()
    let bank = DeviceBank()
    private var generations = [Int: UUID]()
    private let loader = PadLoader()
    private var canSave = false
    private var saveTask: Task<Void, Never>?

    init() {
        do {
            project = try StudioFiles.load()
            canSave = true
        } catch { self.error = error.localizedDescription }
        sampling.studio = self
        player.report = { [weak self] update in
            DispatchQueue.main.async {
                guard let self else { return }
                switch update {
                case .bar(let time): self.sampling.bar(time)
                case let .step(step, tempo):
                    if step == nil { self.sampling.stopped() }
                    self.playing = step
                    self.bpm = tempo
                    if let step { self.bank.repeatKit(at: step, pattern: self.project.performance) }
                case .waitingForDownbeat(let waiting): self.waitingForDownbeat = waiting
                case .gate(let state): self.gate = state
                case .hit(let i): self.hits[i] = Date()
                case .failure(let message): self.error = message
                }
            }
        }
        recorder.failure = { [weak self] message in self?.error = message }
        recorder.captured = { [weak self] samples, rate in
            guard let self else { return }
            self.addAudio(samples, rate: rate, name: "Take \(self.project.takes.count + 1)")
        }
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--cond-preview") {
            bank.previewConductor()
            project.performance.destination = .hardware
            project.performance.target = 16
        }
        #endif
        bank.player = player
        bank.failure = { [weak self] message in self?.error = message }
        player.set(project.performance, solos: solos)
        refreshRoute()
        for i in 0..<64 where project.performance.slots[i].take != nil { reloadSlot(i) }
        if canSave && !FileManager.default.fileExists(atPath: StudioFiles.index.path) { starter() }
    }

    func refreshRoute() {
        outputRoute = AVAudioSession.sharedInstance().currentRoute.outputs.map(\.portName).joined(separator: ", ")
    }

    func save() {
        guard canSave else { return }
        do { try StudioFiles.save(project) } catch { self.error = error.localizedDescription }
    }

    func patternChanged() {
        player.set(project.performance, solos: solos)
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            do { try await Task.sleep(for: .milliseconds(200)) } catch { return }
            self?.save()
        }
    }

    func take(for i: Int) -> Take? {
        let id = project.performance.slots[project.performance.offset+i].take
        return project.takes.first { $0.id == id }
    }

    func reload(_ i: Int) { reloadSlot(i+project.performance.offset) }
    func reloadSlot(_ i: Int) {
        let version = UUID()
        generations[i] = version
        player.install(nil, on: i)
        pending.remove(i)
        let pad = project.performance.slots[i]
        guard let take = project.takes.first(where: { $0.id == pad.take }) else { return }
        let slice = pad.slice
        pending.insert(i)
        Task {
            defer { if generations[i] == version { pending.remove(i) } }
            do {
                let buffer = try await loader.buffer(take: take, slice: slice)
                if generations[i] == version { player.install(buffer, on: i) }
            } catch { self.error = error.localizedDescription }
        }
    }

    func assign(_ take: Take?, to i: Int, slice: Int? = nil) {
        if take == nil { project.performance.clearPad(i); solos.remove(i+project.performance.offset) }
        else if take?.id != project.performance.pads[i].take {
            project.performance.pads[i].sound = nil
            project.performance.pads[i].locks = nil
        }
        project.performance.pads[i].take = take?.id
        project.performance.pads[i].slice = slice
        selected = i
        reload(i)
        patternChanged()
    }

    func update(_ take: Take) {
        guard let index = project.takes.firstIndex(where: { $0.id == take.id }) else { return }
        let old = project.takes[index]
        project.takes[index] = take
        if take.bounds != old.bounds || take.markers != old.markers || take.root != old.root {
            for i in 0..<64 where project.performance.slots[i].take == take.id {
                if let k = project.performance.slots[i].slice, !take.slices.indices.contains(k) {
                    project.performance.clearSlot(i); solos.remove(i)
                }
                reloadSlot(i)
            }
        }
        save()
    }

    func remove(_ take: Take) {
        guard canSave else { return }
        for i in 0..<64 where project.performance.slots[i].take == take.id { project.performance.clearSlot(i); solos.remove(i); reloadSlot(i) }
        project.takes.removeAll { $0.id == take.id }
        do {
            try StudioFiles.save(project)
            try FileManager.default.removeItem(at: StudioFiles.audio(take.id))
        } catch { self.error = error.localizedDescription }
    }

    @discardableResult func addAudio(_ samples: [Float], rate: Int, name: String, edit: Bool = true, sample: BankSample? = nil) -> Take? {
        var take = Take(name: name, rate: rate, count: samples.count)
        if let sample {
            take.root = sample.root
            take.loop = sample.loop != nil
            take.bars = sample.bars
            take.markers = (sample.cuts ?? []).dropFirst().map { Cuts.at($0, samples.count) }
        }
        do {
            try StudioFiles.store(samples, take: take)
            project.takes.insert(take, at: 0)
            save()
            if edit { editor = take }
            return take
        } catch { self.error = error.localizedDescription; return nil }
    }

    func files(_ result: Result<[URL], Error>) {
        guard case .success(let urls) = result else {
            if case .failure(let e) = result, (e as NSError).code != NSUserCancelledError { error = e.localizedDescription }
            return
        }
        working = true
        Task {
            defer { working = false }
            for url in urls {
                do {
                    let take = try await Task.detached { try StudioFiles.imported(url) }.value
                    project.takes.insert(take, at: 0)
                    save()
                    if let i = assignPad { assign(take, to: i); assignPad = nil }
                    else if urls.count == 1 { editor = take }
                } catch { self.error = error.localizedDescription }
            }
        }
    }

    func preview(_ take: Take) {
        do { try player.preview(StudioFiles.read(take, range: take.bounds)[...], rate: take.rate) }
        catch { self.error = error.localizedDescription }
    }

    func export(_ take: Take) {
        working = true
        Task {
            defer { working = false }
            do { sharing = try await Task.detached { try StudioFiles.export(take) }.value }
            catch { self.error = error.localizedDescription }
        }
    }

    /// Four isolated synthesised one-shots to audition an empty session. No sequence is preprogrammed.
    func starter() {
        for (i, name) in ["Kick", "Snare", "Hat", "Rim"].enumerated() {
            guard let pad = project.performance.pads.firstIndex(where: { $0.take == nil }) else { break }
            let rate = 48000
            var previous = 0.0
            let samples: [Float] = (0..<(rate / 2)).map { j in
                let t = Double(j) / Double(rate)
                let noise = Double.random(in: -1...1)
                defer { previous = noise }
                let s: Double
                switch i {
                case 0: s = sin(2 * .pi * (50*t + 3*(1-exp(-58*t)))) * exp(-10*t)
                case 1: s = (0.55 * sin(1130*t) * exp(-18*t) + 0.45 * noise) * exp(-15*t)
                case 2: s = (noise - previous) * 0.34 * exp(-43*t)
                default: s = (0.6 * sin(3150*t) + 0.4 * sin(5210*t)) * exp(-39*t)
                }
                return Float(0.85 * s)
            }
            let take = Take(name: name, rate: rate, count: samples.count)
            do { try StudioFiles.store(samples, take: take) }
            catch { self.error = error.localizedDescription; break }
            project.takes.append(take)
            assign(take, to: pad)
        }
        selected = 0
        save()
    }
}
