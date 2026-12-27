// SPDX-License-Identifier: MPL-2.0
import Foundation

public enum PlayMode: String, Codable, CaseIterable, Sendable {
    case shot = "One Shot", gate = "Gate", loop = "Loop"
}
public enum ToneFilter: String, Codable, CaseIterable, Sendable {
    case off = "Off", low = "Lowpass", high = "Highpass"
    public init(from decoder: Decoder) throws {
        let field = try decoder.singleValueContainer()
        let value = try field.decode(String.self)
        guard let filter = Self(rawValue: value == "Aus" ? "Off" : value) else {
            throw DecodingError.dataCorruptedError(in: field, debugDescription: "Unknown filter")
        }
        self = filter
    }
}
public struct StepSound: Equatable, Sendable, Codable {
    public var pitch = 0
    public var velocity = 127
    public var cutoff: Float?
    public init() {}
}
public struct Sound: Codable, Equatable, Sendable {
    public var mode = PlayMode.shot
    public var reverse = false
    public var pitch = 0, fine = 0, choke = 0
    public var pan: Float = 0, attack: Float = 0, decay: Float = 0, release: Float = 0.012
    public var filter = ToneFilter.off
    public var cutoff: Float = 0.8, resonance: Float = 0, drive: Float = 0, crush: Float = 0, saturation: Float = 0
    public var sync = false, follow = false
    public var bpm = 120.0
    public var frozenBars = 0
    public init() {}
}

public enum SliceGrid {
    public static func markers(_ range: Range<Int>, rate: Int, bpm: Double, beats: Double) -> [Int] {
        guard rate > 0, bpm > 0, beats > 0 else { return [] }
        let size = Double(rate)*60*beats/bpm
        return (1...31).map { range.lowerBound + Int((Double($0)*size).rounded()) }.filter { $0 < range.upperBound }
    }
    public static func estimate(_ samples: ArraySlice<Float>, rate: Int) -> Double? {
        guard rate > 0, samples.count > rate else { return nil }
        let hop = max(1,rate/200)
        var env = [Double](), last = 0.0
        for i in stride(from: samples.startIndex, to: samples.endIndex, by: hop) {
            var power = 0.0
            for j in i..<min(i+hop,samples.endIndex) { power += Double(samples[j]*samples[j]) }
            let level = sqrt(power)
            env.append(max(0,level-last))
            last = level
        }
        let energy = env.reduce(0) { $0 + $1*$1 }
        guard energy > 0.0001 else { return nil }
        var best = 0, peak = 0.0
        for lag in 60...min(200,env.count-1) {
            var score = 0.0
            for i in lag..<env.count { score += env[i]*env[i-lag] }
            if score > peak { peak = score; best = lag }
        }
        guard best > 0, peak > energy*0.08 else { return nil }
        return (600*Double(rate)/Double(hop*best)).rounded()/10
    }
}

public enum LiveFX: String, CaseIterable, Sendable {
    case filter = "Filter", brake = "Tape Stop", repeatBeat = "Beat Repeat", stutter = "Stutter"
    case vinyl = "Vinyl", lofi = "Lo-Fi", delay = "Delay", reverb = "Reverb", dive = "Pitch Dive", reverse = "Reverse"
}

// Samples remain in their native rate. Mapped files allow long takes to be shared across slices.
public final class Clip: @unchecked Sendable {
    let owner: NSData
    let samples: UnsafePointer<Float>
    public let count: Int
    public let rate: Int, root: Int
    public init?(_ data: NSData, range: Range<Int>, rate: Int, root: Int = 60) {
        guard rate > 0, range.lowerBound >= 0, !range.isEmpty, range.upperBound <= data.length/4 else { return nil }
        self.root = root
        owner = data
        samples = data.bytes.assumingMemoryBound(to: Float.self).advanced(by: range.lowerBound)
        count = range.count
        self.rate = rate
    }
    @inline(__always) func read(_ pos: Double, reverse: Bool) -> Float {
        guard pos >= 0 else { return 0 }
        let n = Int(pos)
        guard n >= 0 && n < count else { return 0 }
        let i = reverse ? count-1-n : n
        let j = n+1 == count ? i : reverse ? i-1 : i+1
        return samples[i] + (samples[j]-samples[i])*Float(pos-Double(n))
    }
}

// One render path for pads, MIDI keys, sequenced hits and captured loops. Output is fixed at 48 kHz.
public final class Voice {
    public let clip: Clip
    public let slot: Int
    public let sequenced: Bool
    public let key: Int?
    public var ended = false
    public var position = 0.0
    private var age = 0, releaseAge = -1
    private var z1: Float = 0, z2: Float = 0
    private let velocity: Float, semitones: Int, lock: StepSound?
    private var gateFrames: Int
    public init(_ clip: Clip, slot: Int, velocity: Int, key: Int? = nil, semitones: Int = 0,
                sequenced: Bool = false, lock: StepSound? = nil, gateFrames: Int = 0) {
        self.clip = clip; self.slot = slot; self.key = key; self.sequenced = sequenced
        self.semitones = semitones; self.velocity = Float(velocity)*Float(lock?.velocity ?? 127)/(127*127)
        self.lock = lock; self.gateFrames = gateFrames
    }
    public func release() { if releaseAge < 0 { releaseAge = 0 } }
    public func render(_ p: Pad, bpm: Double, shift: Int, left: UnsafeMutablePointer<Float>, right: UnsafeMutablePointer<Float>, frames: Int) {
        if ended { return }
        let s = p.settings
        let pitch = Double(semitones + s.pitch + (lock?.pitch ?? 0) + shift) + Double(s.fine)/100
        let step = Double(clip.rate)/48000 * pow(2, min(5,max(-5,pitch/12)))
        let advance = s.sync ? Double(clip.rate)/48000 * bpm/max(1,s.bpm) : step
        let gain = velocity * p.volume
        let l = gain * min(1,1-s.pan), r = gain * min(1,1+s.pan)
        let a = max(1,Int(s.attack*48000)), d = Int(s.decay*48000), rel = max(1,Int(s.release*48000))
        let cut = lock?.cutoff ?? s.cutoff
        let f = tan(Float.pi*min(19000,35*pow(540,cut))/48000)
        let k = 2-1.94*s.resonance, norm = 1/(1+f*(f+k))
        let quant = pow(Float(2),16-13*s.crush)
        let looping = s.mode == .loop
        let length = Double(clip.count)
        for i in 0..<frames {
            if position >= length {
                if !looping { ended = true; break }
                position.formTruncatingRemainder(dividingBy: length)
            }
            if gateFrames > 0 && age >= gateFrames { release() }
            if releaseAge >= rel { ended = true; break }
            var env = age < a ? Float(age+1)/Float(a) : 1
            if d > 0 && age > a { env *= max(0,1-Float(age-a)/Float(d)) }
            if releaseAge >= 0 { env *= 1-Float(releaseAge)/Float(rel); releaseAge += 1 }
            if env <= 0 { ended = true; break }
            var x: Float
            if s.sync && abs(advance-step) > 0.0001 {
                // Two overlapping grains advance at transport speed while reading at pitch speed.
                let t = age % 960
                var u = position + Double(t-960)*(step-advance)
                var v = u + 960*(step-advance)
                if looping {
                    u = u - floor(u/length)*length
                    v = v - floor(v/length)*length
                }
                let mix = Float(t)/960
                x = clip.read(u,reverse:s.reverse)*mix + clip.read(v,reverse:s.reverse)*(1-mix)
            } else { x = clip.read(position,reverse:s.reverse) }
            if s.drive > 0 { x = max(-1,min(1,x*(1+12*s.drive))) }
            if s.crush > 0 { x = (x*quant).rounded()/quant }
            if s.saturation > 0 { let y = x*(1+6*s.saturation); x = y/(1+abs(y)) }
            if s.filter != .off || lock?.cutoff != nil {
                let b = (z1 + f*(x-z2))*norm
                let low = z2 + f*b
                z1 = 2*b-z1; z2 = 2*low-z2
                x = s.filter == .high ? x-k*b-low : low
            }
            left[i] += x*env*l; right[i] += x*env*r
            age += 1; position += advance
        }
    }
}
