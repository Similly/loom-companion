// SPDX-License-Identifier: MPL-2.0
import Foundation

/// A stereo performance bus. Keeping the last four seconds makes backwards and repeat gestures immediate.
public final class Effects {
    private let size = 192000
    private var ring = Array(repeating: SIMD2<Float>.zero, count: 192000)
    private var echo = Array(repeating: SIMD2<Float>.zero, count: 192000)
    private var room = Array(repeating: SIMD2<Float>.zero, count: 4096)
    private var head = 0, age = 0, anchor = 0
    private var low = SIMD2<Float>.zero, last = SIMD2<Float>.zero
    private var cursor = 0.0
    private var mode: LiveFX?
    private var x: Float = 0.5, y: Float = 0.7
    private var mix: Float = 0
    public init() {}
    public func set(_ effect: LiveFX?, x: Float, y: Float) {
        if effect != mode { age = 0; anchor = head; cursor = Double(head); mix = 0 }
        mode = effect
        self.x = min(1,max(0,x)); self.y = min(1,max(0,y))
    }
    private func read(_ index: Int) -> SIMD2<Float> { ring[(index % size + size) % size] }
    public func process(_ left: UnsafeMutablePointer<Float>, _ right: UnsafeMutablePointer<Float>, frames: Int, bpm: Double) {
        let beat = 2880000 / max(40,bpm)
        let grain = max(64,Int(beat/Double(1 << Int(x*4))))
        let delay = Int(beat*Double(1+Int(x*3))/2)
        let cutoff: Float = 0.004+0.9*x*x
        let bits = pow(Float(2),3+8*x)
        for i in 0..<frames {
            let input = SIMD2(left[i],right[i])
            ring[head] = input
            var wet = input
            switch mode {
            case .filter:
                low += (input-low)*cutoff; wet = low
            case .brake, .dive:
                let speed = mode == .dive ? 0.22+0.7*Double(x) : max(0,1-Double(age)/(3000+Double(x)*45000))
                let start = Int(cursor)
                wet = read(start) + (read(start+1)-read(start))*Float(cursor-Double(start))
                if mode == .brake { wet *= Float(min(1,speed*5)) }
                cursor += speed
            case .repeatBeat: wet = read(anchor-grain+age%grain)
            case .stutter:
                let period = max(240,grain/4)
                wet = age % period < period*2/3 ? read(anchor-period+age%period) : .zero
            case .vinyl:
                let wobble = 190 + Int((50+120*x)*sin(Float(age)*0.00052))
                let noise = Float((age &* 1103515245 &+ 12345) & 65535)/65535 - 0.5
                low += (read(head-wobble)-low)*0.3
                wet = low + SIMD2(repeating: noise*0.013)
            case .lofi:
                if age % (2+Int(12*(1-x))) == 0 { last = (input*bits).rounded(.toNearestOrAwayFromZero)/bits }
                wet = last
            case .delay:
                let tap = echo[(head+size-delay)%size]
                wet = input*0.72+tap*0.65
                echo[head] = input + SIMD2(tap.y,tap.x)*0.56
            case .reverb:
                let a = room[(head+4096-1583)&4095], b = room[(head+4096-2357)&4095]
                let tail = (a+SIMD2(b.y,b.x))*0.5
                room[head&4095] = input + tail*(0.5+x*0.46)
                wet = input*0.56 + tail*0.65
            case .reverse: wet = read(anchor-1-age%grain)
            case nil: break
            }
            if mode != .delay { echo[head] = .zero }
            if mode != .reverb { room[head&4095] = .zero }
            mix += (y-mix)*0.01
            let out = input+(wet-input)*mix
            left[i] = max(-1,min(1,out.x)); right[i] = max(-1,min(1,out.y))
            head = (head+1)%size
            age &+= 1
        }
    }
}
