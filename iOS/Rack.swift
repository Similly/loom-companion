// SPDX-License-Identifier: MPL-2.0
import AVFoundation
import LoomKit

final class Rack: @unchecked Sendable {
    private let lock = NSLock()
    private var pattern = Performance()
    private var clips = [Int:Clip]()
    private var voices = [Voice]()
    private let effects = Effects()
    private var bpm = 120.0
    private var conductor: Conductor?
    private var solos = Set<Int>()
    private var barCountdown = [Int:Int]()
    let history = History(rate: 48000)

    func source() -> AVAudioSourceNode {
        AVAudioSourceNode(format: AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 2)!) { [self] _, ts, count, output in
            let list = UnsafeMutableAudioBufferListPointer(output)
            guard list.count == 2, let l = list[0].mData, let r = list[1].mData else { return -50 }
            let left = l.assumingMemoryBound(to: Float.self), right = r.assumingMemoryBound(to: Float.self)
            let n = Int(count)
            left.update(repeating: 0,count:n); right.update(repeating: 0,count:n)
            render(left,right,n)
            history.write(left,right,count:n,time:AVAudioTime.seconds(forHostTime:ts.pointee.mHostTime))
            return noErr
        }
    }

    private func render(_ left: UnsafeMutablePointer<Float>, _ right: UnsafeMutablePointer<Float>, _ count: Int) {
        guard lock.try() else { return }
        defer { lock.unlock() }
        let root = conductor?.notes.first
        for voice in voices where !voice.ended {
            let pad = pattern.slots[voice.slot]
            let shift = root.map { ($0-voice.clip.root+246)%12-6 } ?? 0
            voice.render(pad,bpm:bpm,shift:pad.sound?.follow == true && voice.key == nil ? shift : 0,left:left,right:right,frames:count)
        }
        effects.process(left,right,frames:count,bpm:bpm)
        let master = pattern.master
        for i in 0..<count { left[i] *= master; right[i] *= master }
    }
    func effect(_ effect: LiveFX?, x: Float = 0.5, y: Float = 1) {
        lock.lock(); defer { lock.unlock() }
        effects.set(effect,x:x,y:y)
    }
    func harmony(_ state: Conductor?) { lock.lock(); conductor = state; lock.unlock() }
    func tempo(_ value: Double) { lock.lock(); bpm = min(300,max(30,value)); lock.unlock() }
    func install(_ clip: Clip?, slot: Int) {
        lock.lock(); defer { lock.unlock() }
        voices.removeAll { $0.slot == slot }
        clips[slot] = clip
    }
    private func audible(_ slot: Int) -> Bool { !pattern.slots[slot].muted && (solos.isEmpty || solos.contains(slot)) }
    func set(_ p: Performance, solos: Set<Int>) {
        lock.lock(); defer { lock.unlock() }
        self.solos = solos
        pattern = p
        voices.removeAll { $0.ended || !audible($0.slot) }
    }
    @discardableResult func start(_ slot: Int, velocity: Int, key: Int? = nil, transpose: Int = 0, step: Int? = nil, auto: Bool = false) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard let clip = clips[slot], audible(slot) else { return false }
        let p = pattern.slots[slot], s = p.settings
        voices.removeAll { $0.ended }
        if auto {
            let left = barCountdown[slot] ?? 0
            if left > 0 && voices.contains(where: { $0.slot == slot && $0.sequenced }) {
                barCountdown[slot] = left-1
                return false
            }
            barCountdown[slot] = max(0,s.frozenBars-1)
        }
        let toggle = key == nil && step == nil && s.mode == .loop &&
            voices.contains { $0.slot == slot && !$0.sequenced && $0.key == nil }
        voices.removeAll { v in
            if let key { return v.key == key }
            return v.key == nil && (v.slot == slot || (s.choke > 0 && pattern.slots[v.slot].sound?.choke == s.choke))
        }
        if toggle { return false }
        if voices.count >= 40 { voices.removeFirst() }
        voices.append(Voice(clip,slot:slot,velocity:velocity,key:key,semitones:transpose,sequenced:step != nil,
                            lock:step.flatMap { p.locks?[pattern.variant*64+$0] },
                            gateFrames:step != nil && s.mode == .gate ? Int(720000/bpm) : 0))
        return true
    }
    func up(_ slot: Int) {
        lock.lock(); defer { lock.unlock() }
        if pattern.slots[slot].sound?.mode == .gate {
            for v in voices where v.slot == slot && !v.sequenced && v.key == nil { v.release() }
        }
    }
    func keyOff(_ key: Int?) {
        lock.lock(); defer { lock.unlock() }
        for v in voices where v.key != nil && (key == nil || key == v.key) { v.release() }
    }
    func stop(sequenced: Bool = false) {
        lock.lock(); defer { lock.unlock() }
        barCountdown.removeAll(keepingCapacity:true)
        if sequenced { voices.removeAll { $0.sequenced } } else { voices.removeAll() }
    }
}
