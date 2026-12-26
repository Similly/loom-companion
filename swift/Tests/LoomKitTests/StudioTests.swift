// SPDX-License-Identifier: MPL-2.0
import Foundation
import Testing
@testable import LoomKit

@Suite struct StudioTests {
    @Test func umpDoesNotInterpretSysExPayloadAsNotes() {
        let messages: [UInt32] = [0x30360203, 0x20902460, 0x20912462, 0x20912400, 0x10FA0000, 0x10F80000,
                                   0x10F20F01, 0x10FB0000, 0x10FC0000]
        #expect(PerformanceEvent.decode(messages) == [.note(channel: 2, number: 36, velocity: 98), .start,
                                                       .tick, .position(143), .resume, .stop])
    }

    @Test func clockTransportAndTempo() {
        var clock = BeatClock()
        #expect(clock.receive(.tick, seconds: 0) == nil)
        _ = clock.receive(.start, seconds: 0)
        let steps = (0..<96).compactMap { clock.receive(.tick, seconds: Double($0)/48) }
        #expect(steps == Array(0...15))
        #expect(clock.bpm == 120)
        _ = clock.receive(.stop, seconds: 2)
        #expect(clock.receive(.tick, seconds: 2) == nil)
        _ = clock.receive(.position(35), seconds: 3)
        _ = clock.receive(.resume, seconds: 3)
        #expect(clock.receive(.tick, seconds: 3) == 3)
        _ = clock.receive(.start, seconds: 4)
        #expect(clock.receive(.tick, seconds: 4) == 0)
    }

    @Test func patternAndMidiRouting() throws {
        var p = Performance()
        p.pads[3].steps = 0x8001
        let back = try JSONDecoder().decode(Performance.self, from: JSONEncoder().encode(p))
        #expect(back.pads[3].active(0) && back.pads[3].active(15))
        #expect(!back.pads[3].active(7))
        #expect(p.route(.note(channel: 2, number: 39, velocity: 127)) == nil)
        let hit = PerformanceEvent.note(channel: 8, number: 39, velocity: 127)
        #expect(p.route(hit) == nil)
        p.inputEnabled = true
        #expect(p.route(hit) == .sample(3))
        p.channel = 0
        #expect(p.route(.note(channel: 2, number: 39, velocity: 127)) == .sample(3))
        #expect(p.route(.note(channel: 2, number: 52, velocity: 127)) == nil)
    }

    @Test func controllerAndMigration() throws {
        var p = Performance()
        let old = try JSONSerialization.jsonObject(with: JSONEncoder().encode(p)) as! [String: Any]
        let migrated = try JSONDecoder().decode(Performance.self, from: JSONSerialization.data(
            withJSONObject: old.filter { !["mode", "target", "velocity"].contains($0.key) }))
        #expect(migrated.destination == .samples && !migrated.inputEnabled)
        #expect(p.output(0) == nil)
        p.destination = .hardware
        #expect(p.output(0)?.on == 0x209F2464)
        #expect(p.output(0)?.off == 0x208F2400)
        let hit = PerformanceEvent.note(channel: 3, number: 37, velocity: 40)
        #expect(p.route(hit, selectedChannel: 3) == .feedback(1))
        #expect(p.route(hit, selectedChannel: 2) == nil)
        p.target = 3
        #expect(p.route(hit) == .feedback(1))
        p.base = 112
        p.velocity = 127
        #expect(p.output(15)?.on == 0x20927F7F)
        #expect(p.output(16) == nil)
        #expect(try JSONDecoder().decode(Performance.self, from: JSONEncoder().encode(p)) == p)
    }

    @Test func independentRouting() throws {
        var p = Performance()
        p.inputEnabled = true
        p.destination = .layer
        p.base = 48
        p.target = 3
        #expect(p.destination.local && p.output(1)?.number == 49)
        #expect(p.route(.note(channel: 8, number: 37, velocity: 50)) == .sample(1))
        #expect(p.route(.note(channel: 3, number: 49, velocity: 50)) == .feedback(1))
        p.destination = .hardware
        #expect(p.route(.note(channel: 8, number: 37, velocity: 50)) == .sample(1))
        let old = try JSONSerialization.data(withJSONObject: ["pads": [], "mode": "sampler", "tempo": 120, "base": 55])
        let loaded = try JSONDecoder().decode(Performance.self, from: old)
        #expect(loaded.inputEnabled && loaded.inputBase == 55 && loaded.destination == .samples)
    }

    @Test func banksAndReentry() throws {
        var p = Performance()
        p.length = 64
        p.pads[0].steps = 1 << 63
        p.select(1, copy: true)
        #expect(p.pads[0].active(63))
        p.pads[0].steps = 1
        p = try JSONDecoder().decode(Performance.self, from: JSONEncoder().encode(p))
        p.select(0)
        #expect(p.pads[0].active(63))
        p.clearPad(0)
        p.select(1)
        #expect(p.pads[0].steps == 0)
        var gate = LoopGate()
        gate.toggle(running: true)
        let muted = gate.allows(0); #expect(!muted)
        gate.toggle(running: true)
        let queued = gate.allows(15), next = gate.allows(16); #expect(!queued && next)
        var clock = BeatClock()
        _ = clock.receive(.start, seconds: 0)
        let steps = (0..<384).compactMap { clock.receive(.tick, seconds: Double($0)/48, length: 64) }
        #expect(steps == Array(0...63))
    }

    @Test func editsTranslateToBank() {
        var take = Take(name: "Drums", rate: 48000, count: 3000)
        take.start = 500
        take.end = 2500
        take.markers = [100, 1000, 1500, 2600]
        take.loop = true
        let source = take.source(Array(repeating: 0.1, count: 3000))
        #expect(source.cuts == [0,16384,32768])
        #expect(source.root == 53)
        #expect(source.loop == SampleLoop(0,1999))
        #expect(take.slices == [500..<1000, 1000..<1500, 1500..<2500])
    }

    @Test func trimAndPitch() {
        let silent = [Float](repeating: 0, count: 4800)
        let tone = silent.indices.map { Float(sin(2 * Double.pi * 440 * Double($0)/48000)) }
        let audio = silent + tone + silent
        #expect(EditorDSP.trim(audio, rate: 48000) == 4560..<9840)
        #expect(EditorDSP.root(audio[...], rate: 48000) == 69)
        #expect(EditorDSP.root(silent[...], rate: 48000) == nil)
        #expect(EditorDSP.trim(silent, rate: 48000) == silent.indices)
        let clicks = silent + tone + silent + tone + silent
        #expect(EditorDSP.onsets(clicks, in: clicks.indices, rate: 48000, sensitivity: 0.5) == [4560,14160])
    }

    func image(_ n: Int16) throws -> [UInt8] {
        try Bank.image([BankSample(name: "test", audio: .pcm(Array(repeating: n, count: 512)), rate: 16000)])
    }

    @Test func refusesStaleOrUnsavedBank() async throws {
        let before = try image(500), next = try image(1200)
        let fake = FakeFM1(image: before)
        let link = LoomLink(transport: fake)
        await #expect(throws: LoomLinkError.self) {
            _ = try await BankTransfer.replace(on: link, expected: next, with: nil,
                                               backup: { _ in Issue.record("stale bank") }, progress: { _ in })
        }
        let after = try await link.readBank()
        #expect(BankTransfer.equal(after, before))
        await #expect(throws: LoomLinkError.self) {
            _ = try await BankTransfer.replace(on: link, expected: before, with: next,
                                               backup: { _ in throw LoomLinkError.busy }, progress: { _ in })
        }
        #expect(fake.writes == 0 && !fake.open)
    }

    @Test func backupAndVerifyOnSimulatedHardware() async throws {
        let before = try image(1000), next = try image(-100)
        let link = LoomLink(transport: FakeFM1(image: before))
        let result = try await BankTransfer.replace(on: link, expected: before, with: next, backup: { bytes in
            #expect(BankTransfer.equal(bytes, before))
        }, progress: { _ in })
        #expect(BankTransfer.equal(next, result))
        let erased = try await BankTransfer.replace(on: link, expected: next, with: nil, backup: { bytes in
            #expect(BankTransfer.equal(bytes, next))
        }, progress: { _ in })
        #expect(erased == nil)
    }

    @Test func truncatedInfoCannotMasqueradeAsEmpty() async {
        final class ShortReply: SysExTransport, @unchecked Sendable {
            var receiver: (@Sendable ([UInt8]) -> Void)?
            func setReceiver(_ handler: (@Sendable ([UInt8]) -> Void)?) { receiver = handler }
            func send(_ message: [UInt8]) throws {
                receiver?(LoomSysEx.frame(.sampleInfo, [2,72,1,0,0,0]))
            }
        }
        let link = LoomLink(transport: ShortReply())
        await #expect(throws: LoomLinkError.damaged) { try await link.readBank() }
    }

    @Test func damagedOffsetsFailBeforeDecoding() throws {
        var data = try image(3000)
        data[BankLayout.firstEntry + 23] = 0xff
        let broken = data
        #expect(throws: LoomLinkError.damaged) { try BankTransfer.checked(broken) }
    }
}
