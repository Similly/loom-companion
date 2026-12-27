// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit
import LoomMIDI

@MainActor final class DeviceBank: ObservableObject {
    struct Slot: Identifiable {
        let id = UUID()
        let item: BankItem
        let name: String
        var sample: BankSample? {
            if case .ready(let s) = item { return s }
            return nil
        }
    }

    @Published var firmware: String?
    @Published private(set) var instruments: FMTracks?
    @Published private(set) var conductor: Conductor?
    @Published var kitRepeat = 0
    private var condHeld: [Int] = []
    private var subscriptionRetries = 0
    @Published private(set) var releaseID = 0
    private var pendingStrum: Task<Void, Never>?
    private var localNotes = Set<Int>()
    @Published var operation: String?
    @Published var progress = 0.0
    @Published var readOK = false
    @Published var dirty = false
    @Published var slots = [Slot]()
    @Published var factory = [BankSample]()
    @Published var keepFactory = true
    @Published var rate = 0
    @Published var planError: String?
    @Published var planning = false
    @Published var chosen = 0
    @Published var used = 0
    @Published var backups = StudioFiles.backups
    @Published var status = "Per USB-Datenkabel verbinden."
    private var original: [UInt8]?
    private var planned: [UInt8]?
    private var hub: MIDIHub?
    private var link: LoomLink?
    private var revision = UUID()
    private var planTask: Task<Void, Never>?
    weak var player: Playback?
    var failure: ((String) -> Void)?
    var busy: Bool { operation != nil }
    var empty: Bool { slots.isEmpty && (!keepFactory || factory.isEmpty) }
    var writable: Bool { readOK && dirty && !busy && !planning && planError == nil && (planned != nil || empty) }
    var isSD: Bool { firmware?.uppercased().contains(" SD") == true }
    var canBackUp: Bool { readOK && original != nil && !busy }

    func saveOriginal() {
        guard canBackUp, let original else { return }
        do {
            try StudioFiles.backup(original)
            backups = StudioFiles.backups
            status = "Gelesene Bank gesichert"
        } catch { failure?(error.localizedDescription) }
    }

    // Keep the original pitch and destination until release, even if the UI changes.
    private var held = [Int: PadNote]()

    func track(_ pattern: Performance) -> FMTrack? {
        guard pattern.destination.remote, conductor?.direct(pattern) != true else { return nil }
        return instruments?.track(conductor?.target(pattern) ?? pattern.target)
    }

    func bassChannel(_ id: Int, pattern: Performance) -> Int? {
        guard pattern.destination.remote, conductor?.direct(pattern) != true,
              conductor?.permitsBass(id) != false else { return nil }
        return instruments?.bassChannel(id, for: conductor?.target(pattern) ?? pattern.target)
    }

    private func sendKeys(_ notes: [Int]) {
        guard let packet = Conductor.keys(notes), let pipe = link?.transport as? CoreMIDITransport else { return }
        do { try pipe.send(packet); condHeld = notes }
        catch { condHeld = []; failure?(String(describing: error)) }
    }

    private func receive(_ state: Conductor) {
        if conductor == nil || conductor.map({ state.routingChanged(from: $0) }) == true { releaseAll() }
        conductor = state
    }

    #if DEBUG
    func previewConductor() {
        instruments = FMTracks([240,125,80,68,4,3,1,8,36,11,2,64,0,0,3,1,0,0,4,2,0,0,5,0,0,0,6,3,0,0,7,4,0,0,8,5,0,0,247])
        conductor = Conductor([240,125,80,68,6,1,0,0,0,3,1,0,0,1,0,3,4,0,0,0,60,64,67,0,247])
        firmware = "LOOM-8 0.44-USB3"
    }
    #endif

    private func directKeys(_ notes: [Int]) {
        if !busy && notes != condHeld { sendKeys(notes) }
    }

    private func send(_ index: Int, _ note: PadNote) {
        guard !busy, held[index] == nil, let pipe = link?.transport as? CoreMIDITransport else { return }
        do {
            try pipe.send(note, down: true)
            held[index] = note
        } catch { failure?(String(describing: error)) }
    }

    func press(_ index: Int, pattern: Performance, offset: Int = 0) {
        guard pattern.destination.remote else { return }
        guard conductor?.direct(pattern) != true else { return }
        let target = track(pattern)
        var pitch = pattern.base + index
        if let target, target.kit || target.sliced {
            guard let note = target.pad(index + offset) else { return }
            pitch = note
        }
        send(index, PadNote(channel: target?.channel ?? pattern.target, number: pitch, velocity: pattern.velocity))
    }

    // Retrigger only physically held kit pads, driven by transport steps.
    func repeatKit(at step: Int, pattern: Performance) {
        guard kitRepeat > 0, step.isMultiple(of: kitRepeat), !busy, track(pattern)?.kit == true else { return }
        let pads = held.filter { (0..<11).contains($0.key) }
        for (i,note) in pads {
            release(i)
            send(i, note)
            if pattern.destination.local { player?.trigger(i) }
        }
    }

    // Only touch-generated voices live here. Never forward a sequencer step or incoming MIDI.
    func perform(_ notes: [Int], chord: Voicing?, pattern: Performance, sample: Int, root: Int?) {
        pendingStrum?.cancel()
        let main = track(pattern)
        let direct = conductor?.direct(pattern) == true
        if direct { directKeys(Array(notes.prefix(4))) }
        let remote = direct ? [] : chord?.output(for: main) ?? notes
        let channel = main?.channel ?? pattern.target
        let bassChannel = bassChannel(pattern.harmony.bassTrack, pattern: pattern)
        let bass = chord.flatMap { c in bassChannel.map { PadNote(channel: $0, number: c.bass, velocity: pattern.velocity) } }
        // FOLLOW recomputes harmony on note-on. Rearticulate even a shared
        // triad when removing the seventh, so the conductor sees the new chord.
        let leading = chord != nil && main != nil && main?.id == conductor?.leader
        for i in Array(held.keys) where i >= 128 && (i == 300 ? held[i] != bass : leading || !remote.contains(i-128)) {
            release(i)
        }
        for n in localNotes.subtracting(notes) { player?.keyOff(n); localNotes.remove(n) }
        if pattern.destination.remote, let bass { send(300, bass) }
        let order = remote == notes || !pattern.destination.local ? remote : notes
        if pattern.destination.remote, main?.mono == true, let chord {
            send(128 + chord.root, PadNote(channel: channel, number: chord.root, velocity: pattern.velocity))
        }
        let delay = chord == nil ? 0 : pattern.harmony.strum
        for (i,n) in order.enumerated() {
            if delay > 0 && i > 0 { break }
            sound(n, remote: remote, channel: channel, pattern: pattern, sample: sample, root: root)
        }
        if delay > 0 && order.count > 1 {
            pendingStrum = Task { [weak self] in
                for n in order.dropFirst() {
                    do { try await Task.sleep(for: .milliseconds(delay)) } catch { return }
                    guard !Task.isCancelled else { return }
                    self?.sound(n, remote: remote, channel: channel, pattern: pattern, sample: sample, root: root)
                }
            }
        }
    }

    private func sound(_ n: Int, remote: [Int], channel: Int, pattern: Performance, sample: Int, root: Int?) {
        if pattern.destination.remote && remote.contains(n) {
            send(n+128, PadNote(channel: channel, number: n, velocity: pattern.velocity))
        }
        if pattern.destination.local, let root, localNotes.insert(n).inserted {
            player?.key(n, sample: sample, root: root, velocity: pattern.velocity)
        }
    }

    func release(_ index: Int) {
        guard let note = held[index], let pipe = link?.transport as? CoreMIDITransport else { return }
        do {
            try pipe.send(note, down: false)
            held[index] = nil
        } catch { failure?(String(describing: error)) }
    }

    func releaseAll() {
        if !condHeld.isEmpty { sendKeys([]); condHeld = [] }
        pendingStrum?.cancel()
        for i in Array(held.keys) { release(i) }
        localNotes.removeAll()
        player?.keysOff()
        releaseID &+= 1
    }

    private func receive(_ map: FMTracks) {
        guard instruments != map else { return }
        releaseAll()
        instruments = map
    }

    func connect() async {
        guard !busy, link == nil else { return }
        operation = "Suche LOOM-8"
        progress = 0
        defer { operation = nil }
        do {
            let client = try MIDIHub()
            hub = client
            let result = await Discovery.findLoom(client.pairs())
            guard let found = result.link, let pipe = found.transport as? CoreMIDITransport else {
                status = result.problem ?? "Kein LOOM-8 gefunden."
                return
            }
            link = found
            firmware = result.firmware ?? "LOOM-8"
            player?.resetTarget()
            player?.connected()
            pipe.onPerformance { [weak self, weak player, weak pipe] events, time in
                player?.midi(events, host: time)
                for event in events {
                    switch event {
                    case .tracks, .conductor: break
                    default: continue
                    }
                    Task { @MainActor [weak self, weak pipe] in
                        guard let pipe, self?.link?.transport as? CoreMIDITransport === pipe else { return }
                        if case let .tracks(map) = event { self?.receive(map) }
                        if case let .conductor(state) = event { self?.receive(state) }
                    }
                }
            }
            if firmware?.contains("-USB3") == true {
                subscriptionRetries = 3
                try pipe.send(Conductor.subscribe)
            } else if firmware?.contains("-USB") == true {
                try pipe.send([0xF0, 0x7D, 0x50, 0x44, 1, 0xF7])
                try pipe.send([0xF0, 0x7D, 0x50, 0x44, 3, 0xF7])
            }
            status = "USB-MIDI verbunden"
        } catch { failure?(String(describing: error)) }
    }

    func disconnect() {
        releaseAll()
        held.removeAll()
        player?.resetTarget()
        (link?.transport as? CoreMIDITransport)?.onPerformance(nil)
        link?.close()
        link = nil
        hub = nil
        player?.stop()
        instruments = nil
        conductor = nil
        subscriptionRetries = 0
        firmware = nil
        readOK = false
        status = "USB-MIDI getrennt."
    }

    func poll() {
        player?.checkClock()
        guard !busy, let source = (link?.transport as? CoreMIDITransport)?.source else { return }
        if hub?.pairs().contains(where: { $0.source == source }) != true { disconnect(); return }
        if !condHeld.isEmpty { sendKeys(condHeld) }
        else if subscriptionRetries > 0 && (conductor == nil || instruments == nil) {
            subscriptionRetries -= 1
            try? (link?.transport as? CoreMIDITransport)?.send(Conductor.subscribe)
        }
    }

    func read() async {
        guard !busy, let link, !isSD else { return }
        operation = "Bank lesen"
        readOK = false
        progress = 0
        defer { operation = nil }
        do {
            let data = try await link.readBank(progress: progressCallback())
            try load(data)
            status = "Bank gelesen"
        } catch { failure?(String(describing: error)) }
    }

    private func load(_ image: [UInt8]?) throws {
        let all = try image.map(BankTransfer.checked) ?? []
        revision = UUID()
        planTask?.cancel()
        original = image
        slots = all.filter { !$0.isFactory }.map { Slot(item: .ready($0), name: $0.name) }
        let included = all.filter(\.isFactory)
        keepFactory = !included.isEmpty
        factory = included
        if !included.isEmpty {
            let cache = StudioFiles.folder.appending(path: "factory.bin")
            try Data(Bank.image(included)).write(to: cache, options: .atomic)
        } else if let saved = try? Data(contentsOf: StudioFiles.folder.appending(path: "factory.bin")) {
            factory = (try? BankTransfer.checked(Array(saved)))?.filter(\.isFactory) ?? []
        }
        used = max(0, (image?.count ?? 0) - BankLayout.headerSize)
        readOK = true
        dirty = false
        chosen = 0
        planError = nil
        planned = nil
        planning = false
    }

    func add(_ take: Take) {
        guard readOK, !busy, slots.count < BankLayout.userSlots else { return }
        guard take.duration <= 36 else { failure?("Für den FM-1 bitte auf maximal 36 Sekunden kürzen."); return }
        do {
            let source = try take.source(StudioFiles.read(take))
            slots.append(Slot(item: .source(source), name: source.name))
            replan()
        } catch { failure?(error.localizedDescription) }
    }

    func replan() {
        dirty = true
        let id = UUID()
        revision = id
        planTask?.cancel()
        planned = nil
        planError = nil
        chosen = 0
        used = 0
        planning = !empty
        guard !empty else { return }
        let items = slots.map(\.item) + (keepFactory ? factory.map(BankItem.ready) : [])
        let quality = rate == 0 ? nil : rate
        planTask = Task {
            defer { if revision == id { planning = false } }
            do {
                try await Task.sleep(for: .milliseconds(150))
                let result = try await Task.detached { try BankBuilder.build(items, rate: quality) }.value
                guard revision == id else { return }
                planned = result.image
                used = result.image.count - BankLayout.headerSize
                if slots.contains(where: { $0.sample == nil }) { chosen = result.rate }
            } catch {
                if revision == id { planError = String(describing: error) }
            }
        }
    }

    func importFactory(_ url: URL) throws {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let data = try Data(contentsOf: url, options: .mappedIfSafe)
        guard data.count <= 16 * 1024 * 1024 else { throw StudioError("Die Datei ist zu groß für ein LOOM-8-Backup.") }
        let bytes = Array(data)
        let image = url.pathExtension.lowercased() == "loom8" ? try Loom8Backup.sampleBank(bytes) : bytes
        guard let image else { throw StudioError("Keine Samplebank enthalten.") }
        let entries = try BankTransfer.checked(image).filter(\.isFactory)
        guard !entries.isEmpty else { throw StudioError("Keine Werksklänge enthalten.") }
        factory = entries
        keepFactory = true
        replan()
    }

    private func progressCallback() -> @Sendable (Double) -> Void {
        { [weak self] value in
            DispatchQueue.main.async {
                guard let self, self.busy, value - self.progress > 0.005 || value == 1 else { return }
                self.progress = value
            }
        }
    }

    func write(restore: URL? = nil) async {
        guard let link, !isSD, readOK, !busy, restore != nil || writable else { return }
        let task = UIApplication.shared.beginBackgroundTask(withName: "Samplebank")
        defer {
            operation = nil
            backups = StudioFiles.backups
            if task != .invalid { UIApplication.shared.endBackgroundTask(task) }
        }
        operation = "Prüfen · Sichern · Schreiben · Vergleichen"
        progress = 0
        player?.stop()
        do {
            var next = planned
            if let restore {
                let bytes = Array(try Data(contentsOf: restore))
                let entries = try BankTransfer.checked(bytes)
                next = Bank.parseHeader(bytes)?.size == BankLayout.size ? bytes : try Bank.image(entries)
            }
            let answer = try await BankTransfer.replace(on: link, expected: original, with: next,
                                                       backup: { try StudioFiles.backup($0) },
                                                       progress: progressCallback())
            try load(answer)
            status = "Übertragen und geprüft"
        } catch {
            readOK = false
            status = "Übertragung nicht bestätigt. Bank erneut lesen."
            failure?("\(status)\n\(error)")
        }
    }
}
