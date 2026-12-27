// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit

struct Melody: View {
    @ObservedObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    let layout: LayoutKind
    @Binding var options: Bool
    @Environment(\.verticalSizeClass) private var vertical
    @State private var degree: Int?
    @State private var previous = [Int]()
    @State private var voice: Voicing?
    @State private var modifier = ColorTone.plain
    @State private var hold = false
    @State private var pressed = [Int]()
    @State private var fingers = [Int]()
    private var compact: Bool { vertical == .compact }
    private var p: Performance { studio.project.performance }
    private var cond: Conductor? { p.destination.remote || p.pads[studio.selected].settings.follow ? bank.conductor : nil }
    private var direct: Bool { cond?.direct(p) == true }
    private var leads: Bool { direct || (track != nil && cond?.leader == track?.id) }
    private var h: Harmony {
        var result = p.harmony
        if let cond { result.key = cond.key; result.scale = cond.scale }
        if leads { result.inversion = 0; result.leading = false; result.spread = false; result.strum = 0 }
        return result
    }
    private var track: FMTrack? { bank.track(p) }
    private var bass: Int? { bank.bassChannel(h.bassTrack, pattern: p) }
    private var harmony: Binding<Harmony> { $studio.project.performance.harmony }

    var body: some View {
        VStack(spacing: compact ? 3 : 9) {
            tuning
            if layout == .chords {
                if compact {
                    HStack(spacing: 18) { dial.frame(maxWidth: 250); degrees }
                } else {
                    dial.frame(maxHeight: 235)
                    degrees.frame(maxHeight: 225)
                }
            } else {
                keyboard
            }
        }
        .sheet(isPresented: $options) { settings }
        .onChange(of: bank.releaseID) { _, _ in clear() }
        .onChange(of: h) { _, _ in stop() }
        .onChange(of: vertical) { _, _ in stop() }
        .onDisappear { bank.releaseAll() }
    }

    private var tuning: some View {
        HStack(spacing: 6) {
            if let cond {
                Label(cond.tonality, systemImage: "link").foregroundStyle(Color.jade)
            } else {
                Menu {
                    Picker("Grundton", selection: harmony.key) {
                        ForEach(0..<12, id: \.self) { i in Text(Harmony.names[i]).tag(i) }
                    }
                } label: { Text(Harmony.names[h.key] + " ▾").frame(minWidth: 35) }
                Menu {
                    Picker("Tonleiter", selection: harmony.scale) {
                        ForEach(ScaleKind.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                    }
                } label: { Text(h.scale.rawValue + " ▾") }
            }
            Spacer(minLength: 0)
            Button { harmony.octave.wrappedValue -= 1 } label: { Image(systemName: "minus").frame(width: 31, height: 34) }
                .disabled(h.octave <= 1).accessibilityLabel("Oktave tiefer")
            Text("Okt \(h.octave)").mono(11).foregroundStyle(.primary)
            Button { harmony.octave.wrappedValue += 1 } label: { Image(systemName: "plus").frame(width: 31, height: 34) }
                .disabled(h.octave >= 5).accessibilityLabel("Oktave höher")
            Divider().frame(height: 17)
            Button { stop() } label: { Image(systemName: "stop.circle.fill").font(.title3).frame(width: 38,height: 35) }
                .accessibilityLabel("Gespielte Noten stoppen")
        }.font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.7)
            .padding(.leading, 10).background(Color.panel, in: RoundedRectangle(cornerRadius: 12))
    }

    private var dial: some View {
        HStack(spacing: 6) {
            ChordDial(modifier: $modifier)
                .onChange(of: modifier) { _, _ in if let degree { play(degree) } }
                .aspectRatio(1, contentMode: .fit)
            if !compact {
                VStack(alignment: .leading, spacing: 9) {
                    Text(voice?.title ?? Harmony.names[h.key] + (h.scale == .minor ? "m" : ""))
                        .font(.system(size: 35, weight: .black, design: .rounded)).lineLimit(1).minimumScaleFactor(0.45)
                        .foregroundStyle(voice == nil ? Color.secondary : .jade)
                    if let voice {
                        Text(voice.notes.map(SampleNames.noteName).joined(separator: " ")).mono(11).lineLimit(3).accessibilityIdentifier("chord-readout")
                    } else {
                        Text("Akkord halten und im Kreis ziehen.").font(.caption).foregroundStyle(.secondary)
                    }
                    if direct {
                        Text("REC + PLAY am FM-1").font(.caption.bold()).foregroundStyle(Color.jade)
                    } else if p.destination.remote { bassButton }
                }.frame(width: 115, alignment: .leading)
            }
        }.frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var bassButton: some View {
        Button { stop(); options = true } label: {
            Label(h.bassTrack == 0 ? "Bass aus" : bass != nil ? "Bass T\(h.bassTrack)" : "Bass pausiert", systemImage: "waveform")
                .font(.caption.bold()).lineLimit(1).minimumScaleFactor(0.7)
        }.buttonStyle(.bordered).tint(bass == nil ? .secondary : Color.jade)
    }

    private var degrees: some View {
        let count = h.scale.intervals.count
        let columns = count == 5 ? 3 : count == 7 ? 4 : 5
        let rows = (count + columns) / columns
        return VStack(spacing: 8) {
            ForEach(0..<rows, id: \.self) { row in
                HStack(spacing: 7) {
                    ForEach(0..<columns, id: \.self) { column in
                        let i = row*columns+column
                        if i == count {
                            Button {
                                hold.toggle()
                                if !hold && pressed.isEmpty { silence() }
                            } label: {
                                VStack(spacing: 6) {
                                    Image(systemName: hold ? "lock.fill" : "lock.open")
                                    Text("Hold").font(.subheadline.bold())
                                }.frame(maxWidth: .infinity, maxHeight: .infinity)
                                    .foregroundStyle(hold ? Color.black : Color.ember)
                                    .background(hold ? Color.ember : Color.panel, in: RoundedRectangle(cornerRadius: 15))
                            }.accessibilityIdentifier("hold")
                        } else if i < count { chordKey(i) }
                    }
                }
            }
        }
    }

    private func chordKey(_ i: Int) -> some View {
        let on = degree == i
        let label = h.chord(i, color: modifier).title
        let tint: Color = i == 0 ? .ember : .jade
        return VStack(spacing: 5) {
            Text(["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"][i]).mono(11).opacity(0.68)
            Text(label).font(.system(size: 21,weight: .bold,design: .rounded)).minimumScaleFactor(0.43).lineLimit(1)
        }.padding(.horizontal, 4).frame(maxWidth: .infinity, maxHeight: .infinity)
            .foregroundStyle(on ? Color.black : Color.primary)
            .background(on ? tint : tint.opacity(i == 0 ? 0.23 : 0.13), in: RoundedRectangle(cornerRadius: 15))
            .overlay {
                MIDIKey { down in
                    if down {
                        pressed.append(i)
                        if hold && degree == i { silence() } else { play(i) }
                    } else {
                        pressed.removeAll { $0 == i }
                        if !hold && degree == i {
                            if let next = pressed.last { play(next) } else { silence() }
                        }
                    }
                }
            }
            .accessibilityElement(children: .ignore).accessibilityLabel(label)
            .accessibilityIdentifier("chord-\(i)").accessibilityAddTraits(.isButton)
            .accessibilityAction { if degree == i { silence() } else { play(i) } }
    }

    private func play(_ i: Int) {
        let full = h.chord(i, color: modifier, previous: previous)
        let v = leads ? full.conductorVoicing : full
        previous = v.notes
        degree = i
        voice = v
        perform(v.notes, v)
    }
    private func perform(_ notes: [Int], _ chord: Voicing? = nil, velocity: Int? = nil) {
        var pattern = p
        pattern.harmony = h
        if let velocity { pattern.velocity = velocity }
        bank.perform(notes, chord: chord, pattern: pattern, sample: studio.selected, root: studio.take(for: studio.selected)?.root)
    }
    private func silence() { degree = nil; voice = nil; perform([]) }
    private func clear() {
        degree = nil; voice = nil; pressed.removeAll(); fingers.removeAll()
        hold = false; previous.removeAll(); modifier = .plain
    }
    private func stop() { clear(); bank.releaseAll() }

    private var keyboard: some View {
        VStack(spacing: 8) {
            if !compact {
                HStack {
                    Text(fingers.isEmpty ? "Zwei Oktaven" : fingers.map(SampleNames.noteName).joined(separator: " ")).mono(13)
                    Spacer()
                    Button { harmony.locked.wrappedValue.toggle() } label: {
                        Label("Skala", systemImage: h.locked ? "lock.fill" : "lock.open")
                    }.buttonStyle(.bordered).tint(h.locked ? Color.jade : .secondary)
                }
            }
            ForEach(0..<(compact ? 1 : 2), id: \.self) { row in
                PianoRow(start: (h.octave + (compact ? 1 : 2-row))*12, octaves: compact ? 2 : 1, harmony: h, fingers: fingers) { old, new, strength in
                    if let old { fingers.removeAll { $0 == old } }
                    if let new { fingers.append(new) }
                    let velocity = min(127, max(1, Int(Double(p.velocity) * (0.50 + strength*0.75))))
                    perform(fingers, velocity: velocity)
                }.id("\(row)-\(h.key)-\(h.scale)-\(h.octave)-\(h.locked)-\(bank.releaseID)")
            }
        }
    }

    private var settings: some View {
        NavigationStack {
            Form {
                if layout == .chords && p.destination.remote && !direct {
                    Section {
                        Picker("Bassspur", selection: harmony.bassTrack) {
                            Text("Aus").tag(0)
                            if let map = bank.instruments {
                                ForEach(map.tracks, id: \.id) { t in
                                    Text("T\(t.id) · \(t.name)").tag(t.id)
                                        .disabled(bank.bassChannel(t.id, pattern: p) == nil)
                                }
                            } else if h.bassTrack > 0 { Text("T\(h.bassTrack) · pausiert").tag(h.bassTrack) }
                        }.disabled(bank.instruments == nil && h.bassTrack == 0)
                        if h.bassTrack != 0 { Stepper("Bass-Oktave \(h.bassOctave)", value: harmony.bassOctave, in: 1...3) }
                    } header: { Text("Zusätzlicher App-Bass") } footer: {
                        Text(bank.instruments == nil ? "Die Spurwahl braucht den verbundenen FM-1 mit LOOM-8 USB2." :
                             cond != nil ? "Nutze für eine eigene Basslinie am FM-1 Diatonic. Der App-Bass spielt nur auf unabhängigen Spuren mit eigenem Kanal und Follows Conductor auf No." :
                             "Wähle eine zweite Synth-Spur mit eigenem Kanal. Pro Akkord spielt sie den Grundton.")
                    }
                }
                if layout == .chords && leads {
                    Section("Conductor") {
                        Text("Der tiefste Ton bestimmt den Grundton. Akkorde werden zusammen in Grundstellung gespielt. Bei Nonen entfällt die Quinte für die vier Plätze am FM-1.")
                    }
                } else if layout == .chords {
                    Section("Akkorde") {
                        Toggle("Kurze Stimmwege", isOn: harmony.leading)
                        if !h.leading { Stepper("Umkehrung \(h.inversion)", value: harmony.inversion, in: 0...2) }
                        Toggle("Weite Lage", isOn: harmony.spread)
                        Stepper(h.strum == 0 ? "Strum aus" : "Strum · \(h.strum) ms", value: harmony.strum, in: 0...90, step: 5)
                    }
                } else {
                    Toggle("Nur Skalentöne", isOn: harmony.locked)
                    Text("Unten anschlagen für lautere Töne. Seitlich über die Tasten streichen zum Gleiten.").font(.footnote)
                }
                if !direct { Stepper("Velocity · \(p.velocity)", value: $studio.project.performance.velocity, in: 1...127) }
                if p.destination.remote {
                    Text("Zum Aufnehmen REC am FM-1 verwenden. Der App-Sequenzer bleibt bei deinen Samples.").font(.footnote)
                }
            }.navigationTitle(layout == .chords ? "Klang & Bass" : "Keyboard").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Fertig") { options = false } }
        }
    }
}

private struct ChordDial: View {
    @Binding var modifier: ColorTone
    private let modes: [ColorTone] = [.seventh,.ninth,.major,.sus4,.sus2,.minor,.dim,.aug]
    @State private var amount = CGSize.zero
    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            let r = side / 2
            ZStack {
                Circle().fill(Color.panel)
                Circle().stroke(Color.secondary.opacity(0.2)).padding(side*0.17)
                ForEach(0..<8, id: \.self) { i in
                    let a = Double(i)*Double.pi/4
                    Text(modes[i].rawValue).mono(11)
                        .foregroundStyle(modifier == modes[i] ? Color.jade : Color.secondary)
                        .offset(x: sin(a)*r*0.78, y: -cos(a)*r*0.78)
                }
                Circle().fill(Color.jade).frame(width: side*0.29)
                    .overlay { Image(systemName: "arrow.up.and.down.and.arrow.left.and.right").foregroundStyle(.black) }
                    .offset(amount)
            }.frame(width: side, height: side).contentShape(Circle())
                .gesture(DragGesture(minimumDistance: 0).onChanged { value in
                    let x = value.location.x-r, y = value.location.y-r
                    let distance = hypot(x,y), factor = min(1, r*0.49/max(1,distance))
                    amount = CGSize(width: x*factor, height: y*factor)
                    modifier = distance < r*0.22 ? .plain : modes[(Int((atan2(x,-y)*4 / .pi).rounded())+8)%8]
                }.onEnded { _ in modifier = .plain; amount = .zero })
                .accessibilityLabel("Akkord verändern")
        }
    }
}

private struct PianoRow: View {
    let start, octaves: Int
    let harmony: Harmony
    let fingers: [Int]
    let change: (Int?, Int?, Double) -> Void
    private var whites: [Int] {
        let scale = harmony.locked ? harmony.scale.intervals : ScaleKind.major.intervals
        return (0..<(scale.count * octaves)).map { i in
            start + (harmony.locked ? harmony.key : 0) + (i / scale.count) * 12 + scale[i % scale.count]
        }
    }
    var body: some View {
        GeometryReader { geo in
            let notes = whites
            let w = geo.size.width/CGFloat(notes.count)
            ZStack(alignment: .topLeading) {
                ForEach(notes.indices, id: \.self) { i in
                    let n = notes[i]
                    key(n, dark: false).frame(width: w-2,height: geo.size.height).offset(x: CGFloat(i)*w)
                }
                if !harmony.locked {
                    ForEach(notes.indices, id: \.self) { i in
                        if [0,1,3,4,5].contains(i%7) {
                            key(notes[i]+1, dark: true).frame(width: w*0.61,height: geo.size.height*0.6)
                                .offset(x: CGFloat(i+1)*w-w*0.305)
                        }
                    }
                }
            }.frame(width: geo.size.width,height: geo.size.height, alignment: .topLeading)
                .overlay { PianoTouch(white: notes, locked: harmony.locked, change: change) }
        }
    }

    private func key(_ n: Int, dark: Bool) -> some View {
        let active = fingers.contains(n)
        let root = n%12 == harmony.key
        return RoundedRectangle(cornerRadius: 7)
            .fill(active ? Color.ember : dark ? Color(white: 0.11) : Color(white: 0.91))
            .overlay(alignment: .bottom) {
                VStack(spacing: 5) {
                    if root { Circle().fill(Color.jade).frame(width: 7,height: 7) }
                    if !dark || root {
                        Text(SampleNames.noteName(n)).mono(dark ? 9 : 12).foregroundStyle(dark && !active ? .white : .black)
                    }
                }.padding(.bottom, 10)
            }
    }
}

private struct PianoTouch: UIViewRepresentable {
    let white: [Int]
    let locked: Bool
    let change: (Int?, Int?, Double) -> Void
    final class Surface: UIView {
        var data: PianoTouch?
        var sounding = [ObjectIdentifier:Int]()
        private func track(_ touches: Set<UITouch>, ended: Bool) {
            guard let data, bounds.width > 0 else { return }
            let width = bounds.width/CGFloat(data.white.count)
            for touch in touches {
                let key = ObjectIdentifier(touch)
                let point = touch.location(in: self)
                var next: Int?
                let strength = max(0,min(1,point.y/max(1,bounds.height)))
                if !ended && bounds.contains(point) {
                    let x = point.x/width, i = Int(x.rounded())-1
                    if !data.locked && strength < 0.60 && abs(x-CGFloat(i+1)) < 0.305 &&
                        data.white.indices.contains(i) && [0,1,3,4,5].contains(i%7) {
                        next = data.white[i]+1
                    } else { next = data.white[min(Int(x),data.white.count-1)] }
                }
                let old = sounding[key]
                if old == next { continue }
                sounding[key] = nil
                let up = old.flatMap { sounding.values.contains($0) ? nil : $0 }
                let down = next.flatMap { sounding.values.contains($0) ? nil : $0 }
                sounding[key] = next
                if up != nil || down != nil { data.change(up, down, strength) }
            }
        }
        override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { track(touches, ended: false) }
        override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { track(touches, ended: false) }
        override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { track(touches, ended: true) }
        override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { track(touches, ended: true) }
    }
    func makeUIView(context: Context) -> Surface {
        let view = Surface()
        view.isMultipleTouchEnabled = true
        return view
    }
    func updateUIView(_ uiView: Surface, context: Context) { uiView.data = self }
}
