// SPDX-License-Identifier: MPL-2.0
import Foundation

public enum PerformanceEvent: Sendable, Equatable {
    case start, resume, stop, tick, position(Int)
    case note(channel: Int, number: Int, velocity: Int)

    /// Extract only live events. A SysEx payload word can look exactly like a Note On.
    public static func decode(_ words: [UInt32]) -> [Self] {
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
    public mutating func receive(_ event: PerformanceEvent, seconds: Double) -> Int? {
        switch event {
        case .start:
            self = Self()
            running = true
        case .resume:
            running = true
            reference = nil
        case .position(let beat):
            pulse = (beat % 16) * 6
        case .stop: running = false
        case .note: break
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
            defer { pulse = (pulse + 1) % 96 }
            if pulse % 6 == 0 { return pulse / 6 }
        }
        return nil
    }
}

public struct Pad: Codable, Equatable, Sendable {
    public var take: UUID?
    public var slice: Int?
    public var volume: Float = 0.8
    public var muted = false
    public var steps: UInt16 = 0
    public init() {}
    public func active(_ step: Int) -> Bool { steps & (1 << step) != 0 }
}

public struct Performance: Codable, Sendable {
    public var pads = Array(repeating: Pad(), count: 16)
    public var channel = 1
    public var base = 36
    public var tempo = 120
    public init() {}
    public func route(_ event: PerformanceEvent) -> Int? {
        guard case let .note(ch, number, _) = event, channel == 0 || ch == channel,
              pads.indices.contains(number - base) else { return nil }
        return number - base
    }
}
