// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit

private func ink(_ index: Int) -> Color {
    [Color.ember, .jade, Color(red: 0.54, green: 0.72, blue: 1), Color(red: 0.87, green: 0.63, blue: 1)][index % 4]
}
private func number(_ index: Int) -> String { String(format: "%02d", index+1) }

struct Transport: View {
    @ObservedObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    private var p: Performance { studio.project.performance }
    private var external: Bool { bank.firmware != nil && p.follow }
    private var running: Bool { studio.playing != nil }
    private var state: String {
        if !external { return running ? "Intern · läuft" : "Intern" }
        if studio.waitingForDownbeat { return "Auf Eins tippen" }
        return running ? "FM-1 · synchron" : "PLAY am FM-1"
    }
    private var tempo: String {
        if external { return studio.bpm.map { String(Int($0.rounded())) } ?? "––" }
        return String(p.tempo)
    }
    private var loop: String {
        switch studio.gate {
        case .muted: return "Loop aus"
        case .queued: return "Ab Eins"
        case .on: return "Loop an"
        }
    }
    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                if external {
                    if studio.waitingForDownbeat {
                        Button("Eins") { studio.player.joinOnOne() }
                            .font(.subheadline.bold()).frame(width: 48, height: 48)
                            .foregroundStyle(.black).background(Color.ember, in: Circle())
                    } else {
                        Image(systemName: running ? "waveform" : "link")
                            .font(.title3.bold()).frame(width: 46, height: 46)
                            .foregroundStyle(running ? Color.jade : .secondary)
                            .background(.primary.opacity(0.06), in: Circle())
                    }
                } else {
                    Button { running ? studio.player.stop() : studio.player.startLocal() } label: {
                        Image(systemName: running ? "stop.fill" : "play.fill")
                            .font(.title3).frame(width: 46, height: 46)
                            .foregroundStyle(.black).background(Color.ember, in: Circle())
                    }.accessibilityLabel(running ? "Stopp" : "Start")
                }
                Button { studio.routing = true } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 4) {
                            Text(tempo).mono(23)
                            Caption("BPM")
                        }
                        Text(state).font(.caption.weight(.medium))
                            .foregroundStyle(external && running ? Color.jade : .secondary)
                    }.lineLimit(1).minimumScaleFactor(0.75)
                }.foregroundStyle(.primary)
                Spacer(minLength: 0)
                Button { studio.player.toggleLoop() } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "repeat")
                        Text(loop).font(.caption.bold()).lineLimit(1)
                    }.padding(.horizontal, 10).frame(height: 38)
                        .foregroundStyle(studio.gate == .muted ? Color.secondary : .black)
                        .background(studio.gate == .muted ? Color.primary.opacity(0.09) : studio.gate == .queued ? .ember : .jade, in: Capsule())
                }.accessibilityIdentifier("loop")
                Button { studio.routing = true } label: {
                    Image(systemName: "slider.horizontal.3").font(.title3).frame(width: 34, height: 44)
                }.accessibilityLabel("Timing & MIDI")
            }
            HStack(spacing: 3) {
                ForEach(0..<16, id: \.self) { i in
                    Capsule().fill(studio.playing.map { $0 % 16 == i } == true ? Color.jade : .primary.opacity(i % 4 == 0 ? 0.33 : 0.11))
                        .frame(height: 4).padding(.leading, i > 0 && i % 4 == 0 ? 5 : 0)
                }
            }.accessibilityHidden(true)
        }.padding(12).background(Color.panel, in: RoundedRectangle(cornerRadius: 18))
            .padding(.horizontal, 14).padding(.bottom, 10)
    }
}

struct Routing: View {
    @ObservedObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    private var p: Performance { studio.project.performance }
    var body: some View {
        NavigationStack {
            Form {
                Section("Taktquelle") {
                    Picker("Taktquelle", selection: $studio.project.performance.follow) {
                        Text("FM-1 automatisch").tag(true)
                        Text("Intern").tag(false)
                    }.pickerStyle(.segmented)
                    if !p.follow || bank.firmware == nil {
                        Stepper("Intern · \(p.tempo) BPM", value: $studio.project.performance.tempo, in: 40...260)
                    }
                    if p.follow {
                        Text("Ohne Verbindung startet die App selbst. Bei verbundenem FM-1 dort CLOCK auf send stellen und PLAY drücken. Beim späteren Verbinden auf der ersten Zählzeit „Eins“ tippen.").font(.footnote)
                    }
                }
                Section("FM-1 spielt App-Samples") {
                    Picker("MIDI-Eingang", selection: Binding(get: { p.inputEnabled ? p.channel : -1 }, set: { v in
                        studio.project.performance.inputEnabled = v >= 0
                        if v >= 0 { studio.project.performance.channel = v }
                    })) {
                        Text("Aus").tag(-1)
                        Text("Alle Kanäle").tag(0)
                        ForEach(1...16, id: \.self) { Text("Kanal \($0)").tag($0) }
                    }
                    if p.inputEnabled {
                        Stepper("Pad 01 · \(SampleNames.noteName(p.inputBase)) (\(p.inputBase))", value: $studio.project.performance.inputBase, in: 0...112)
                        Text("Eine Spur mit der Engine midi kann die 16 Samples ab dieser Note spielen. Nutze dafür einen eigenen Kanal.").font(.footnote)
                    }
                }
                Section("Pads spielen FM-1") {
                    Picker("Ziel", selection: $studio.project.performance.target) {
                        Text("Aktive Spur").tag(16)
                        ForEach(1...8, id: \.self) { Text("Track \($0)").tag($0) }
                    }
                    Stepper("Startnote · \(SampleNames.noteName(p.base)) (\(p.base))", value: $studio.project.performance.base, in: 0...112)
                    Stepper("Velocity · \(p.velocity)", value: $studio.project.performance.velocity, in: 1...127)
                    if p.target == 16 {
                        Text("Aktive Spur nutzt Kanal 16. Am FM-1 OTHER CHANNELS auf play selected stellen.").font(.footnote)
                    }
                }
                Section("Audio") {
                    LabeledContent("Ausgang", value: studio.outputRoute.isEmpty ? "System" : studio.outputRoute)
                    Text("Am FM-1 mit LOOM-8 USB unter SETTINGS den USB RETURN aufdrehen und BT AUDIO ausschalten.").font(.footnote)
                }
            }.navigationTitle("Timing & MIDI").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Fertig") { studio.routing = false } }
        }
    }
}

struct Live: View {
    @ObservedObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    @Environment(\.verticalSizeClass) private var vertical
    @State private var choice: LayoutKind?
    @State private var page = 0
    @State private var options = false
    private var p: Performance { studio.project.performance }
    private var track: FMTrack? { bank.track(p) }
    private var automatic: LayoutKind { track?.suggested ?? .pads }
    private var layout: LayoutKind { choice ?? automatic }
    private var compact: Bool { vertical == .compact }

    private func reset() { bank.releaseAll(); choice = nil; page = 0 }
    private var layouts: some View {
        Picker("Spielfläche", selection: Binding(get: { layout }, set: { v in
            bank.releaseAll()
            choice = v
        })) {
            ForEach(LayoutKind.allCases, id: \.self) { Text($0.rawValue).tag($0) }
        }.pickerStyle(.segmented).disabled(track?.kit == true)
    }
    private var targetPicker: some View {
        Picker("Ziel", selection: $studio.project.performance.destination) {
            Text("Samples").tag(PadDestination.samples)
            Text("FM-1").tag(PadDestination.hardware)
            Text("Layer").tag(PadDestination.layer)
        }.pickerStyle(.segmented)
    }

    private var destination: some View {
        HStack(spacing: 10) {
            if p.destination.remote {
                if bank.firmware == nil {
                    Button("Verbinden") { Task { await bank.connect() } }.disabled(bank.busy)
                }
                Menu {
                    Picker("Ziel", selection: $studio.project.performance.target) {
                        Text("Aktiver Spur folgen").tag(16)
                        ForEach(1...8, id: \.self) { i in
                            Text("T\(i) · " + (bank.instruments?.track(i)?.name ?? "Kanal \(i)")).tag(i)
                        }
                    }
                    Button("MIDI-Einstellungen") { studio.routing = true }
                } label: {
                    HStack(spacing: 4) {
                        if let track {
                            Text("T\(track.id) · \(track.name)")
                            if p.target == 16 { Image(systemName: "link") }
                        } else { Text(p.target == 16 ? "Aktive Spur" : "Track \(p.target)") }
                        Image(systemName: "chevron.down").font(.caption2)
                    }
                }
                if track != nil {
                    Button { reset() } label: {
                        Text(choice == nil ? "Auto" : "Manuell").mono(10).padding(5)
                            .foregroundStyle(choice == nil ? Color.jade : .secondary)
                            .background(.primary.opacity(0.07), in: Capsule())
                    }.accessibilityLabel("Automatische Spielfläche")
                }
            }
            if p.destination.local && layout != .pads {
                Menu {
                    ForEach(0..<16, id: \.self) { i in
                        if let take = studio.take(for: i) {
                            Button("\(number(i)) · \(take.name)") { bank.releaseAll(); studio.selected = i }
                        }
                    }
                    Button("Sample belegen") { bank.releaseAll(); studio.assignPad = studio.selected }
                } label: {
                    Text(studio.take(for: studio.selected)?.name ?? "Belegen")
                    Image(systemName: "chevron.down").font(.caption2)
                }
            }
            Spacer(minLength: 0)
            if layout == .pads {
                Button { studio.routing = true } label: {
                    Text("MIDI In · " + (p.inputEnabled ? (p.channel == 0 ? "Alle" : "\(p.channel)") : "Aus"))
                    Image(systemName: "chevron.down").font(.caption2)
                }.foregroundStyle(.secondary)
            } else {
                Button { bank.releaseAll(); options = true } label: {
                    Image(systemName: "slider.horizontal.3")
                    Text(layout == .chords ? "Klang & Bass" : "Optionen")
                }
            }
        }.font(.caption.bold()).lineLimit(1).minimumScaleFactor(0.74).frame(minHeight: 30)
    }

    @ViewBuilder private var guidance: some View {
        if let track, track.engine == 9 {
            Text("MIDI-Spur · Für Ton am FM-1 einen Synth wählen.")
        } else if let track, (track.engine == 6 || track.sliced) && track.count == 0 {
            Text("Auf dieser Spur fehlt ein Sample.")
        } else if let track, bank.instruments?.tracks.filter({ $0.channel == track.channel }).count ?? 0 > 1 {
            Text("Kanal \(track.channel) spielt mehrere FM-1-Spuren.")
        } else if p.destination.remote && bank.firmware != nil && track == nil {
            Text("Manuell · Für die Spurerkennung LOOM-8 USB2 installieren.")
        } else if track?.mono == true && layout == .chords {
            Text("Mono · Der FM-1 spielt den Grundton.")
        } else if track?.sliced == true && layout != .pads {
            Text("Die Noten dieser Spur lösen Slices aus.")
        } else if p.destination.local && layout != .pads && studio.take(for: studio.selected) == nil {
            Text("Oben ein Sample zum Spielen auswählen.")
        }
    }

    var body: some View {
        GeometryReader { geo in
            VStack(spacing: compact ? 4 : 8) {
                if compact {
                    HStack { targetPicker; layouts }
                } else {
                    targetPicker
                    layouts
                }
                destination
                guidance.font(.caption).foregroundStyle(.secondary)
                if layout == .pads {
                    pads(geo.size.height)
                } else {
                    Melody(studio: studio, bank: bank, layout: layout, options: $options)
                        .id(layout)
                }
            }.padding(.horizontal, 14).padding(.bottom, 6)
        }
        .onChange(of: p.destination) { _, _ in reset() }
        .onChange(of: p.target) { _, _ in reset() }
        .onChange(of: track) { _, _ in reset() }
        .onDisappear { bank.releaseAll() }
    }

    private func pads(_ height: CGFloat) -> some View {
        let mapped = track?.kit == true || track?.sliced == true
        let count = mapped ? min(16, max(0,(track?.count ?? 0) - page*16)) : 16
        let columns = track?.kit == true ? 3 : 4
        return ScrollView {
            VStack(spacing: 10) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: columns), spacing: 8) {
                    ForEach(0..<(columns*4), id: \.self) { k in
                        let i = (3 - k/columns) * columns + k%columns
                        if i < count {
                            PadView(index: i, studio: studio, bank: bank, height: min(112,max(69,(height-240)/4)), offset: page*16)
                        } else {
                            Color.clear.frame(height: 1)
                        }
                    }
                }
                if let track, track.sliced && track.count > 16 {
                    Picker("Slices", selection: $page) {
                        ForEach(0..<((track.count+15)/16), id: \.self) { n in
                            Text("\(n*16+1)–\(min(track.count,n*16+16))").tag(n)
                        }
                    }.pickerStyle(.segmented).onChange(of: page) { _, _ in bank.releaseAll() }
                } else if p.destination.remote && !mapped {
                    HStack {
                        Button { studio.project.performance.base -= 12 } label: { Label("Okt.", systemImage: "minus") }.disabled(p.base < 12)
                        Spacer()
                        Text("\(SampleNames.noteName(p.base)) – \(SampleNames.noteName(p.base + 15))").mono(13)
                        Spacer()
                        Button { studio.project.performance.base += 12 } label: { Label("Okt.", systemImage: "plus") }.disabled(p.base > 100)
                    }.buttonStyle(.bordered).font(.subheadline.bold())
                }
                if p.destination.local {
                    HStack {
                        Button { bank.releaseAll(); studio.assignPad = studio.selected } label: {
                            Text(number(studio.selected)).mono().foregroundStyle(ink(studio.selected))
                            Text(studio.take(for: studio.selected)?.name ?? "Belegen").lineLimit(1)
                            Image(systemName: "chevron.down").font(.caption)
                        }.foregroundStyle(.primary)
                        Spacer()
                        if let take = studio.take(for: studio.selected) {
                            Button { studio.editor = take } label: { Image(systemName: "waveform").frame(width: 36, height: 34) }
                                .accessibilityLabel("Sample bearbeiten")
                        }
                        Button { studio.page = .sequence } label: { Label("Steps", systemImage: "square.grid.3x2.fill") }.buttonStyle(.bordered)
                    }.font(.subheadline.bold()).padding(10).background(Color.panel, in: RoundedRectangle(cornerRadius: 16))
                }
                if p.destination == .layer {
                    Text("Layer spielt Sample und FM-1 gleichzeitig.").font(.caption).foregroundStyle(.secondary)
                } else if p.destination == .samples && !p.hasSteps {
                    Button("Noch kein Loop · Im Sequencer Steps setzen →") { studio.page = .sequence }.font(.footnote.weight(.medium))
                }
                if studio.project.takes.isEmpty { Button("Drum-Pads laden") { studio.starter() } }
            }.frame(maxWidth: 560).frame(maxWidth: .infinity)
        }.scrollBounceBehavior(.basedOnSize)
    }
}
private struct PadView: View {
    let index: Int
    @ObservedObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    var height: CGFloat
    var offset: Int
    private var track: FMTrack? { bank.track(p) }
    private var remoteName: String {
        if track?.kit == true, index < 11 {
            return ["Kick","Snare","Hat","Open","Clap","Low Tom","High Tom","Conga","Shaker","String","FM"][index]
        }
        if track?.sliced == true { return "Slice " + String(index+offset+1) }
        return SampleNames.noteName(p.base + index)
    }
    @State private var flash = false
    @State private var pressed = false
    @State private var hold: Task<Void, Never>?
    private var p: Performance { studio.project.performance }
    private var local: Bool { p.destination.local }
    private var take: Take? { studio.take(for: index) }
    private var color: Color { ink(index) }
    private var lit: Bool { flash || pressed }

    private func subtitle(_ pad: Pad) -> String {
        if p.destination == .hardware { return "MIDI \(track?.pad(index+offset) ?? (p.base + index))" }
        if p.destination == .layer { return "→ " + remoteName }
        if let n = pad.slice { return "Slice \(n+1)" }
        let count = (pad.steps & (UInt64.max >> (64-p.length))).nonzeroBitCount
        return count == 0 ? "Sample" : count == 1 ? "1 Step" : "\(count) Steps"
    }

    private func touch(_ down: Bool) {
        hold?.cancel()
        pressed = down && (local || (bank.firmware != nil && !bank.busy))
        if !down { bank.release(index); return }
        if p.destination.remote { bank.press(index, pattern: p, offset: offset) }
        guard local else { return }
        studio.selected = index
        if take != nil { studio.player.trigger(index) }
        if !p.destination.remote {
            if take == nil { studio.assignPad = index }
            else {
                hold = Task {
                    try? await Task.sleep(for: .milliseconds(520))
                    if !Task.isCancelled { studio.assignPad = index }
                }
            }
        }
    }

    var body: some View {
        let pad = p.pads[index]
        let filled = take != nil || p.destination.remote
        let label = local ? take?.name ?? (p.destination.remote ? "FM-1" : "") : remoteName
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(number(index)).mono(11)
                Spacer()
                if studio.pending.contains(index) { ProgressView().controlSize(.mini) }
                else if !filled { Image(systemName: "plus") }
                else if local && pad.muted { Image(systemName: "speaker.slash.fill") }
                else { Circle().fill(lit ? Color.black : color).frame(width: 7, height: 7) }
            }.font(.caption).opacity(filled ? 0.9 : 0.52)
            Spacer(minLength: 0)
            if filled {
                Text(label).font(.system(size: 16, weight: .bold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.68)
                Text(subtitle(pad))
                    .mono(10).opacity(0.75).lineLimit(1)
            }
        }.padding(10).frame(maxWidth: .infinity).frame(height: height)
            .foregroundStyle(lit ? Color.black : Color.primary)
            .background(lit ? color : filled ? color.opacity(0.15) : Color.panel, in: RoundedRectangle(cornerRadius: 15))
            .overlay {
                RoundedRectangle(cornerRadius: 15).stroke(local && studio.selected == index ? color : .primary.opacity(0.07), lineWidth: local && studio.selected == index ? 2 : 1)
            }
            .overlay { MIDIKey(change: touch) }
            .onDisappear { hold?.cancel() }
            .task(id: studio.hits[index]) {
                guard let date = studio.hits[index], date.timeIntervalSinceNow > -0.15 else { return }
                flash = true
                try? await Task.sleep(for: .milliseconds(100))
                if !Task.isCancelled { flash = false }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Pad \(index+1) \(label)")
            .accessibilityIdentifier("pad-\(index)")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction {
                touch(true)
                Task { try? await Task.sleep(for: .milliseconds(140)); touch(false) }
            }
            .accessibilityAction(named: "Belegen") { studio.assignPad = index }
    }
}

struct StepGrid: View {
    @ObservedObject var studio: Studio
    @Environment(\.verticalSizeClass) private var vertical
    @State private var bar = 0
    @State private var copyTo: Int?
    @State private var undo: (Int, Int, UInt64)?
    private var p: Performance { studio.project.performance }
    private var barMask: UInt64 { UInt64(0xffff) << (bar * 16) }
    private let letters = ["A","B","C","D"]
    private var selected: Int { studio.selected }
    private var tracks: [Int] { p.pads.indices.filter { studio.take(for: $0) != nil } }

    private func edit(_ i: Int, _ value: UInt64) {
        undo = (p.variant, i, p.pads[i].steps)
        studio.project.performance.pads[i].steps = value
        studio.selected = i
    }
    private func toggle(_ i: Int, _ step: Int) {
        edit(i, p.pads[i].steps ^ (UInt64(1) << step))
    }
    private var patterns: some View {
        HStack(spacing: 6) {
            ForEach(0..<4, id: \.self) { slot in
                Button {
                    studio.project.performance.select(slot)
                    undo = nil
                } label: {
                    Text(letters[slot]).mono(15).frame(maxWidth: .infinity, minHeight: 38)
                        .foregroundStyle(slot == p.variant ? Color.black : Color.primary)
                        .background(slot == p.variant ? Color.ember : Color.panel, in: RoundedRectangle(cornerRadius: 10))
                }.accessibilityLabel("Pattern " + letters[slot])
            }
            Menu {
                Picker("Länge", selection: $studio.project.performance.length) {
                    ForEach([16,32,64], id: \.self) { Text("\($0) Steps").tag($0) }
                }
                Section("Pattern \(letters[p.variant]) kopieren nach") {
                    ForEach(0..<4, id: \.self) { slot in
                        if slot != p.variant { Button(letters[slot]) { copyTo = slot } }
                    }
                }
            } label: {
                HStack { Text("\(p.length) Steps"); Image(systemName: "chevron.down") }
                    .font(.caption.bold()).padding(.horizontal, 10).frame(height: 38)
                    .lineLimit(1).fixedSize(horizontal: true, vertical: false)
                    .background(Color.panel, in: RoundedRectangle(cornerRadius: 10))
            }.accessibilityIdentifier("length")
        }
        .confirmationDialog("Pattern ersetzen?", isPresented: Binding(get: { copyTo != nil }, set: { if !$0 { copyTo = nil } }), titleVisibility: .visible) {
            if let slot = copyTo {
                Button("Pattern \(letters[slot]) überschreiben", role: .destructive) {
                    studio.project.performance.select(slot, copy: true)
                    undo = nil
                }
            }
        }
    }

    var body: some View {
        if vertical == .compact {
            ScrollView { grid.frame(height: 510) }
        } else { grid }
    }

    private var grid: some View {
        VStack(spacing: 10) {
            patterns
            if p.length > 16 {
                Picker("Takt", selection: $bar) {
                    ForEach(0..<(p.length/16), id: \.self) { n in
                        Text((studio.playing.map { $0/16 == n } == true ? "▶ " : "") + "Takt \(n+1)").tag(n)
                    }
                }.pickerStyle(.segmented)
            }
            HStack(spacing: 0) {
                Caption("Spur").frame(width: 82, alignment: .leading)
                ForEach(0..<4, id: \.self) { i in
                    Text("\(i+1)").mono(11).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            ScrollView {
                VStack(spacing: 5) {
                    ForEach(tracks, id: \.self) { i in
                        TrackLine(studio: studio, index: i, bar: bar) { step in toggle(i, step) }
                    }
                    if let i = p.pads.firstIndex(where: { $0.take == nil }) {
                        Button { studio.assignPad = i } label: {
                            Label("Sample hinzufügen", systemImage: "plus.circle").font(.subheadline.weight(.medium))
                                .frame(maxWidth: .infinity, minHeight: 44)
                        }.background(Color.panel, in: RoundedRectangle(cornerRadius: 12))
                    }
                    if !p.hasSteps {
                        Text("Wähle ein Sample und tippe unten auf die Schritte, an denen es spielen soll.")
                            .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center).padding(10)
                    }
                }
            }.scrollBounceBehavior(.basedOnSize)
            if studio.take(for: selected) != nil { editor }
        }.padding(.horizontal, 14).padding(.bottom, 8)
            .onAppear { if studio.take(for: selected) == nil { studio.selected = tracks.first ?? 0 } }
            .onChange(of: p.length) { _, length in bar = min(bar, length / 16 - 1) }
    }
    private var editor: some View {
        VStack(spacing: 8) {
            HStack(spacing: 10) {
                Button { studio.player.trigger(selected) } label: {
                    Image(systemName: "speaker.wave.2.fill")
                    Text(studio.take(for: selected)?.name ?? "").lineLimit(1).font(.headline)
                    Caption("Steps")
                }.foregroundStyle(ink(selected))
                Spacer()
                Button {
                    if let (_, i, old) = undo { studio.project.performance.pads[i].steps = old; undo = nil }
                } label: {
                    Image(systemName: "arrow.uturn.backward").frame(width: 32, height: 34)
                }.disabled(undo == nil).accessibilityLabel("Rückgängig")
                Menu {
                    Button("Sample wechseln") { studio.assignPad = selected }
                    Button("Sample bearbeiten") { studio.editor = studio.take(for: selected) }
                    Section("Diesen Takt füllen") {
                        ForEach([4,2,1], id: \.self) { stride in
                            Button(stride == 1 ? "Jeden Step" : "Jeden \(stride). Step") {
                                let mask: UInt64 = stride == 1 ? 0xffff : stride == 2 ? 0x5555 : 0x1111
                                edit(selected, (p.pads[selected].steps & ~barMask) | mask << (bar * 16))
                            }
                        }
                    }
                    Button("Takt leeren", role: .destructive) { edit(selected, p.pads[selected].steps & ~barMask) }
                } label: { Image(systemName: "ellipsis.circle").font(.title3).frame(width: 36, height: 34) }
                    .accessibilityLabel("Spur bearbeiten")
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 5), count: 8), spacing: 6) {
                ForEach(0..<16, id: \.self) { n in
                    let step = bar * 16 + n
                    let on = p.pads[selected].active(step)
                    Button { toggle(selected, step) } label: {
                        Text("\(step+1)").mono(13).frame(maxWidth: .infinity, minHeight: 39)
                            .foregroundStyle(on ? Color.black : .primary)
                            .background(on ? ink(selected) : .primary.opacity(n%4 == 0 ? 0.21 : 0.085), in: RoundedRectangle(cornerRadius: 9))
                            .overlay { if studio.playing == step { RoundedRectangle(cornerRadius: 9).stroke(Color.primary, lineWidth: 2) } }
                    }.accessibilityIdentifier("step-\(step)").accessibilityValue(on ? "Ein" : "Aus")
                }
            }
        }.padding(12).background(Color.panel, in: RoundedRectangle(cornerRadius: 17))
            .overlay { RoundedRectangle(cornerRadius: 17).stroke(ink(selected).opacity(0.35)) }
    }
}

private struct TrackLine: View {
    @ObservedObject var studio: Studio
    let index: Int
    let bar: Int
    let toggle: (Int) -> Void
    var body: some View {
        let color = ink(index)
        let active = index == studio.selected
        let pad = studio.project.performance.pads[index]
        HStack(spacing: 0) {
            Button {
                studio.selected = index
                studio.player.trigger(index)
            } label: {
                VStack(alignment: .leading, spacing: 2) {
                    Text(studio.take(for: index)?.name ?? "").font(.subheadline.bold()).lineLimit(1)
                    Text(pad.muted ? "MUTE" : studio.solos.contains(index) ? "SOLO" : "PAD " + number(index)).mono(9).opacity(0.7)
                }.padding(.leading, 7).frame(width: 78, height: 46, alignment: .leading)
                    .background(active ? color.opacity(0.16) : Color.panel, in: RoundedRectangle(cornerRadius: 9))
                    .foregroundStyle(active ? color : .primary)
            }.accessibilityIdentifier("track-\(index)")
            ForEach(0..<16, id: \.self) { n in
                let step = n + bar * 16
                let on = pad.active(step)
                let playing = studio.playing == step
                Button { toggle(step) } label: {
                    RoundedRectangle(cornerRadius: 4)
                        .fill(on ? color : .primary.opacity(n%4 == 0 ? 0.17 : 0.08))
                        .overlay { if playing { RoundedRectangle(cornerRadius: 4).stroke(Color.primary, lineWidth: 1.5) } }
                        .frame(maxWidth: .infinity).frame(height: 34)
                        .padding(.horizontal, 1).padding(.leading, n%4 == 0 ? 3 : 0)
                        .frame(height: 46).contentShape(Rectangle())
                }.accessibilityLabel("Pad \(index+1), Step \(step+1)").accessibilityValue(on ? "Ein" : "Aus")
            }
        }.opacity(pad.muted || (!studio.solos.isEmpty && !studio.solos.contains(index)) ? 0.48 : 1)
    }
}

struct Mixer: View {
    @ObservedObject var studio: Studio
    var body: some View {
        VStack(spacing: 12) {
            VStack(spacing: 7) {
                HStack {
                    Label("App-Mix", systemImage: "waveform").font(.headline)
                    Spacer()
                    Text("\(Int((studio.project.performance.master * 100).rounded())) %").mono()
                }
                Slider(value: $studio.project.performance.master, in: 0...1).tint(.jade).accessibilityLabel("App-Lautstärke")
                Text(studio.outputRoute.isEmpty ? "Systemausgang" : studio.outputRoute)
                    .font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
            }.panel()
            HStack {
                Caption("Samples")
                Spacer()
                Button("Alle hörbar") {
                    studio.solos.removeAll()
                    for i in 0..<16 { studio.project.performance.pads[i].muted = false }
                }.font(.subheadline)
            }
            ScrollView {
                VStack(spacing: 7) {
                    ForEach(0..<16, id: \.self) { i in
                        if let take = studio.take(for: i) { channel(i, name: take.name) }
                    }
                    Button("Samples belegen") { studio.page = .live }.padding()
                }
            }
        }.padding(.horizontal, 14)
    }
    private func channel(_ i: Int, name: String) -> some View {
        let pad = studio.project.performance.pads[i]
        let solo = studio.solos.contains(i)
        return HStack(spacing: 9) {
            Button { studio.player.trigger(i) } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(number(i)).mono(10).foregroundStyle(ink(i))
                    Text(name).font(.subheadline.bold()).lineLimit(1)
                }.frame(width: 70, alignment: .leading)
            }.foregroundStyle(.primary)
            Slider(value: $studio.project.performance.pads[i].volume, in: 0...1).tint(ink(i)).accessibilityLabel("Pegel \(name)")
            Button("M") {
                studio.project.performance.pads[i].muted.toggle()
                if solo { studio.solos.remove(i) }
            }
                .mono(14).frame(width: 38, height: 40).foregroundStyle(pad.muted ? Color.black : .primary)
                .background(pad.muted ? Color.ember : .primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
                .accessibilityLabel("Mute \(name)").accessibilityValue(pad.muted ? "Ein" : "Aus")
            Button("S") {
                if solo { studio.solos.remove(i) }
                else { studio.project.performance.pads[i].muted = false; studio.solos.insert(i) }
            }.mono(14).frame(width: 38, height: 40).foregroundStyle(solo ? Color.black : .primary)
                .background(solo ? Color.jade : .primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
                .accessibilityLabel("Solo \(name)").accessibilityValue(solo ? "Ein" : "Aus")
        }.padding(10).background(Color.panel, in: RoundedRectangle(cornerRadius: 14))
    }
}

struct MIDIKey: UIViewRepresentable {
    let change: (Bool) -> Void
    final class Key: UIControl {
        var change: ((Bool) -> Void)?
        private var down = false
        func update(_ next: Bool) {
            guard next != down else { return }
            down = next
            change?(next)
        }
        override func beginTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
            update(true)
            return true
        }
        override func endTracking(_ touch: UITouch?, with event: UIEvent?) { update(false) }
        override func cancelTracking(with event: UIEvent?) { update(false) }
    }
    func makeUIView(context: Context) -> Key { Key() }
    func updateUIView(_ view: Key, context: Context) { view.change = change }
    static func dismantleUIView(_ view: Key, coordinator: ()) { view.update(false) }
}

struct Assign: View {
    @EnvironmentObject var studio: Studio
    let index: Int
    var body: some View {
        NavigationStack {
            List {
                if studio.take(for: index) != nil {
                    Button("Pad leeren", role: .destructive) { studio.assign(nil, to: index); studio.assignPad = nil }
                }
                if studio.project.takes.isEmpty {
                    Button("Vier Drum-Pads laden") { studio.starter(); studio.assignPad = nil }
                }
                Button("Neue Aufnahme") { studio.assignPad = nil; studio.page = .record }
                Button("Dateien und Takes öffnen") { studio.assignPad = nil; studio.page = .library }
                ForEach(studio.project.takes) { take in
                    Button { studio.assign(take, to: index); studio.assignPad = nil } label: {
                        HStack { Text(take.name); Spacer(); Text(String(format: "%.2f s", take.duration)).mono() }
                    }
                    if take.starts.count > 1 {
                        DisclosureGroup("Slices · \(take.starts.count)") {
                            ForEach(take.starts.indices, id: \.self) { k in
                                Button("Slice \(k+1)") { studio.assign(take, to: index, slice: k); studio.assignPad = nil }
                            }
                        }
                    }
                }
            }.navigationTitle("Pad \(index+1) belegen").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Schließen") { studio.assignPad = nil } }
        }.presentationDetents([.medium, .large])
    }
}
