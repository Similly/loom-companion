// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit

struct SoundEditor: View {
    @ObservedObject var studio: Studio
    let slot: Int
    @Environment(\.dismiss) private var dismiss
    @State private var analyzing = false
    @State private var result = ""
    private var sound: Binding<Sound> { $studio.project.performance.slots[slot].settings }
    private var s: Sound { sound.wrappedValue }
    private var take: Take? { studio.take(for:slot%16) }
    private func slider(_ label: String, _ value: Binding<Float>, _ range: ClosedRange<Float> = 0...1) -> some View {
        VStack {
            HStack { Text(label); Spacer(); Text(String(format:"%.2f",value.wrappedValue)).mono(12).foregroundStyle(.secondary) }
            Slider(value:value,in:range)
        }
    }
    private func estimate() {
        guard let take else { return }
        let slice = studio.project.performance.slots[slot].slice
        let range = slice.flatMap { take.slices.indices.contains($0) ? take.slices[$0] : nil } ?? take.bounds
        analyzing = true
        Task {
            let detected = await Task.detached {
                guard let audio = try? StudioFiles.read(take,range:range) else { return Double?.none }
                return SliceGrid.estimate(audio[...], rate:take.rate)
            }.value
            if let detected { sound.bpm.wrappedValue = detected; result = "Tempo geschätzt · bei Bedarf korrigieren" }
            else { result = "Kein eindeutiger Puls" }
            analyzing = false
        }
    }
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Modus",selection:sound.mode) {
                        ForEach(PlayMode.allCases,id:\.self) { Text($0.rawValue).tag($0) }
                    }.pickerStyle(.segmented).onChange(of:s.mode) { _,mode in
                        if mode != .loop { sound.frozenBars.wrappedValue = 0 }
                    }
                    Toggle("Rückwärts",isOn:sound.reverse)
                    Stepper(s.choke == 0 ? "Choke aus" : "Choke-Gruppe \(s.choke)",value:sound.choke,in:0...8)
                    if s.mode == .loop {
                        Toggle("Mit Transport starten",isOn:Binding(get:{ s.frozenBars > 0 },set:{
                            sound.frozenBars.wrappedValue = $0 ? max(1,take?.bars ?? 1) : 0
                        }))
                    }
                } footer: { Text("Gate klingt beim Halten. Loop startet und stoppt per Tipp. Pads derselben Choke-Gruppe stoppen einander.") }
                Section("Tonhöhe") {
                    Stepper("Pitch · \(s.pitch) Halbtöne",value:sound.pitch,in:-24...24)
                    Stepper("Fine · \(s.fine) Cent",value:sound.fine,in:-100...100)
                    Toggle("COND · Grundton folgen",isOn:sound.follow)
                    Text("Stimmt den Grundton des Samples auf den aktuellen Akkord. Grundton im Chop-Editor prüfen. Für Keys und Chords gilt die Tonart des FM-1.").font(.footnote)
                }
                Section {
                    Toggle("Time-Stretch",isOn:sound.sync)
                    Stepper(String(format:"Original · %.1f BPM",s.bpm),value:sound.bpm,in:30...300,step:0.5)
                    Button(analyzing ? "Analysiere …" : "BPM erkennen") { estimate() }.disabled(analyzing)
                    if !result.isEmpty { Text(result).font(.footnote) }
                } header: { Text("Tempo") } footer: { Text("Sync folgt dem laufenden Tempo. Die Tonhöhe bleibt separat einstellbar.") }
                Section("Pegel & Panorama") {
                    slider("Pegel",$studio.project.performance.slots[slot].volume)
                    slider("Pan",sound.pan,-1...1)
                }
                Section("Hüllkurve · Sekunden") {
                    slider("Attack",sound.attack,0...2)
                    slider("Decay · 0 hält den Pegel",sound.decay,0...4)
                    slider("Release",sound.release,0...3)
                }
                Section("Filter") {
                    Picker("Typ",selection:sound.filter) {
                        ForEach(ToneFilter.allCases,id:\.self) { Text($0.rawValue).tag($0) }
                    }
                    slider("Cutoff",sound.cutoff)
                    slider("Resonanz",sound.resonance)
                }
                Section("Farbe") {
                    slider("Drive",sound.drive)
                    slider("Bitcrush",sound.crush)
                    slider("Sättigung",sound.saturation)
                }
                Button("Klang zurücksetzen") { sound.wrappedValue = Sound() }
            }.navigationTitle(SamplingSession.label(slot)+" · "+(take?.name ?? "Sound")).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement:.topBarLeading) {
                        Button { studio.player.trigger(slot%16) } label: { Label("Anhören",systemImage:"play.fill") }
                    }
                    ToolbarItem(placement:.confirmationAction) { Button("Fertig") { dismiss() } }
                }
        }
    }
}

struct StepEdit: View {
    @ObservedObject var studio: Studio
    let slot: Int
    let step: Int
    @Environment(\.dismiss) var dismiss
    @State var value: StepSound
    var body: some View {
        NavigationStack {
            Form {
                Stepper("Pitch · \(value.pitch)",value:$value.pitch,in:-24...24)
                Stepper("Velocity · \(value.velocity)",value:$value.velocity,in:1...127)
                Toggle("Cutoff",isOn:Binding(get:{value.cutoff != nil},set:{ value.cutoff = $0 ? 0.6 : nil }))
                if value.cutoff != nil {
                    Slider(value:Binding(get:{value.cutoff ?? 0.6},set:{value.cutoff=$0}))
                }
                Button("Step-Werte löschen",role:.destructive) {
                    studio.project.performance.slots[slot].locks?[step] = nil; dismiss()
                }
            }.navigationTitle("Step \(step%64+1)").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    Button("Sichern") {
                        var pad = studio.project.performance.slots[slot]
                        var locks = pad.locks ?? [:]
                        locks[step] = value
                        pad.locks = locks
                        pad.steps |= UInt64(1) << (step%64)
                        studio.project.performance.slots[slot] = pad
                        dismiss()
                    }
                }
        }.presentationDetents([.medium])
    }
}

struct Perform: View {
    @ObservedObject var studio: Studio
    @ObservedObject var session: SamplingSession
    @State private var active: LiveFX?
    @State private var point = CGPoint(x:0.5,y:0.35)
    @State private var selected = LiveFX.filter
    private func apply(_ fx: LiveFX?,_ p: CGPoint) {
        active = fx
        if let fx { selected = fx }
        point = p
        studio.player.rack.effect(fx,x:Float(p.x),y:Float(1-p.y))
    }
    private var xy: some View {
        GeometryReader { geo in
            ZStack {
                Canvas { ctx,size in
                    for i in 1...7 {
                        let f = CGFloat(i)/8
                        ctx.fill(Path(CGRect(x:f*size.width,y:0,width:1,height:size.height)),with:.color(.jade.opacity(0.13)))
                        ctx.fill(Path(CGRect(x:0,y:f*size.height,width:size.width,height:1)),with:.color(.jade.opacity(0.13)))
                    }
                }
                VStack(spacing:6) {
                    Text(selected.rawValue).font(.title2.bold())
                    Text("X · Intensität    Y · Mix").mono(11)
                }.opacity(active == nil ? 0.8 : 0.35)
                if active != nil {
                    Circle().fill(Color.jade).frame(width:24,height:24).position(x:geo.size.width*point.x,y:geo.size.height*point.y)
                }
            }.background(Color.jade.opacity(0.08),in:RoundedRectangle(cornerRadius:16))
                .contentShape(Rectangle()).gesture(DragGesture(minimumDistance:0).onChanged {
                    apply(selected,CGPoint(x:min(1,max(0,$0.location.x/geo.size.width)),y:min(1,max(0,$0.location.y/geo.size.height))))
                }.onEnded { _ in apply(nil,point) })
        }
    }
    @Environment(\.verticalSizeClass) private var vertical
    private var surface: some View {
        VStack(spacing:9) {
            HStack {
                Text("App-Mix").font(.headline)
                Spacer()
                Button {
                    if session.target != nil {
                        if session.freezing { session.cancel() } else { session.finish() }
                    } else { session.source = .app; session.begin() }
                } label: {
                    Label(session.target == nil ? "Resample" : "Stopp",systemImage:session.target == nil ? "record.circle" : "stop.fill")
                }.tint(.red).disabled(session.busy)
            }
            xy
            Text(session.status.isEmpty ? "Effekt halten oder im Feld bewegen" : session.status).font(.caption).foregroundStyle(.secondary)
        }
    }
    private var controls: some View {
            LazyVGrid(columns:Array(repeating:GridItem(.flexible()),count:2),spacing:6) {
                ForEach(LiveFX.allCases,id:\.self) { fx in
                    Text(fx.rawValue).font(.subheadline.bold()).frame(maxWidth:.infinity,minHeight:vertical == .compact ? 39 : 44)
                        .foregroundStyle(active == fx ? Color.black : .primary)
                        .background(active == fx ? Color.ember : selected == fx ? Color.ember.opacity(0.25) : Color.panel,in:RoundedRectangle(cornerRadius:12))
                        .overlay { MIDIKey { down in
                            if down { apply(fx,CGPoint(x:0.5,y:0.12)) }
                            else if active == fx { apply(nil,point) }
                        } }
                }
            }
    }
    var body: some View {
        Group {
            if vertical == .compact {
                HStack(spacing:16) { surface; controls }
            } else {
                VStack(spacing:9) { surface; controls }
            }
        }.padding(.horizontal,14).padding(.bottom,6)
            .onAppear { studio.player.activate() }
            .onChange(of:vertical) { _,_ in apply(nil,point) }
            .onDisappear { apply(nil,point) }
    }
}
