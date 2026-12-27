import Testing
import Foundation
@testable import LoomKit

private let report: [UInt8] = [
    0xf0,0x7d,0x50,0x44,4,3, 1,8,36,11, 2,64,0,0, 3,1,0,0, 4,2,0,0,
    5,0,0,0, 6,3,0,0, 7,4,0,0, 8,5,0,0, 0xf7
]

@Test func liveInstrumentMapping() throws {
    let map = try #require(FMTracks(report))
    #expect(map.track(16)?.suggested == .chords)
    #expect(map.track(2)?.suggested == .keys)
    #expect(map.track(1)?.suggested == .pads)
    #expect(map.track(1)?.pad(10) == 46)
    #expect(map.track(1)?.pad(11) == nil)
    #expect(map.bassChannel(2, for: 16) == 2)
    #expect(map.bassChannel(3, for: 16) == nil)
    #expect(map.bassChannel(1, for: 16) == nil)
    var msg = report
    msg[10] = 13
    #expect(FMTracks(msg)?.bassChannel(2, for: 16) == 13)
    msg[18] = 13
    #expect(FMTracks(msg)?.bassChannel(2, for: 16) == nil)
    msg[18] = 3
    #expect(FMTracks(msg)?.bassChannel(2, for: 16) == nil)
    msg[7] = 63
    #expect(FMTracks(msg) == nil)
    #expect(FMTracks(Array(report.dropLast())) == nil)
}

@Test func chordAndBassOutput() throws {
    let map = try #require(FMTracks(report))
    var h = Harmony()
    h.leading = false
    h.inversion = 1
    let c = h.chord(0)
    #expect(c.output(for: map.track(16)) == [52,55,60])
    #expect(c.output(for: map.track(2)) == [48])
    #expect(c.bass == 36)
    #expect(h.chord(0, color: .seventh).title == "Cmaj7")
    #expect(h.chord(0, color: .ninth).notes.count == 5)
    h.leading = true
    #expect(h.chord(0).notes.first == 48)
    for scale in ScaleKind.allCases {
        h.scale = scale
        for key in 0..<12 {
            h.key = key
            for degree in 0..<7 {
                let v = h.chord(degree, previous: c.notes)
                #expect(v.bass % 12 == v.root % 12 && v.bass < v.notes[0])
                #expect(v.notes == v.notes.sorted())
            }
        }
    }
}

@Test func legacyGermanSessions() throws {
    let decoder = JSONDecoder()
    for (old, scale) in zip(["Moll","Dur","Dorisch","Mixolydisch","Harm. Moll","Lydisch","Phrygisch","Dur-Penta","Moll-Penta","Chromatisch"], ScaleKind.allCases) {
        let data = try JSONEncoder().encode(old)
        #expect(try decoder.decode(ScaleKind.self, from: data) == scale)
        #expect(try decoder.decode(ScaleKind.self, from: JSONEncoder().encode(scale)) == scale)
    }
    #expect(try decoder.decode(ToneFilter.self, from: Data("\"Aus\"".utf8)) == .off)
}
