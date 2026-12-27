// SPDX-License-Identifier: MPL-2.0
import Foundation

public enum PerformanceEvent: Sendable, Equatable {
    case start, resume, stop, tick, position(Int)
    case selectedChannel(Int)
    case tracks(FMTracks)
    case conductor(Conductor)
    case note(channel: Int, number: Int, velocity: Int)

    /// Extract only live events. A SysEx payload word can look exactly like a Note On.
    public static func decode(_ words: [UInt32], releases: Bool = false) -> [Self] {
        var i = 0, events: [Self] = []
        while i < words.count {
            let word = words[i], type = word >> 28
            i += UMPSysEx.size(type)
            let status = Int(word >> 16 & 255)
            let a = Int(word >> 8 & 127), b = Int(word & 127)
            if type == 1 {
                switch status {
                case 0xFA: events.append(.start)
                case 0xFB: events.append(.resume)
                case 0xFC: events.append(.stop)
                case 0xF8: events.append(.tick)
                case 0xF2: events.append(.position(a + b * 128))
                default: break
                }
            } else if releases && type == 2 && (status >> 4 == 8 || (status >> 4 == 9 && b == 0)) {
                events.append(.note(channel:(status & 15)+1,number:a,velocity:0))
            } else if type == 2, status >> 4 == 9, b > 0 {
                events.append(.note(channel: (status & 15) + 1, number: a, velocity: b))
            }
        }
        return events
    }
}

public struct BeatClock: Sendable {
    public private(set) var running = false
    public private(set) var bpm: Double?
    private var pulse = 0
    private var reference: Double?
    private var ticks = 0
    public init() {}

    /// Returns a sixteenth on its first clock pulse, including step zero after Start.
    public mutating func receive(_ event: PerformanceEvent, seconds: Double, length: Int = 16) -> Int? {
        switch event {
        case .start:
            self = Self()
            running = true
        case .resume:
            running = true
            reference = nil
        case .position(let beat):
            pulse = (beat % 64) * 6
        case .stop: running = false
        case .note, .selectedChannel, .tracks, .conductor: break
        case .tick:
            guard running else { return nil }
            if reference == nil { reference = seconds; ticks = 0 }
            if let t = reference, ticks == 24 {
                let elapsed = seconds - t
                if elapsed > 0.15 && elapsed < 4 { bpm = 60 / elapsed }
                reference = seconds
                ticks = 0
            }
            ticks += 1
            defer { pulse = (pulse + 1) % 384 }
            if pulse % 6 == 0 { return pulse / 6 % max(1, length) }
        }
        return nil
    }
}

public struct Pad: Codable, Equatable, Sendable {
    public var sound: Sound?
    public var locks: [Int:StepSound]?
    public var settings: Sound {
        get { sound ?? Sound() }
        set { sound = newValue }
    }
    public var take: UUID?
    public var slice: Int?
    public var volume: Float = 0.8
    public var muted = false
    public var steps: UInt64 = 0
    public init() {}
    public func active(_ step: Int) -> Bool { steps & (1 << step) != 0 }
}

public enum PadDestination: String, Codable, Sendable, CaseIterable {
    case samples, hardware, layer
    public var local: Bool { self != .hardware }
    public var remote: Bool { self != .samples }
}

public enum NoteAction: Equatable, Sendable {
    case sample(Int), feedback(Int)
}

/// Silencing the loop must not reset its MIDI clock or interrupt finger drumming.
public struct LoopGate: Sendable {
    public enum State: Sendable { case on, muted, queued }
    public private(set) var state: State = .on
    public init() {}
    public mutating func toggle(running: Bool) {
        state = state == .muted ? (running ? .queued : .on) : .muted
    }
    public mutating func allows(_ position: Int) -> Bool {
        if state == .queued && position % 16 == 0 { state = .on }
        return state == .on
    }
}

public struct PadNote: Equatable, Sendable {
    public let channel: Int
    public let number: Int
    public let velocity: Int

    public init(channel: Int, number: Int, velocity: Int) {
        self.channel = min(16, max(1, channel))
        self.number = min(127, max(0, number))
        self.velocity = min(127, max(1, velocity))
    }
    public var on: UInt32 { word(0x90, velocity) }
    public var off: UInt32 { word(0x80, 0) }
    private func word(_ status: Int, _ value: Int) -> UInt32 {
        let header = 0x20000000 | ((status + channel - 1) << 16)
        return UInt32(header | (number << 8) | value)
    }
}

public struct Performance: Codable, Sendable, Equatable {
    public var slots = Array(repeating: Pad(), count: 64)
    public var bank = 0
    public var offset: Int { bank * 16 }
    public var pads: [Pad] {
        get { Array(slots[offset..<(offset+16)]) }
        set { if newValue.count == 16 { slots.replaceSubrange(offset..<(offset+16), with: newValue) } }
    }
    public mutating func transfer(_ from: Int, to: Int, move: Bool) {
        guard slots.indices.contains(from), slots.indices.contains(to), from != to else { return }
        slots[to] = slots[from]
        for k in stored.indices { stored[k][to] = stored[k][from] }
        if move { clearSlot(from) }
    }
    public mutating func clearSlot(_ i: Int) {
        slots[i] = Pad()
        for k in stored.indices { stored[k][i] = 0 }
    }
    public var channel = 8
    public var destination: PadDestination = .samples
    public var inputEnabled = false
    public var inputBase = 36
    public var harmony = Harmony()
    public var follow = true
    public var master: Float = 0.8
    public var length = 16
    public var variant = 0
    private var stored = Array(repeating: Array(repeating: UInt64(0), count: 64), count: 4)

    public mutating func select(_ slot: Int, copy: Bool = false) {
        guard stored.indices.contains(slot), slot != variant else { return }
        stored[variant] = slots.map(\.steps)
        if !copy {
            for i in slots.indices { slots[i].steps = stored[slot][i] }
        }
        if copy {
            for i in slots.indices {
                guard var locks = slots[i].locks else { continue }
                for j in 0..<64 { locks[slot*64+j] = locks[variant*64+j] }
                slots[i].locks = locks
            }
        }
        variant = slot
    }

    public mutating func clearPad(_ index: Int) {
        clearSlot(index + offset)
    }

    public var hasSteps: Bool {
        let mask: UInt64 = length == 64 ? .max : (1 << length) - 1
        return pads.contains { $0.take != nil && $0.steps & mask != 0 }
    }
    private enum Legacy: String, CodingKey { case mode, pads }
    public var target = 16
    public var velocity = 100
    public var base = 36
    public var tempo = 120
    public init() {}
    public init(from decoder: Decoder) throws {
        self.init()
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if let all = try c.decodeIfPresent([Pad].self, forKey: .slots) {
            guard all.count == 64 else { throw DecodingError.dataCorruptedError(forKey: .slots, in: c, debugDescription: "Pad count") }
            slots = all
        } else {
            let previous = try decoder.container(keyedBy: Legacy.self).decode([Pad].self, forKey: .pads)
            if previous.count == 16 { pads = previous }
            else if !previous.isEmpty { throw DecodingError.dataCorruptedError(forKey: .slots, in: c, debugDescription: "Legacy pads") }
        }
        bank = min(3,max(0,try c.decodeIfPresent(Int.self, forKey: .bank) ?? 0))
        tempo = try c.decode(Int.self, forKey: .tempo)
        let old = try decoder.container(keyedBy: Legacy.self).decodeIfPresent(String.self, forKey: .mode)
        destination = try c.decodeIfPresent(PadDestination.self, forKey: .destination) ?? (old == "controller" ? .hardware : .samples)
        inputEnabled = try c.decodeIfPresent(Bool.self, forKey: .inputEnabled) ?? (old == "sampler")
        harmony = try c.decodeIfPresent(Harmony.self, forKey: .harmony) ?? Harmony()
        follow = try c.decodeIfPresent(Bool.self, forKey: .follow) ?? true
        master = min(1, max(0, try c.decodeIfPresent(Float.self, forKey: .master) ?? 0.8))
        if let n = try c.decodeIfPresent(Int.self, forKey: .length), [16,32,64].contains(n) { length = n }
        if let v = try c.decodeIfPresent(Int.self, forKey: .variant), (0...3).contains(v) { variant = v }
        if let data = try c.decodeIfPresent([[UInt64]].self, forKey: .stored),
           data.count == 4 && data.allSatisfy({ [16,64].contains($0.count) }) { stored = data.map { $0 + Array(repeating: 0, count: 64-$0.count) } }
        channel = try c.decodeIfPresent(Int.self, forKey: .channel) ?? 8
        target = try c.decodeIfPresent(Int.self, forKey: .target) ?? 16
        velocity = try c.decodeIfPresent(Int.self, forKey: .velocity) ?? 100
        base = try c.decodeIfPresent(Int.self, forKey: .base) ?? 36
        if !(0...16).contains(channel) { channel = 8 }
        if !(1...8).contains(target) && target != 16 { target = 16 }
        base = min(112, max(0, base))
        inputBase = min(112, max(0, try c.decodeIfPresent(Int.self, forKey: .inputBase) ?? base))
        velocity = min(127, max(1, velocity))
    }

    public func output(_ index: Int) -> PadNote? {
        guard destination.remote, (0..<16).contains(index), (0...112).contains(base),
              target == 16 || (1...8).contains(target), (1...127).contains(velocity) else { return nil }
        return PadNote(channel: target, number: base + index, velocity: velocity)
    }

    public func route(_ event: PerformanceEvent, selectedChannel: Int? = nil) -> NoteAction? {
        guard case let .note(ch, number, velocity) = event, velocity > 0 else { return nil }
        if inputEnabled && (channel == 0 || ch == channel) && (0..<16).contains(number - inputBase) {
            return .sample(number - inputBase)
        }
        let feedback = target == 16 ? selectedChannel ?? 16 : target
        if destination.remote && (ch == feedback || ch == target) && (0..<16).contains(number - base) {
            return .feedback(number - base)
        }
        return nil
    }
}
