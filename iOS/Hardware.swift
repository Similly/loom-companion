// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit
import UniformTypeIdentifiers

struct Hardware: View {
    @EnvironmentObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    @State private var confirm = false
    @State private var restore: URL?
    @State private var discard = false
    @State private var factoryImport = false

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                connection
                if bank.readOK {
                    capacity
                    contents
                    Button { restore = nil; confirm = true } label: {
                        Text(bank.empty ? "Bank löschen" : "Bank senden").action(bank.empty ? .red : .ember)
                    }.disabled(!bank.writable).opacity(bank.writable ? 1 : 0.4)
                }
                backups
            }.padding().disabled(bank.busy)
        }
        .confirmationDialog(restore != nil ? "Sicherung zurückspielen?" : bank.empty ? "Samplebank vollständig löschen?" : "Samplebank ersetzen?",
                            isPresented: $confirm, titleVisibility: .visible) {
            Button(restore != nil ? "Wiederherstellen" : bank.empty ? "Bank löschen" : "Senden", role: .destructive) {
                let url = restore
                Task { await bank.write(restore: url) }
            }
        } message: {
            Text("Die gesamte Samplebank wird ersetzt. Vorhandene Daten werden zuerst gesichert. Der FM-1 verstummt kurz. Kabel eingesteckt lassen und kein Projekt speichern. Verschobene Slots können bestehende Beats verändern.")
        }
        .confirmationDialog("Lokale Bankänderungen verwerfen?", isPresented: $discard, titleVisibility: .visible) {
            Button("Neu lesen", role: .destructive) { Task { await bank.read() } }
        }
        .fileImporter(isPresented: $factoryImport, allowedContentTypes: [.data]) { result in
            do { try bank.importFactory(result.get()) } catch { studio.error = String(describing: error) }
        }
    }

    private var connection: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(bank.firmware ?? "FM-1").font(.title2.bold())
                Spacer()
                if bank.firmware != nil {
                    Button("Trennen") { bank.disconnect() }.disabled(bank.dirty && bank.readOK)
                }
            }
            Text(bank.status).font(.subheadline).foregroundStyle(.secondary)
            if bank.firmware == nil {
                Button { Task { await bank.connect() } } label: { Label("Verbinden", systemImage: "cable.connector").action() }
            } else if bank.isSD {
                Text("LOOM-8 SD nutzt eine Speicherkarte. Die Flash-Bank ist hier deaktiviert.")
            } else {
                Button {
                    if bank.dirty && bank.readOK { discard = true } else { Task { await bank.read() } }
                } label: {
                    Label(bank.readOK ? "Erneut lesen" : "Samplebank lesen", systemImage: "arrow.down.circle").action(.jade)
                }
            }
            DisclosureGroup("USB & Sync") {
                Text("FM-1 per Datenkabel anschließen. Bei Lightning einen mit Strom versorgten Kameraadapter verwenden. Am FM-1 unter MIDI die CLOCK auf send stellen. Auf dem iPhone bei Pads die Clock aktivieren und am FM-1 PLAY drücken. Für direkte Pad-Trigger „MIDI → App“ auswählen und MIDI-Kanal und Startnote abgleichen. Mit LOOM-8 0.44-USB läuft der iPhone-Ton direkt über den Kopfhörerausgang des FM-1 (SETTINGS → USB RETURN).").font(.subheadline).padding(.top, 8)
            }
        }.panel()
    }

    private var capacity: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Caption("Slots  \(bank.slots.count) / 32")
                Spacer()
                if bank.planning { ProgressView() }
                else if bank.planError == nil {
                    Text(String(format: "%.1f / 198 KiB", Double(bank.used)/1024)).mono()
                }
            }
            ProgressView(value: Double(bank.used), total: Double(BankLayout.maxData))
            HStack {
                Text("Neue Samples")
                Spacer()
                Picker("Qualität", selection: $bank.rate) {
                    Text("Auto").tag(0)
                    ForEach(BankLayout.rates, id: \.self) { Text("\($0) Hz").tag($0) }
                }.onChange(of: bank.rate) { _, _ in
                    if bank.slots.contains(where: { $0.sample == nil }) { bank.replan() }
                }
            }
            if bank.chosen > 0 { Text("Gewählt · \(bank.chosen) Hz").mono() }
            if let error = bank.planError { Text(error).font(.footnote).foregroundStyle(.red) }
            if !bank.factory.isEmpty {
                Toggle("Werksklänge · \(bank.factory.count)", isOn: Binding(get: { bank.keepFactory }, set: {
                    bank.keepFactory = $0; bank.replan()
                }))
            }
            Button("Werksklänge aus Backup laden") { factoryImport = true }.font(.subheadline)
        }.panel()
    }

    private var contents: some View {
        VStack(spacing: 12) {
            HStack {
                Caption("Belegung")
                Spacer()
                Menu {
                    ForEach(studio.project.takes) { take in
                        Button(take.name) { bank.add(take) }
                    }
                } label: { Label("Take", systemImage: "plus.circle") }
                    .disabled(studio.project.takes.isEmpty || bank.slots.count >= 32)
            }
            if bank.slots.isEmpty { Text("Keine eigenen Samples").foregroundStyle(.secondary) }
            ForEach(Array(bank.slots.enumerated()), id: \.element.id) { i, slot in
                Divider()
                HStack {
                    Text(String(format: "%02d", i+1)).mono().foregroundStyle(.secondary)
                    Button { audition(slot) } label: { Image(systemName: "play.fill").frame(width: 30, height: 34) }
                    VStack(alignment: .leading) {
                        Text(slot.name).font(.headline)
                        Text(slot.sample.map { $0.isWavetable ? "Wavetable" : "\($0.rate) Hz" } ?? "Neu").mono(10).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Menu {
                        if let sample = slot.sample, !sample.isWavetable {
                            Button("In Takes kopieren") {
                                studio.addAudio(sample.pcm.map { Float($0)/32768 }, rate: sample.rate, name: sample.name, sample: sample)
                            }
                        }
                        Button("Nach oben") { bank.slots.swapAt(i, i-1); bank.replan() }.disabled(i == 0)
                        Button("Nach unten") { bank.slots.swapAt(i, i+1); bank.replan() }.disabled(i+1 == bank.slots.count)
                        Button("Entfernen", role: .destructive) { bank.slots.remove(at: i); bank.replan() }
                    } label: { Image(systemName: "ellipsis.circle").frame(width: 38, height: 42) }
                }
            }
        }.panel()
    }

    private func audition(_ slot: DeviceBank.Slot) {
        do {
            switch slot.item {
            case .ready(let s): try studio.player.preview(s.pcm.map { Float($0)/32768 }[...], rate: s.rate)
            case .source(let s): try studio.player.preview(s.samples.map(Float.init)[...], rate: s.sourceRate)
            }
        } catch { studio.error = error.localizedDescription }
    }

    private var backups: some View {
        VStack(alignment: .leading, spacing: 12) {
            Caption("Sicherungen")
            if bank.canBackUp {
                Button { bank.saveOriginal() } label: { Label("Gelesene Bank sichern", systemImage: "externaldrive.badge.plus") }
            }
            Text("Vor jedem Schreiben wird die bisherige, nicht leere Samplebank gesichert. Die letzten zehn bleiben auf diesem iPhone.").font(.footnote).foregroundStyle(.secondary)
            ForEach(bank.backups, id: \.self) { url in
                HStack {
                    let stamp = Double(url.deletingPathExtension().lastPathComponent) ?? 0
                    Text(Date(timeIntervalSince1970: stamp/1000).formatted(date: .abbreviated, time: .shortened)).font(.caption)
                    Spacer()
                    ShareLink(item: url) { Image(systemName: "square.and.arrow.up").frame(width: 34, height: 44) }
                    Button("Restore") { restore = url; confirm = true }.disabled(!bank.readOK || bank.planning)
                }
            }
        }.frame(maxWidth: .infinity, alignment: .leading).panel()
    }
}
