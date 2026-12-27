// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit

struct Capture: View {
    @EnvironmentObject var studio: Studio
    @ObservedObject var rec: Recorder
    @State private var seconds = 10

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                HStack { Text("Aufnahme").font(.title.bold()); Spacer()
                    Button { studio.importing = true } label: { Label("Import", systemImage: "square.and.arrow.down") }
                }
                VStack(spacing: 18) {
                    HStack {
                        Caption(rec.recording ? "Aufnahme" : rec.active ? "Eingang aktiv" : "Bereit")
                        Spacer()
                        if rec.active { Text("\(rec.rate) Hz").mono() }
                    }
                    Text(String(format: "%02d:%05.2f", Int(rec.elapsed)/60, rec.elapsed.truncatingRemainder(dividingBy: 60)))
                        .font(.system(size: 44, weight: .medium, design: .monospaced))
                    HStack(spacing: 3) {
                        ForEach(0..<36, id: \.self) { i in
                            let color = i > 32 ? Color.red : i > 27 ? .ember : .jade
                            RoundedRectangle(cornerRadius: 2).fill(color.opacity(Float(i-36) < 20 * log10(max(0.00001, rec.peak)) ? 1 : 0.13))
                        }
                    }.frame(height: 32)
                    Button {
                        if rec.recording { rec.finish() }
                        else if rec.active { rec.begin() }
                        else { Task { await rec.start(record: true) } }
                    } label: {
                        Circle().stroke(Color.red, lineWidth: 3).frame(width: 80, height: 80)
                            .overlay { RoundedRectangle(cornerRadius: rec.recording ? 6 : 35).fill(.red)
                                    .frame(width: rec.recording ? 32 : 66, height: rec.recording ? 32 : 66) }
                    }.disabled(rec.starting).accessibilityLabel(rec.recording ? "Speichern" : "Aufnehmen")
                    Text(rec.recording ? "Stoppen & schneiden" : "Aufnehmen · max. 2 Minuten").font(.subheadline)
                }.panel()
                VStack(alignment: .leading, spacing: 14) {
                    HStack { Caption("Audioeingang"); Spacer()
                        Button(rec.active ? "Deaktivieren" : "Aktivieren") {
                            if rec.active { rec.stop() } else { Task { await rec.start() } }
                        }.disabled(rec.recording || rec.starting)
                    }
                    if rec.active {
                        Picker("Quelle", selection: Binding(get: { rec.input }, set: { uid in Task { await rec.start(uid: uid) } })) {
                            ForEach(rec.inputs, id: \.uid) { Text($0.portName).tag($0.uid) }
                        }.disabled(rec.recording)
                        Picker("Kanal", selection: Binding(get: { rec.channel }, set: { c in
                            rec.channel = c
                            Task { await rec.start(uid: rec.input) }
                        })) {
                            Text(rec.channels == 1 ? "Mono" : "Mix 1 + 2").tag(0)
                            ForEach(1..<max(2, rec.channels+1), id: \.self) { ch in
                                Text(rec.channels == 10 && ch >= 3 ? "\(ch) · Spur \(ch-2)" : "Kanal \(ch)").tag(ch)
                            }
                        }.disabled(rec.recording)
                    } else {
                        Text("Aktiviere den Eingang für die Kanalwahl und den 30-Sekunden-Rückblick. Ein Wechsel leert den Puffer.").font(.subheadline).foregroundStyle(.secondary)
                    }
                }.panel()
                VStack(spacing: 14) {
                    HStack { Caption("Rückblick"); Spacer(); Text(String(format: "%.1f / 30 s", rec.available)).mono() }
                    ProgressView(value: min(rec.available/30, 1)).tint(.jade)
                    Picker("Dauer", selection: $seconds) {
                        ForEach([2,5,10,15,30], id: \.self) { Text("\($0) s").tag($0) }
                    }.pickerStyle(.segmented)
                    Button { rec.grab(seconds: seconds) } label: {
                        Label("Als Take sichern", systemImage: "gobackward").action(.jade)
                    }.disabled(rec.recording || rec.available < 0.1).opacity(rec.available < 0.1 ? 0.5 : 1)
                }.panel()
            }.padding()
        }
    }
}

struct Library: View {
    @EnvironmentObject var studio: Studio
    @State private var deletion: Take?
    var body: some View {
        VStack {
            HStack {
                Text("Takes").font(.title.bold())
                Text("\(studio.project.takes.count)").mono().foregroundStyle(.secondary)
                Spacer()
                SampleBrowserButton(studio: studio)
                Button { studio.importing = true } label: { Label("Import", systemImage: "square.and.arrow.down") }
            }.padding()
            if studio.project.takes.isEmpty {
                ContentUnavailableView {
                    Label("Noch keine Takes", systemImage: "waveform")
                } description: {
                    Text("Nimm einen Sound auf oder importiere Audiodateien.")
                } actions: {
                    Button("Aufnehmen") { studio.page = .record }
                    Button("Drum-Pads laden") { studio.starter(); studio.page = .sampler }
                }
            } else {
                List {
                    ForEach(studio.project.takes) { take in
                        HStack(spacing: 12) {
                            Button { studio.preview(take) } label: {
                                Image(systemName: "play.fill").frame(width: 42, height: 42)
                                    .background(Color.ember.opacity(0.14), in: Circle())
                            }.accessibilityLabel("Anhören")
                            Button { studio.editor = take } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(take.name).font(.headline).lineLimit(1)
                                    Text(String(format: "%.2f s  ·  %@  ·  %d Hz", take.duration, take.starts.count > 1 ? "\(take.starts.count) SL" : SampleNames.noteName(take.root), take.rate))
                                        .mono(11).foregroundStyle(.secondary)
                                }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                            }.foregroundStyle(.primary)
                            Menu {
                                Button("Auf Pad \(studio.selected+1)") { studio.assign(take, to: studio.selected); studio.page = .sampler }
                                Button("WAV teilen") { studio.export(take) }
                                Button("Löschen", role: .destructive) { deletion = take }
                            } label: { Image(systemName: "ellipsis").frame(width: 34, height: 44) }
                        }.buttonStyle(.borderless).listRowBackground(Color.panel)
                    }
                }.scrollContentBackground(.hidden).contentMargins(.top, 0)
                Button { studio.player.silencePreview() } label: { Label("Vorschau stoppen", systemImage: "stop.fill") }.padding(.bottom)
            }
        }.confirmationDialog("Take und zugehörige Pad-Belegungen löschen?", isPresented: Binding(get: { deletion != nil }, set: { if !$0 { deletion = nil } }), titleVisibility: .visible, presenting: deletion) { take in
            Button("Löschen", role: .destructive) { studio.remove(take) }
        }
    }
}
