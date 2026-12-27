// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import AVFoundation
import LoomKit

enum SourceBus: String, CaseIterable {
    case input = "Eingang", app = "App-Mix", both = "Beide"
}

@MainActor final class SamplingSession: ObservableObject {
    weak var studio: Studio?
    @Published var source = SourceBus.input
    @Published var bars = 1
    @Published var status = ""
    @Published private(set) var target: Int?
    @Published private(set) var boundaries = [Double]()
    @Published private(set) var busy = false
    private var freeze = 0, remaining = 0
    private var origin: Double?
    private var timeout: Task<Void,Never>?
    private var input: History?
    private var bus: SourceBus = .input
    var freezing: Bool { freeze > 0 }
    var capturing: Bool { target != nil || busy }
    var now: Double { AVAudioTime.seconds(forHostTime: mach_absolute_time()) }

    func bar(_ time: Double) {
        if let last = boundaries.last, time <= last || time-last > 7 { boundaries.removeAll() }
        boundaries.append(time)
        if boundaries.count > 10 { boundaries.removeFirst() }
        guard target != nil, freeze > 0 else { return }
        if origin == nil { origin = time }
        else { remaining -= 1 }
        status = remaining == 1 ? "Freeze · 1 Takt übrig" : "Freeze · \(remaining) Takte übrig"
        if remaining == 0 { finish(at: time) }
    }
    func stopped() {
        boundaries.removeAll()
        if freeze > 0 && origin != nil && !busy { cancel(); status = "Freeze abgebrochen · Transport gestoppt" }
    }
    func cancel() {
        timeout?.cancel()
        target = nil; freeze = 0; origin = nil; input = nil; status = ""
    }
    func firstFree() -> Int? {
        guard let studio else { return nil }
        let p = studio.project.performance
        return (0..<64).map { ($0+p.offset)%64 }.first { p.slots[$0].take == nil && !studio.pending.contains($0) }
    }
    private func reserve(_ index: Int?) -> Bool {
        guard let studio, !capturing else { return false }
        guard let i = index ?? firstFree(), studio.project.performance.slots[i].take == nil else {
            studio.error = "Bitte zuerst ein Pad freimachen."; return false
        }
        let recorder = studio.recorder
        if source != .app && (recorder.history == nil || recorder.starting) {
            studio.error = "Zuerst den Eingang aktivieren oder App-Mix auswählen."; return false
        }
        input = recorder.history
        bus = source
        target = i
        studio.player.activate()
        return true
    }
    func begin(_ index: Int? = nil, freezeBars: Int = 0) {
        guard reserve(index) else { return }
        freeze = freezeBars; remaining = freezeBars
        if freeze > 0 { status = "Freeze · Warte auf die nächste Eins" }
        else {
            origin = now
            status = "Aufnahme → \(Self.label(target!))"
            timeout = Task { [weak self] in
                do { try await Task.sleep(for:.seconds(119)) } catch { return }
                self?.finish()
            }
        }
    }
    static func label(_ i: Int) -> String { ["A","B","C","D"][i/16] + String(format:"%02d",i%16+1) }
    func skip() {
        guard boundaries.count > bars else { studio?.error = "Lass erst \(bars) vollständige Takte laufen."; return }
        guard reserve(nil) else { return }
        freeze = bars
        origin = boundaries[boundaries.count-1-bars]
        finish(at: boundaries.last)
    }
    func finish(at end: Double? = nil) {
        guard !busy, let studio, let index = target, let from = origin else { return }
        let until = end ?? now
        guard until > from+0.03 else { cancel(); return }
        let kind = bus, history = input, mix = studio.player.rack.history
        let count = freeze
        let name = kind == .app ? "Resample" : kind == .both ? "Mix" :
            studio.recorder.channels == 10 && studio.recorder.channel >= 3 ? "T\(studio.recorder.channel-2)" : "Take"
        timeout?.cancel()
        busy = true
        status = "Sichere \(Self.label(index)) …"
        Task {
            let result: ([Float], Int)? = await Task.detached {
                let range = from..<until
                for _ in 0..<30 {
                    if (kind == .app || (history?.span.upperBound ?? 0) >= until) &&
                        (kind == .input || mix.span.upperBound >= until) { break }
                    try? await Task.sleep(for: .milliseconds(10))
                }
                if kind == .app { return mix.read(range).map { ($0,mix.rate) } }
                guard let history, let a = history.read(range) else { return nil }
                if kind == .input { return (a,history.rate) }
                guard let b = mix.read(range) else { return nil }
                return (History.mix(b,a),mix.rate)
            }.value
            busy = false
            cancel()
            guard let (audio,rate) = result else {
                studio.error = "Für diesen Zeitraum fehlt Audio. Quelle aktivieren und einen vollständigen Takt abwarten."; return
            }
            guard var take = studio.addAudio(audio,rate:rate,name:"\(name) \(Self.label(index))",edit:false) else { return }
            guard studio.project.performance.slots[index].take == nil else { status = "Pad inzwischen belegt · In Takes gesichert"; return }
            var pad = Pad()
            pad.take = take.id
            if count > 0 {
                take.bars = count; take.loop = true
                studio.update(take)
                pad.settings.mode = .loop
                pad.settings.bpm = Double(count*240*rate)/Double(audio.count)
                pad.settings.sync = true
                pad.settings.frozenBars = count
            }
            studio.project.performance.slots[index] = pad
            if studio.project.performance.bank == index/16 { studio.selected = index%16 }
            studio.reloadSlot(index)
            studio.patternChanged()
            let audible = audio.contains { abs($0) > 0.00001 }
            status = "\(Self.label(index)) · " + (!audible ? "Kein Signal · Quelle prüfen" : count > 0 ? "Loop ab nächster Eins" : "Spielbereit")
        }
    }
}

extension Studio {
    func changeBank(_ n: Int) {
        guard n != project.performance.bank else { return }
        bank.releaseAll()
        for i in 0..<16 { player.up(i) }
        project.performance.bank = n
        selected = project.performance.pads.firstIndex { $0.take != nil } ?? 0
        hits.removeAll()
        patternChanged()
    }
    func transfer(_ from: Int, to: Int, move: Bool) {
        guard from != to, (0..<64).contains(from), (0..<64).contains(to),
              project.performance.slots[from].take != nil else { return }
        project.performance.transfer(from,to:to,move:move)
        solos.remove(to)
        if move { solos.remove(from); reloadSlot(from) }
        reloadSlot(to)
        selected = to%16
        patternChanged()
    }
}
