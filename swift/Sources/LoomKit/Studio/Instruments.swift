// SPDX-License-Identifier: MPL-2.0
import Foundation

public enum LayoutKind: String, CaseIterable, Sendable {
    case pads = "Pads", keys = "Keys", chords = "Chords"
}

public struct FMTrack: Sendable, Equatable {
    public let id, channel, engine, root, count: Int
    public let mono: Bool
    public var name: String {
        ["Knit","Rayon","Jacquard","Bellows","Cane","Voile","Sample","Slice","Kit","MIDI","Acid","Tulle","Lace","Tartan","Multi"][engine]
    }
    public var kit: Bool { engine == 8 }
    public var sliced: Bool { engine == 7 }
    public var pitched: Bool { !kit && !sliced && engine != 9 && (engine != 6 || count > 0) }
    public var suggested: LayoutKind { kit || sliced ? .pads : mono || engine == 9 ? .keys : .chords }
    public func pad(_ i: Int) -> Int? {
        guard (0..<count).contains(i) else { return nil }
        if kit { return root + i }
        guard sliced else { return nil }
        var start = root
        while start + count > 128 { start -= count }
        return start + i
    }
}

public struct FMTracks: Sendable, Equatable {
    public let active: Int
    public let tracks: [FMTrack]
    public init?(_ bytes: [UInt8]) {
        guard bytes.count == 39, bytes.starts(with: [0xf0,0x7d,0x50,0x44,4]),
              bytes.last == 0xf7, (1...8).contains(bytes[5]), bytes[5..<38].allSatisfy({ $0 < 128 }) else { return nil }
        active = Int(bytes[5])
        var decoded = [FMTrack]()
        for i in 0..<8 {
            let k = 6 + 4*i, engine = Int(bytes[k+1] & 63)
            let channel = Int(bytes[k]), root = Int(bytes[k+2]), count = Int(bytes[k+3])
            guard (1...16).contains(channel), engine <= 14,
                  engine != 8 || (count == 11 && root <= 117) else { return nil }
            decoded.append(FMTrack(id: i+1, channel: channel, engine: engine, root: root, count: count,
                                   mono: bytes[k+1] & 64 != 0))
        }
        tracks = decoded
    }
    public func track(_ target: Int) -> FMTrack? {
        let id = target == 16 ? active : target
        return tracks.first { $0.id == id }
    }
    public func bassChannel(_ id: Int, for target: Int) -> Int? {
        guard id != 16, let bass = track(id), let main = track(target),
              main.pitched, bass.pitched, bass.channel != main.channel,
              tracks.filter({ $0.channel == main.channel }).count == 1,
              tracks.filter({ $0.channel == bass.channel }).count == 1 else { return nil }
        return bass.channel
    }
}

public enum ScaleKind: String, CaseIterable, Codable, Sendable {
    case minor = "Minor", major = "Major", dorian = "Dorian", mixolydian = "Mixolydian", harmonic = "Harmonic minor"
    case lydian = "Lydian", phrygian = "Phrygian", penta = "Major pent.", minorPenta = "Minor pent.", chromatic = "Chromatic"
    // Keep sessions written by the original German UI readable.
    public init(from decoder: Decoder) throws {
        let field = try decoder.singleValueContainer()
        let value = try field.decode(String.self)
        let legacy: [String: ScaleKind] = [
            "Moll": .minor, "Dur": .major, "Dorisch": .dorian, "Mixolydisch": .mixolydian,
            "Harm. Moll": .harmonic, "Lydisch": .lydian, "Phrygisch": .phrygian,
            "Dur-Penta": .penta, "Moll-Penta": .minorPenta, "Chromatisch": .chromatic
        ]
        guard let kind = Self(rawValue: value) ?? legacy[value] else {
            throw DecodingError.dataCorruptedError(in: field, debugDescription: "Unknown scale")
        }
        self = kind
    }
    public var intervals: [Int] {
        switch self {
        case .minor: [0,2,3,5,7,8,10]
        case .major: [0,2,4,5,7,9,11]
        case .dorian: [0,2,3,5,7,9,10]
        case .mixolydian: [0,2,4,5,7,9,10]
        case .lydian: [0,2,4,6,7,9,11]
        case .phrygian: [0,1,3,5,7,8,10]
        case .penta: [0,2,4,7,9]
        case .minorPenta: [0,3,5,7,10]
        case .chromatic: Array(0..<12)
        case .harmonic: [0,2,3,5,7,8,11]
        }
    }
}
public enum ColorTone: String, CaseIterable, Sendable {
    case plain = "Basic", seventh = "7", ninth = "9", major = "Major", minor = "Minor"
    case sus2 = "sus2", sus4 = "sus4", dim = "dim", aug = "aug"
}

public struct Voicing: Sendable, Equatable {
    public let title: String
    public let notes: [Int]
    public let root: Int
    public let bass: Int
    public var conductorVoicing: Self {
        var pitches = notes
        if pitches.count == 5 { pitches.remove(at: 2) }
        return Self(title: title, notes: pitches, root: root, bass: bass)
    }
    public func output(for track: FMTrack?) -> [Int] { track?.mono == true ? [root] : notes }
}

public struct Harmony: Codable, Equatable, Sendable {
    public var key = 0
    public var scale: ScaleKind = .major
    public var octave = 3
    public var inversion = 0
    public var spread = false
    public var leading = true
    public var strum = 0
    public var locked = false
    public var bassTrack = 0
    public var bassOctave = 2
    public init() {}
    public static let names = ["C","C♯","D","E♭","E","F","F♯","G","A♭","A","B♭","B"]
    public func tone(_ i: Int) -> Int {
        let steps = scale.intervals
        return 12 * (octave + 1 + i/steps.count) + key + steps[i%steps.count]
    }
    public func chord(_ degree: Int, color: ColorTone = .plain, previous: [Int] = []) -> Voicing {
        let root = tone(degree)
        // Pentatonic degrees use their parent scale for chord extensions.
        var parent = self
        if scale == .penta { parent.scale = .major }
        if scale == .minorPenta { parent.scale = .minor }
        let index = parent.scale.intervals.firstIndex(of: (root - tone(0)) % 12) ?? 0
        func extensionTone(_ offset: Int) -> Int {
            if scale == .chromatic { return root + [2:4,4:7,6:10,8:14][offset, default: 0] }
            return root + parent.tone(index+offset) - parent.tone(index)
        }
        var notes = [root, extensionTone(2), extensionTone(4)]
        let minor = notes[1] - root == 3, dim = notes[2] - root == 6, aug = notes[2] - root == 8
        var suffix = dim ? "dim" : aug ? "aug" : minor ? "m" : ""
        switch color {
        case .plain: break
        case .seventh, .ninth:
            let seventh = extensionTone(6)
            notes.append(seventh)
            let n = color == .ninth ? "9" : "7"
            if dim && seventh - root == 10 { suffix = "m" + n + "♭5" }
            else { suffix += (seventh - root == 11 ? "maj" : "") + n }
            if color == .ninth {
                notes.append(extensionTone(8))
                if extensionTone(8) - root == 13 { suffix = suffix.replacingOccurrences(of: "9", with: "7♭9") }
            }
        case .major: notes = [root,root+4,root+7]; suffix = ""
        case .minor: notes = [root,root+3,root+7]; suffix = "m"
        case .sus2: notes = [root,root+2,root+7]; suffix = "sus2"
        case .sus4: notes = [root,root+5,root+7]; suffix = "sus4"
        case .dim: notes = [root,root+3,root+6]; suffix = "dim"
        case .aug: notes = [root,root+4,root+8]; suffix = "aug"
        }
        func rotated(_ n: Int, by shift: Int) -> [Int] {
            var a = notes
            for _ in 0..<n { a.append(a.removeFirst()+12); a.sort() }
            if spread { a[1] += 12; a.sort() }
            return a.map { $0 + shift }
        }
        var best = rotated(leading ? 0 : inversion, by: 0)
        if leading && !previous.isEmpty {
            var cost = Int.max
            for n in 0..<notes.count {
                for shift in [-24,-12,0,12] {
                    let v = rotated(n, by: shift)
                    guard v[0] >= tone(0)-12, v.last! <= min(127,tone(0)+36) else { continue }
                    let score = zip(previous, v).reduce(0) { $0 + abs($1.0 - $1.1) }
                    if score < cost { cost = score; best = v }
                }
            }
        }
        var bass = 12 * (bassOctave+1) + root%12
        while bass >= min(root,best[0]) && bass >= 12 { bass -= 12 }
        return Voicing(title: Self.names[root%12] + suffix, notes: best, root: root, bass: bass)
    }
}
