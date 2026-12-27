// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import AVFoundation
import LoomKit

struct BankStrip: View {
    @ObservedObject var studio: Studio
    var samples = false
    var body: some View {
        HStack(spacing: 5) {
            if samples { SampleBrowserButton(studio: studio).disabled(studio.sampling.capturing || studio.sampling.busy) }
            else { Text("BANK").mono(10).foregroundStyle(.secondary) }
            ForEach(0..<4, id: \.self) { i in
                let active = studio.project.performance.bank == i
                Button { studio.changeBank(i) } label: {
                    HStack(spacing: 4) {
                        Text(["A","B","C","D"][i]).mono(14)
                        let n = studio.project.performance.slots[i*16..<(i+1)*16].filter { $0.take != nil }.count
                        if n > 0 { Text("\(n)").mono(10).opacity(0.7) }
                    }.frame(maxWidth:.infinity,minHeight:34)
                        .foregroundStyle(active ? Color.black : .primary)
                        .background(active ? Color.jade : Color.panel,in:RoundedRectangle(cornerRadius:10))
                }.accessibilityLabel("Bank " + ["A","B","C","D"][i])
            }
        }
    }
}

struct Sampler: View {
    @ObservedObject var studio: Studio
    @ObservedObject var session: SamplingSession
    @ObservedObject var rec: Recorder
    @State private var input = false
    @State private var sound = false
    @State private var moving = false
    @State private var drop: [Int] = []
    @State private var pressed = Set<Int>()
    @State private var waveform = [Float]()
    @State private var clipboard: Int?
    @Environment(\.verticalSizeClass) private var vertical
    private var p: Performance { studio.project.performance }
    private var address: Int { p.offset+studio.selected }
    private var current: Take? { studio.take(for:studio.selected) }
    private var sourceName: String {
        if session.source == .app { return "App-Mix" }
        if !rec.active { return "Eingang wählen" }
        let name = rec.channels == 10 ? (rec.channel >= 3 ? "FM-1 · T\(rec.channel-2)" : rec.channel == 0 ? "FM-1 · Mix" : "Kanal \(rec.channel)") :
            rec.inputs.first(where: { $0.uid == rec.input })?.portName ?? "Eingang"
        return name + (session.source == .both ? " + App" : "")
    }
    private var ready: Bool { session.source == .app || rec.active }
    private var sampleHeader: some View {
        HStack(spacing: 10) {
            Button { input = true } label: {
                VStack(alignment:.leading,spacing:4) {
                    Text("QUELLE  ⌄").mono(10).foregroundStyle(.secondary)
                    Text(sourceName).font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.7)
                }.frame(maxWidth:.infinity,alignment:.leading).contentShape(Rectangle())
            }.accessibilityIdentifier("source").disabled(session.capturing)
            Canvas { context,size in
                let width = size.width/CGFloat(max(1,waveform.count))
                for (i,peak) in waveform.enumerated() {
                    let h = max(2,min(size.height,CGFloat(peak)*size.height*1.35))
                    context.fill(Path(CGRect(x:CGFloat(i)*width,y:(size.height-h)/2,width:max(1,width-1),height:h)),
                                 with:.color(session.target == nil ? .jade : .red))
                }
            }.frame(width:92,height:32)
            Button {
                if session.target != nil {
                    if session.freezing { session.cancel() } else { session.finish() }
                } else if ready { session.begin() } else { input = true }
            } label: {
                Image(systemName:session.target == nil ? "record.circle" : "stop.circle.fill")
                    .font(.system(size:36)).foregroundStyle(.red)
            }.disabled(session.busy).accessibilityLabel(session.target == nil ? "Aufnehmen" : "Aufnahme beenden")
        }.padding(10).background(Color.panel,in:RoundedRectangle(cornerRadius:15))
    }
    private var timing: some View {
        HStack {
            Menu {
                Picker("Länge",selection:$session.bars) {
                    ForEach([1,2,4,8],id:\.self) { n in Text(n == 1 ? "1 Takt" : "\(n) Takte").tag(n) }
                }
            } label: { Text(session.bars == 1 ? "1 Takt ▾" : "\(session.bars) Takte ▾") }
            Spacer()
            Button { if ready { session.skip() } else { input = true } } label: { Label("Skip Back",systemImage:"gobackward") }
            Spacer()
            Button { if ready { session.begin(freezeBars:session.bars) } else { input = true } } label: { Label("Freeze",systemImage:"snowflake") }
        }.font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.7).frame(minHeight:33).disabled(session.capturing)
    }
    private func touch(_ i: Int, down: Bool) {
        let slot = i+p.offset
        if down {
            pressed.insert(slot)
            studio.selected = i
            if studio.take(for:i) != nil { studio.player.trigger(i) }
            else if !session.capturing {
                if ready { session.begin(slot) }
                else { input = true }
            }
        } else {
            guard pressed.remove(slot) != nil else { return }
            if session.target == slot && !session.freezing { session.finish() }
            studio.player.up(i)
        }
    }
    private func pad(_ i: Int) -> some View {
        let slot = p.offset+i
        let pad = p.slots[slot]
        let take = studio.take(for:i)
        let selected = i == studio.selected
        let recording = session.target == slot
        let color: Color = recording ? .red : pad.settings.mode == .loop ? .jade : ink(i)
        let lit = recording || pressed.contains(slot)
        return VStack(alignment:.leading,spacing:3) {
            HStack {
                Text(SamplingSession.label(slot)).mono(11)
                Spacer()
                if recording { Image(systemName:"record.circle") }
                else if take == nil { Image(systemName:moving ? "arrow.down" : "plus") }
                else if pad.muted { Image(systemName:"speaker.slash.fill") }
                else if pad.settings.mode == .loop { Image(systemName:"repeat") }
                else if pad.slice != nil { Image(systemName:"scissors") }
            }.font(.caption).opacity(0.8)
            Spacer(minLength:0)
            if let take {
                Text(take.name).font(.system(size:15,weight:.bold,design:.rounded)).lineLimit(1).minimumScaleFactor(0.67)
                if vertical != .compact { Text(pad.slice.map { "Slice \($0+1)" } ?? pad.settings.mode.rawValue).mono(10).opacity(0.7) }
            }
        }.padding(vertical == .compact ? 5 : 8).frame(maxWidth:.infinity,maxHeight:.infinity)
            .foregroundStyle(lit ? Color.black : take == nil ? .secondary : .primary)
            .background(lit ? color : take == nil ? Color.panel : color.opacity(0.19),in:RoundedRectangle(cornerRadius:13))
            .overlay { RoundedRectangle(cornerRadius:13).stroke(selected ? color : Color.primary.opacity(0.06),lineWidth:selected ? 2 : 1) }
            .contentShape(Rectangle())
            .overlay { if !moving { MIDIKey { touch(i,down:$0) } } }
            .accessibilityElement(children:.ignore).accessibilityLabel(take?.name ?? "Leer").accessibilityIdentifier("sample-\(i)").accessibilityAddTraits(.isButton)
    }
    @ViewBuilder private func cell(_ i: Int) -> some View {
        if moving {
            let slot = p.offset+i
            pad(i).draggable("loom-pad-\(slot)").dropDestination(for:String.self) { values,_ in
                guard let text = values.first, text.hasPrefix("loom-pad-"), let from = Int(text.dropFirst(9)),
                      (0..<64).contains(from), from != slot, p.slots[from].take != nil else { return false }
                drop = [from,slot]; return true
            }.onTapGesture {
                if let from = clipboard, from != slot { drop = [from,slot] }
                else if p.slots[slot].take != nil { clipboard = slot }
            }
        } else { pad(i) }
    }

    private var pads: some View {
        VStack(spacing:7) {
            ForEach(0..<4,id:\.self) { row in
                HStack(spacing:7) { ForEach(0..<4,id:\.self) { col in cell((3-row)*4+col) } }
            }
        }.id(p.bank)
    }
    private var actions: some View {
        HStack {
            Button { studio.assignPad = studio.selected } label: { Image(systemName:"square.stack.3d.up").frame(width:32,height:38) }.accessibilityLabel("Belegen")
            Spacer()
            Button { sound = true } label: { Label("Sound",systemImage:"slider.horizontal.3") }.disabled(current == nil)
            Spacer()
            Button { studio.editor = current } label: { Label("Chop",systemImage:"scissors") }.disabled(current == nil)
            Spacer()
            Button { studio.page = .library } label: { Label("Takes",systemImage:"folder") }
        }.font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.75)
    }
    private var content: some View {
        VStack(spacing:7) {
            sampleHeader
            timing
            HStack {
                BankStrip(studio:studio,samples:true).disabled(!pressed.isEmpty)
                Button { moving.toggle(); clipboard = nil } label: {
                    Image(systemName:moving ? "checkmark.circle.fill" : "arrow.up.and.down.and.arrow.left.and.right")
                        .frame(width:36,height:34)
                }.accessibilityLabel(moving ? "Sortieren beenden" : "Pads sortieren").disabled(session.capturing)
            }
            pads
            Text(moving ? clipboard.map { "\(SamplingSession.label($0)) → Ziel wählen" } ?? "Pad ziehen oder Quelle und Ziel antippen" :
                    session.status.isEmpty ? "Leeres Pad zum Aufnehmen halten" : session.status)
                .font(.caption).foregroundStyle(session.target != nil ? Color.red : .secondary).lineLimit(1)
            actions
        }.padding(.horizontal,14).padding(.bottom,5)
    }
    var body: some View {
        Group {
            if vertical == .compact {
                HStack(spacing:16) {
                    VStack(spacing:9) {
                        sampleHeader
                        timing
                        BankStrip(studio:studio,samples:true).disabled(!pressed.isEmpty)
                        Text(session.status.isEmpty ? "Leeres Pad zum Aufnehmen halten" : session.status)
                            .font(.caption).foregroundStyle(.secondary)
                        actions
                    }.frame(maxWidth:330)
                    pads
                }.padding(.horizontal,12)
            }
            else { content }
        }.sheet(isPresented:$input) { Sources(rec:rec,session:session,studio:studio) }
            .sheet(isPresented:$sound) { SoundEditor(studio:studio,slot:address) }
            .confirmationDialog(drop.count == 2 ? "Auf \(SamplingSession.label(drop[1])) übertragen? Das Ziel wird ersetzt." : "",
                                isPresented:Binding(get:{ drop.count==2 },set:{ if !$0 { drop=[] } }),titleVisibility:.visible) {
                if drop.count == 2 {
                    let pair = drop
                    Button("Kopieren") { studio.transfer(pair[0],to:pair[1],move:false); clipboard=nil }
                    Button("Verschieben") { studio.transfer(pair[0],to:pair[1],move:true); clipboard=nil }
                }
            }
            .onDisappear {
                for slot in pressed {
                    if session.target == slot && !session.freezing { session.finish() }
                    studio.player.rack.up(slot)
                }
                pressed.removeAll()
            }
            .task {
                studio.player.activate()
                while !Task.isCancelled {
                    let history = session.source == .app ? studio.player.rack.history : rec.history
                    if let history {
                        let end = history.span.upperBound
                        if let data = history.read(end-0.09..<end) {
                            let n = max(1,data.count/36)
                            waveform = (0..<36).map { i in data[i*n..<(i+1)*n].reduce(Float.zero) { max($0,abs($1)) } }
                        } else { waveform = [] }
                    } else { waveform = [] }
                    try? await Task.sleep(for:.milliseconds(85))
                }
            }
    }
}

private struct Sources: View {
    @ObservedObject var rec: Recorder
    @ObservedObject var session: SamplingSession
    @ObservedObject var studio: Studio
    @Environment(\.dismiss) var dismiss
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Signal",selection:$session.source) {
                        ForEach(SourceBus.allCases,id:\.self) { Text($0.rawValue).tag($0) }
                    }.pickerStyle(.segmented)
                } footer: { Text("App-Mix nimmt die iPhone-Pads samt Effekten auf. Beide mischt den gewählten Eingang dazu.") }
                if session.source != .app {
                    Section("Audioeingang") {
                        if rec.active {
                            Picker("Gerät",selection:Binding(get:{rec.input},set:{ id in Task { await rec.start(uid:id) } })) {
                                ForEach(rec.inputs,id:\.uid) { Text($0.portName).tag($0.uid) }
                            }
                            Picker("Kanal",selection:Binding(get:{rec.channel},set:{ n in
                                rec.channel = n; Task { await rec.start(uid:rec.input) }
                            })) {
                                Text(rec.channels == 1 ? "Mono" : "Master · 1 + 2").tag(0)
                                ForEach(1...max(1,rec.channels),id:\.self) { n in
                                    Text(rec.channels == 10 && n >= 3 ? "FM-1 · T\(n-2)" : "Kanal \(n)").tag(n)
                                }
                            }
                            Button("Deaktivieren") { rec.stop() }
                        } else {
                            Button("Aktivieren") { Task { await rec.start() } }
                        }
                    }.disabled(rec.starting || rec.recording)
                }
                Section {
                    Button("Dateien importieren") { dismiss(); studio.importing = true }
                    Button("Aufnahme & Sekunden-Rückblick") { dismiss(); studio.page = .record }
                } footer: { Text("Skip Back sichert die letzten vollständigen 4/4-Takte. Freeze nimmt ab der nächsten Eins auf. Die Originalspur am FM-1 bleibt unverändert.") }
            }.navigationTitle("Quelle").navigationBarTitleDisplayMode(.inline).toolbar { Button("Fertig") { dismiss() } }
        }.presentationDetents([.medium,.large])
    }
}
