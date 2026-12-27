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
                        Text(bank.empty ? "Clear bank" : "Send bank").action(bank.empty ? .red : .ember)
                    }.disabled(!bank.writable).opacity(bank.writable ? 1 : 0.4)
                }
                backups
            }.padding().disabled(bank.busy)
        }
        .confirmationDialog(restore != nil ? "Restore backup?" : bank.empty ? "Clear the entire sample bank?" : "Replace sample bank?",
                            isPresented: $confirm, titleVisibility: .visible) {
            Button(restore != nil ? "Restore" : bank.empty ? "Clear bank" : "Send", role: .destructive) {
                let url = restore
                Task { await bank.write(restore: url) }
            }
        } message: {
            Text("This replaces the entire sample bank after backing it up. The FM-1 will fall silent briefly. Keep the cable connected and avoid saving projects. Moving slots may change existing beats.")
        }
        .confirmationDialog("Discard local bank changes?", isPresented: $discard, titleVisibility: .visible) {
            Button("Reload", role: .destructive) { Task { await bank.read() } }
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
                    Button("Disconnect") { bank.disconnect() }.disabled(bank.dirty && bank.readOK)
                }
            }
            Text(bank.status).font(.subheadline).foregroundStyle(.secondary)
            if bank.firmware == nil {
                Button { Task { await bank.connect() } } label: { Label("Connect", systemImage: "cable.connector").action() }
            } else if bank.isSD {
                Text("LOOM-8 SD uses a memory card. The flash bank is disabled.")
            } else {
                Button {
                    if bank.dirty && bank.readOK { discard = true } else { Task { await bank.read() } }
                } label: {
                    Label(bank.readOK ? "Read again" : "Read sample bank", systemImage: "arrow.down.circle").action(.jade)
                }
            }
            DisclosureGroup("USB & Sync") {
                Text("Connect the FM-1 with a USB data cable. For Lightning, use a powered camera adapter. Set CLOCK to send on the FM-1. Choose FM-1 Auto under Timing & MIDI, then press PLAY on the FM-1. To trigger pads, match the input channel and base note. With LOOM-8 0.44-USB3, use SETTINGS → USB RETURN to hear your iPhone through the FM-1 headphone jack.").font(.subheadline).padding(.top, 8)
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
                Text("New samples")
                Spacer()
                Picker("Quality", selection: $bank.rate) {
                    Text("Auto").tag(0)
                    ForEach(BankLayout.rates, id: \.self) { Text("\($0) Hz").tag($0) }
                }.onChange(of: bank.rate) { _, _ in
                    if bank.slots.contains(where: { $0.sample == nil }) { bank.replan() }
                }
            }
            if bank.chosen > 0 { Text("Selected · \(bank.chosen) Hz").mono() }
            if let error = bank.planError { Text(error).font(.footnote).foregroundStyle(.red) }
            if !bank.factory.isEmpty {
                Toggle("Factory sounds · \(bank.factory.count)", isOn: Binding(get: { bank.keepFactory }, set: {
                    bank.keepFactory = $0; bank.replan()
                }))
            }
            Button("Load factory sounds from backup") { factoryImport = true }.font(.subheadline)
        }.panel()
    }

    private var contents: some View {
        VStack(spacing: 12) {
            HStack {
                Caption("Contents")
                Spacer()
                Menu {
                    ForEach(studio.project.takes) { take in
                        Button(take.name) { bank.add(take) }
                    }
                } label: { Label("Take", systemImage: "plus.circle") }
                    .disabled(studio.project.takes.isEmpty || bank.slots.count >= 32)
            }
            if bank.slots.isEmpty { Text("No user samples").foregroundStyle(.secondary) }
            ForEach(Array(bank.slots.enumerated()), id: \.element.id) { i, slot in
                Divider()
                HStack {
                    Text(String(format: "%02d", i+1)).mono().foregroundStyle(.secondary)
                    Button { audition(slot) } label: { Image(systemName: "play.fill").frame(width: 30, height: 34) }
                    VStack(alignment: .leading) {
                        Text(slot.name).font(.headline)
                        Text(slot.sample.map { $0.isWavetable ? "Wavetable" : "\($0.rate) Hz" } ?? "New").mono(10).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Menu {
                        if let sample = slot.sample, !sample.isWavetable {
                            Button("Copy to takes") {
                                studio.addAudio(sample.pcm.map { Float($0)/32768 }, rate: sample.rate, name: sample.name, sample: sample)
                            }
                        }
                        Button("Move up") { bank.slots.swapAt(i, i-1); bank.replan() }.disabled(i == 0)
                        Button("Move down") { bank.slots.swapAt(i, i+1); bank.replan() }.disabled(i+1 == bank.slots.count)
                        Button("Remove", role: .destructive) { bank.slots.remove(at: i); bank.replan() }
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
            Caption("Backups")
            if bank.canBackUp {
                Button { bank.saveOriginal() } label: { Label("Back up loaded bank", systemImage: "externaldrive.badge.plus") }
            }
            Text("Before writing, the app backs up any nonempty bank. The last ten backups stay on this iPhone.").font(.footnote).foregroundStyle(.secondary)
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
