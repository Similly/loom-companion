// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit

struct Live: View {
    @ObservedObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    @State private var setup = false
    private var pattern: Performance { studio.project.performance }
    private var pad: Pad { pattern.pads[studio.selected] }
    private var sync: Bool { bank.firmware != nil && studio.follow }

    var body: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(spacing: 14) {
                    transport
                    routing
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 4), spacing: 8) {
                        ForEach(0..<16, id: \.self) { i in
                            let index = (3 - i/4) * 4 + i%4
                            PadView(index: index, studio: studio, height: min(102, max(64, (proxy.size.height - 393) / 4)))
                        }
                    }
                    sequencer
                    if studio.project.takes.isEmpty {
                        Button { studio.starter() } label: { Label("Vier Drum-Pads laden", systemImage: "plus.circle").action() }
                    }
                }.frame(maxWidth: 560).padding(.horizontal, 16).padding(.vertical, 8)
                    .frame(maxWidth: .infinity)
            }.scrollBounceBehavior(.basedOnSize)
        }
        .onDisappear { bank.releaseAll() }
        .onChange(of: pattern) { old, new in
            if old.mode != new.mode || old.target != new.target || old.base != new.base { bank.releaseAll() }
            studio.patternChanged()
        }
        .onChange(of: setup) { _, open in if open { bank.releaseAll() } }
        .sheet(isPresented: $setup) {
            NavigationStack {
                Form {
                    Section("FM-1 → iPhone") {
                        Toggle("MIDI Clock folgen", isOn: $studio.follow)
                        Text("CLOCK am FM-1 auf send stellen. Der lokale Sequenzer bleibt in allen Modi aktiv.").font(.footnote)
                    }
                    if pattern.mode == .sampler {
                        Section("FM-1 MIDI → App-Samples") {
                            Picker("Eingang", selection: $studio.project.performance.channel) {
                                Text("Alle").tag(0)
                                ForEach(1...16, id: \.self) { Text("Kanal \($0)").tag($0) }
                            }
                            Text("Tipp für Spur 8 · Engine midi und Kanal 8 am FM-1 wählen.").font(.footnote)
                        }
                    }
                    if pattern.mode == .controller {
                        Section("App-Pads → FM-1 Track") {
                            Picker("Ziel", selection: $studio.project.performance.target) {
                                Text("Aktive FM-1-Spur").tag(16)
                                ForEach(1...8, id: \.self) { Text("Track \($0)").tag($0) }
                            }
                            Stepper("Velocity · \(pattern.velocity)", value: $studio.project.performance.velocity, in: 1...127)
                            Text("Aktiv nutzt Kanal 16 mit OTHER CHANNELS auf play selected. Track 1–8 nutzt die Standardkanäle 1–8.").font(.footnote)
                        }
                    }
                    if pattern.mode != .clock {
                        Section("Notenbereich") {
                            Stepper("Pad 01 · \(SampleNames.noteName(pattern.base)) (\(pattern.base))",
                                    value: $studio.project.performance.base, in: 0...112)
                            HStack {
                                Button("− Oktave") { studio.project.performance.base -= 12 }.disabled(pattern.base < 12)
                                Spacer()
                                Button("+ Oktave") { studio.project.performance.base += 12 }.disabled(pattern.base > 100)
                            }.buttonStyle(.borderless)
                        }
                    }
                    Section("Lokaler Takt") {
                        Stepper("\(pattern.tempo) BPM", value: $studio.project.performance.tempo, in: 40...260)
                    }
                    Section("Audio über USB") {
                        LabeledContent("Ausgang", value: studio.outputRoute.isEmpty ? "System" : studio.outputRoute)
                        Text("Mit LOOM-8 0.44-USB gibt der FM-1 den iPhone-Ton direkt am Kopfhörerausgang aus. Pegel am FM-1 unter GLO → SEL → SETTINGS → USB RETURN regeln (BT AUDIO auf off).").font(.footnote)
                    }
                }.navigationTitle("Timing & MIDI").navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button("Fertig") { setup = false } }
            }.presentationDetents([.medium, .large])
        }
    }

    private var routing: some View {
        VStack(spacing: 6) {
            Picker("Performance-Modus", selection: $studio.project.performance.mode) {
                Text("Nur Clock").tag(PerformanceMode.clock)
                Text("MIDI → App").tag(PerformanceMode.sampler)
                Text("App → FM-1").tag(PerformanceMode.controller)
            }.pickerStyle(.segmented)
            if pattern.mode == .controller && bank.firmware == nil {
                HStack {
                    Button("FM-1 verbinden") { Task { await bank.connect() } }.disabled(bank.busy)
                    Button("Ziel & Noten") { setup = true }
                }.font(.caption.bold())
            } else {
                Button { setup = true } label: {
                    Text(routingLabel).font(.caption.weight(.medium))
                    Image(systemName: "chevron.down").font(.caption2)
                }.foregroundStyle(Color.jade)
            }
        }
    }

    private var routingLabel: String {
        switch pattern.mode {
        case .clock: return "Nur Clock · App-Samples"
        case .sampler: return "FM-1 MIDI → App-Samples · " + (pattern.channel == 0 ? "Alle" : "Kanal \(pattern.channel)")
        case .controller:
            let target = pattern.target == 16 ? "Aktive FM-1-Spur" : "Track \(pattern.target)"
            return "Pads → \(target) · Velocity \(pattern.velocity)"
        }
    }

    private var transport: some View {
        HStack(spacing: 14) {
            Button {
                if studio.playing != nil { studio.player.stop() }
                else if sync { setup = true }
                else { studio.player.startLocal() }
            } label: {
                Image(systemName: studio.playing != nil ? "stop.fill" : sync ? "link" : "play.fill")
                    .font(.title3).foregroundStyle(.black).frame(width: 50, height: 50)
                    .background(Color.ember, in: Circle())
            }.accessibilityLabel(studio.playing != nil ? "Stopp" : sync ? "Synchronisation" : "Start")
            Button { setup = true } label: {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(sync && studio.bpm == nil ? "–––" : String(Int((studio.bpm ?? Double(pattern.tempo)).rounded())))
                        .font(.system(size: 30, weight: .bold, design: .monospaced))
                    Caption("BPM")
                }.foregroundStyle(Color.primary)
            }
            Spacer()
            Button { setup = true } label: {
                HStack {
                    VStack(alignment: .trailing, spacing: 4) {
                        Text(sync ? "FM-1 SYNC" : "INTERN").mono(12).foregroundStyle(sync ? Color.jade : .primary)
                        Text(pattern.mode == .clock ? "APP-SAMPLES" : "\(SampleNames.noteName(pattern.base)) – \(SampleNames.noteName(pattern.base + 15))").mono(11).foregroundStyle(.secondary)
                    }
                    Image(systemName: "slider.horizontal.3")
                }
            }
        }.panel()
    }

    private var sequencer: some View {
        VStack(spacing: 12) {
            HStack {
                Menu {
                    ForEach(0..<16, id: \.self) { i in
                        Button("\(i + 1) · \(studio.take(for: i)?.name ?? "Leer")") { studio.selected = i }
                    }
                } label: {
                    Text(String(format: "%02d ▾", studio.selected + 1)).mono(14).foregroundStyle(Color.ember)
                }.accessibilityLabel("Lokales Sample auswählen")
                Button { studio.assignPad = studio.selected } label: {
                    HStack { Text(studio.take(for: studio.selected)?.name ?? "Belegen").font(.headline).lineLimit(1)
                        Image(systemName: "chevron.down").font(.caption) }
                }.foregroundStyle(.primary)
                Spacer()
                Button { studio.project.performance.pads[studio.selected].muted.toggle() } label: {
                    Image(systemName: pad.muted ? "speaker.slash.fill" : "speaker.wave.2.fill").frame(width: 32, height: 32)
                }.accessibilityLabel("Stumm")
                Slider(value: $studio.project.performance.pads[studio.selected].volume, in: 0...1)
                    .frame(maxWidth: 102).accessibilityLabel("Pegel")
            }
            HStack {
                Caption("App-Steps  /  16")
                Spacer()
                Button("Leeren") { studio.project.performance.pads[studio.selected].steps = 0 }
                    .font(.caption).disabled(pad.steps == 0)
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 5), count: 8), spacing: 6) {
                ForEach(0..<16, id: \.self) { i in
                    let on = pad.active(i)
                    Button { studio.project.performance.pads[studio.selected].steps ^= 1 << i } label: {
                        Text("\(i+1)").mono(12).frame(maxWidth: .infinity, minHeight: 36)
                            .foregroundStyle(on ? Color.black : Color.primary.opacity(0.82))
                            .background(on ? Color.ember : Color.primary.opacity(i%4 == 0 ? 0.19 : 0.07),
                                        in: RoundedRectangle(cornerRadius: 7))
                            .overlay { if studio.playing == i { RoundedRectangle(cornerRadius: 7).stroke(Color.jade, lineWidth: 3) } }
                    }.accessibilityIdentifier("step-\(i)").accessibilityValue(on ? "Ein" : "Aus")
                }
            }
        }.panel()
    }
}

struct PadView: View {
    let index: Int
    @ObservedObject var studio: Studio
    var height: CGFloat
    @State private var flash = false
    @State private var pressed = false

    var body: some View {
        let pattern = studio.project.performance
        let controller = pattern.mode == .controller
        let take = studio.take(for: index)
        let selected = studio.selected == index
        let pad = studio.project.performance.pads[index]
        let tint: Color = index/4 % 2 == 0 ? .ember : .jade
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(String(format: "%02d", index+1)).mono(12)
                Spacer()
                if controller { Image(systemName: "pianokeys").font(.caption) }
                else if studio.pending.contains(index) { ProgressView().controlSize(.mini) }
                else if pad.muted { Image(systemName: "speaker.slash.fill").font(.caption) }
                else if take == nil { Image(systemName: "plus").font(.caption) }
                else { Circle().fill(tint).frame(width: 6, height: 6) }
            }.foregroundStyle((flash || (controller && pressed)) ? Color.black : .secondary)
            Spacer(minLength: 0)
            if controller {
                Text(SampleNames.noteName(pattern.base + index)).font(.headline)
                Text("MIDI \(pattern.base + index)").mono(10)
            } else if let take {
                Text(take.name).font(.system(size: 15, weight: .bold, design: .rounded)).lineLimit(1).minimumScaleFactor(0.72)
                Text(pad.slice.map { "SL \($0+1)" } ?? SampleNames.noteName(studio.project.performance.base + index))
                    .mono(10).opacity(0.7)
            }
        }.padding(10).frame(maxWidth: .infinity).frame(height: height)
            .foregroundStyle((flash || (controller && pressed)) ? Color.black : Color.primary)
            .background((flash || (controller && pressed)) ? tint : take == nil && !controller ? Color.panel : tint.opacity(0.16), in: RoundedRectangle(cornerRadius: 14))
            .overlay { RoundedRectangle(cornerRadius: 14).stroke(selected ? tint : .primary.opacity(0.07), lineWidth: selected ? 2 : 1) }
            .contentShape(Rectangle())
            .onLongPressGesture(minimumDuration: 0.5, maximumDistance: 18) {
                if !controller { studio.assignPad = index }
            } onPressingChanged: { down in
                guard !controller else { return }
                if down && !pressed && take != nil { studio.selected = index; studio.player.trigger(index) }
                pressed = down
            }
            .onChange(of: controller) { _, _ in pressed = false; flash = false }
            .onTapGesture { if !controller && take == nil { studio.assignPad = index } }
            .overlay {
                if controller {
                    MIDIKey { down in
                        pressed = down
                        if down { studio.bank.press(index, pattern: pattern) }
                        else { studio.bank.release(index) }
                    }.allowsHitTesting(studio.bank.firmware != nil)
                }
            }
            .task(id: studio.hits[index]) {
                guard let date = studio.hits[index], date.timeIntervalSinceNow > -0.15 else { return }
                flash = true
                try? await Task.sleep(for: .milliseconds(110))
                if !Task.isCancelled { withAnimation(.easeOut(duration: 0.12)) { flash = false } }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("pad-\(index)")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction {
                if controller {
                    studio.bank.press(index, pattern: pattern)
                    Task {
                        try? await Task.sleep(for: .milliseconds(180))
                        studio.bank.release(index)
                    }
                } else if take == nil { studio.assignPad = index }
                else { studio.selected = index; studio.player.trigger(index) }
            }
            .accessibilityAction(named: "Belegen") { studio.assignPad = index }
    }
}

private struct MIDIKey: UIViewRepresentable {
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
