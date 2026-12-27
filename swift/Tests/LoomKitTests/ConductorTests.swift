import Testing
@testable import LoomKit

// Same packet as the firmware host scenario condusb.xy during live recording.
private let snapshot: [UInt8] = [240,125,80,68,6,1,0,0,0,0,1,2,0,1,1,1,1,1,1,1,48,52,55,0,247]

@Test func conductorTransport() throws {
    let c = try #require(Conductor(snapshot))
    #expect(c.chord == "C" && c.record == 2 && c.selected)
    #expect(c.followers == [2,3,4,5,6,7,8])
    #expect(!c.permitsBass(2))
    let down = try #require(Conductor.keys([55,48,52]))
    #expect(down == [240,125,80,68,7,48,52,55,0,247])
    let up = try #require(Conductor.keys([]))
    #expect(up == [240,125,80,68,7,0,0,0,0,247])
    for packet in [snapshot, down, up, Conductor.subscribe] {
        let words = try UMPSysEx.words(packet)
        var a = SysExAssembler()
        #expect(a.feed(UMPSysEx.bytes(words)) == [packet])
        #expect(PerformanceEvent.decode(words).isEmpty)
    }
    #expect(Conductor.keys([48,48]) == nil)
    #expect(Conductor.keys([128]) == nil)
    #expect(Conductor.keys([48,50,52,54,55]) == nil)
    for i in 5...23 {
        var bad = snapshot
        bad[i] = 128
        #expect(Conductor(bad) == nil)
    }
}

@Test func leaderOverridesOnlyActiveTarget() throws {
    let direct = try #require(Conductor(snapshot))
    var p = Performance()
    #expect(!direct.direct(p))
    p.destination = .hardware
    #expect(direct.direct(p))
    var msg = snapshot
    msg[8] = 3
    msg[13] = 0
    let leader = try #require(Conductor(msg))
    #expect(leader.routingChanged(from: direct))
    #expect(leader.target(p) == 3 && !leader.direct(p))
    #expect(!leader.followers.contains(3) && leader.permitsBass(2))
    p.target = 4
    #expect(leader.target(p) == 4 && !direct.direct(p))
    msg[20] = 49
    msg[11] = 0
    #expect(Conductor(msg)?.routingChanged(from: leader) == false)
    msg[10] = 2
    #expect(Conductor(msg)?.routingChanged(from: leader) == true)
}

@Test func allDeviceScalesFitConductor() throws {
    for index in 0..<10 {
        var bytes = snapshot
        bytes[7] = UInt8(index)
        let state = try #require(Conductor(bytes))
        var h = Harmony()
        h.scale = state.scale
        h.key = 11
        h.octave = 5
        for degree in h.scale.intervals.indices {
            let v = h.chord(degree, color: .ninth).conductorVoicing
            #expect(v.notes.count == 4 && v.notes.first == v.root)
            #expect(Conductor.keys(v.notes) != nil)
        }
    }
}
