// SPDX-License-Identifier: MPL-2.0
#if os(macOS)
import Foundation
import Testing
import LoomKit

@Test func bundledSamples() throws {
    struct Entry: Decodable {
        let id, title, group, artist, original: String
        let url, license: URL
        let frames, bpm, bars: Int
        let peaks: [Int]
    }
    let directory = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .appendingPathComponent("../../../iOS/Crates.bundle").standardizedFileURL
    let index = try Data(contentsOf: directory.appendingPathComponent("index.json"))
    let clips = try JSONDecoder().decode([Entry].self, from: index)
    let files = try FileManager.default.contentsOfDirectory(atPath: directory.path).filter { $0.hasSuffix(".wav") }
    #expect(clips.count >= 76)
    #expect(Set(files) == Set(clips.map { $0.id + ".wav" }))
    #expect(Set(clips.map(\.id)).count == clips.count)
    for clip in clips {
        #expect(clip.url.host == "freesound.org")
        #expect(clip.license.absoluteString == "https://creativecommons.org/publicdomain/zero/1.0/")
        #expect(clip.peaks.count == 48)
        let data = try Data(contentsOf: directory.appendingPathComponent(clip.id + ".wav"))
        let audio = try WAV.read(data)
        #expect(audio.rate == 32000)
        #expect(audio.samples.count == clip.frames)
        #expect(audio.samples.contains { abs($0) > 0.1 })
        if clip.bars > 0 {
            let ideal = Double(clip.bars * 240 * audio.rate) / Double(clip.bpm)
            #expect(abs(ideal - Double(clip.frames)) <= 1)
        } else {
            #expect(clip.bpm == 0)
        }
    }
}
#endif
