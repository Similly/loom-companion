// SPDX-License-Identifier: MPL-2.0
import Foundation

public enum FollowMode: Int, Sendable {
    case off, diatonic, transpose, harmony, degree
    public var name: String { ["Off","Diatonic","Transpose","Harmony","Degree"][rawValue] }
}

public struct Conductor: Equatable, Sendable {
    public let selected: Bool
    public let key, leader, hear, scene, record: Int
    public let scale: ScaleKind
    public let modes: [FollowMode]
    public let notes: [Int]
    public static let subscribe: [UInt8] = [0xf0,0x7d,0x50,0x44,5,0xf7]
    public init?(_ bytes: [UInt8]) {
        let scales: [ScaleKind] = [.major,.minor,.dorian,.mixolydian,.lydian,.phrygian,.harmonic,.penta,.minorPenta,.chromatic]
        guard bytes.count == 25, bytes.starts(with: [0xf0,0x7d,0x50,0x44,6]), bytes.last == 0xf7,
              bytes[5] < 2, bytes[6] < 12, bytes[7] < scales.count,
              bytes[8] <= 8, bytes[9] <= 8, (1...127).contains(bytes[10]), bytes[11] <= 2,
              bytes[12..<20].allSatisfy({ $0 <= 4 }), bytes[20..<24].allSatisfy({ $0 < 128 }) else { return nil }
        selected = bytes[5] == 1
        key = Int(bytes[6])
        scale = scales[Int(bytes[7])]
        leader = Int(bytes[8])
        hear = Int(bytes[9])
        scene = Int(bytes[10])
        record = Int(bytes[11])
        modes = bytes[12..<20].compactMap { FollowMode(rawValue: Int($0)) }
        notes = bytes[20..<24].filter { $0 != 0 }.map(Int.init)
    }
    public var followers: [Int] { (1...8).filter { $0 != leader && modes[$0-1] != .off } }
    public var tonality: String { Harmony.names[key] + " " + scale.rawValue }
    public var chord: String {
        guard let low = notes.first else { return "–" }
        let names = ["0,4,7":"","0,3,7":"m","0,3,6":"dim","0,4,8":"aug","0,2,7":"sus2","0,5,7":"sus4",
                     "0,4,7,10":"7","0,4,7,11":"maj7","0,3,7,10":"m7","0,3,7,11":"mMaj7","0,3,6,9":"dim7",
                     "0,3,6,10":"m7♭5","0,2,4,10":"9","0,2,4,11":"maj9","0,2,3,10":"m9"]
        for root in notes {
            let code = Set(notes.map { ($0 - root + 120) % 12 }).sorted().map(String.init).joined(separator: ",")
            if let suffix = names[code] {
                return Harmony.names[root%12] + suffix + (root == low ? "" : "/" + Harmony.names[low%12])
            }
        }
        return notes.map { Harmony.names[$0%12] }.joined(separator: " ")
    }
    public func followsSelection(_ p: Performance) -> Bool { selected && p.destination.remote && p.target == 16 }
    public func direct(_ p: Performance) -> Bool { followsSelection(p) && leader == 0 }
    public func target(_ p: Performance) -> Int { followsSelection(p) && leader > 0 ? leader : p.target }
    public func permitsBass(_ id: Int) -> Bool {
        (1...8).contains(id) && id != leader && modes[id-1] == .off
    }
    public func routingChanged(from old: Self) -> Bool {
        key != old.key || scale != old.scale || selected != old.selected || leader != old.leader ||
        hear != old.hear || scene != old.scene || modes != old.modes
    }
    public static func keys(_ notes: [Int]) -> [UInt8]? {
        guard notes.count <= 4, notes.allSatisfy({ (1...127).contains($0) }), Set(notes).count == notes.count else { return nil }
        var packet: [UInt8] = [0xf0,0x7d,0x50,0x44,7,0,0,0,0,0xf7]
        for (i,n) in notes.sorted().enumerated() { packet[i+5] = UInt8(n) }
        return packet
    }
}
