import Foundation
import Testing
@testable import LoomKit

@Test func legacyBankMigration() throws {
    let audio = UUID()
    var pads = [Pad](repeating:Pad(),count:16)
    pads[3].take = audio
    pads[3].steps = 9
    let old = try JSONSerialization.jsonObject(with:JSONEncoder().encode(pads))
    var stored = Array(repeating:Array(repeating:0,count:16),count:4)
    stored[2][3] = 15
    let raw = try JSONSerialization.data(withJSONObject:["tempo":120,"pads":old,"stored":stored])
    var p = try JSONDecoder().decode(Performance.self,from:raw)
    #expect(p.slots.count == 64)
    #expect(p.pads[3].take == audio && p.pads[3].steps == 9)
    p.pads[3].settings.pan = -0.5
    p.transfer(3,to:51,move:false)
    p.bank = 3
    #expect(p.pads[3].settings.pan == -0.5)
    p.select(2)
    #expect(p.pads[3].steps == 15)
    p.transfer(51,to:22,move:true)
    p.select(0)
    #expect(p.slots[22].steps == 9 && p.slots[51].steps == 0)
    #expect(p.slots[3].take == audio && p.slots[22].take == audio)
    #expect(try JSONDecoder().decode(Performance.self,from:JSONEncoder().encode(p)) == p)
}

@Test func hostClockExtraction() {
    let h = History(rate:100,seconds:2)
    let input = (0..<300).map(Float.init)
    input.withUnsafeBufferPointer { ptr in
        h.write(ptr.baseAddress!,nil,count:100,time:2)
        h.write(ptr.baseAddress!+100,nil,count:200,time:3)
    }
    #expect(h.read(2..<3) == nil)
    #expect(h.read(3.2..<4.4) == Array(input[120..<240]))
    #expect(h.read(4.5..<5.1) == nil)
    input.withUnsafeBufferPointer { h.write($0.baseAddress!,nil,count:50,time:7) }
    #expect(h.read(4..<5) == nil)
    #expect(h.read(7..<7.5) == Array(input.prefix(50)))
    let mix = History.mix([0,1,1,1],[0,1])
    #expect(mix.count == 4 && mix.last == 1)
}

@Test func tempoAndGrid() {
    var clicks = Array(repeating:Float.zero,count:48000*4)
    for i in stride(from:0,to:clicks.count,by:24000) { clicks[i] = 1 }
    #expect(SliceGrid.estimate(clicks[...],rate:48000) == 120)
    #expect(SliceGrid.markers(500..<96500,rate:48000,bpm:120,beats:1) == [24500,48500,72500])
    #expect(SliceGrid.estimate([Float](repeating:0,count:96000)[...],rate:48000) == nil)
}

@Test func renderVoice() throws {
    let signal = (0..<4800).map { Float($0)/4800 }
    let bytes = signal.withUnsafeBytes { NSData(bytes:$0.baseAddress!, length:$0.count) }
    let clip = try #require(Clip(bytes,range:signal.indices,rate:48000))
    var pad = Pad()
    pad.volume = 1
    pad.settings.reverse = true
    pad.settings.pan = 1
    var left = [Float](repeating:0,count:5000), right = left
    let v = Voice(clip,slot:0,velocity:127)
    v.render(pad,bpm:120,shift:0,left:&left,right:&right,frames:5000)
    #expect(left.allSatisfy { $0 == 0 })
    #expect(right[0] == signal.last && right[4799] == 0 && v.ended)
    let loop = Voice(clip,slot:0,velocity:127)
    pad.settings.mode = .loop
    pad.settings.sync = true
    pad.settings.pitch = 12
    loop.render(pad,bpm:60,shift:0,left:&left,right:&right,frames:4800)
    #expect(loop.position == 2400)
    loop.release()
    loop.render(pad,bpm:60,shift:0,left:&left,right:&right,frames:1000)
    #expect(loop.ended)
}

@Test func everyLiveEffectIsBounded() {
    let fx = Effects()
    for effect in LiveFX.allCases {
        let dry = (0..<65536).map { Float(($0*37)%199)/257-0.4 }
        var l = dry, r = l
        fx.set(effect,x:0.75,y:0.85)
        fx.process(&l,&r,frames:l.count,bpm:120)
        #expect(l.allSatisfy { $0.isFinite && abs($0) <= 1 })
        #expect(r != dry, "Effect: \(effect.rawValue)")
    }
}

@Test func midiGateRelease() {
    #expect(PerformanceEvent.decode([0x20812440,0x20912400],releases:true) ==
        [.note(channel:2,number:36,velocity:0),.note(channel:2,number:36,velocity:0)])
}

@Test func locksFollowPatternCopies() {
    var p = Performance()
    var lock = StepSound()
    lock.pitch = -12
    p.pads[4].locks = [3:lock]
    p.select(2,copy:true)
    #expect(p.pads[4].locks?[131]?.pitch == -12)
    p.pads[4].locks?[131]?.pitch = 7
    p.select(0)
    #expect(p.pads[4].locks?[3]?.pitch == -12)
    p.clearPad(4)
    #expect(p.pads[4].locks == nil)
}
