// SPDX-License-Identifier: MPL-2.0
import AVFoundation
import LoomKit

struct StudioError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

struct Project: Codable {
    var takes: [Take] = []
    var performance = Performance()
}

enum StudioFiles {
    static var folder: URL {
        #if DEBUG
        if let folder = ProcessInfo.processInfo.environment["LOOM_SAMPLER_TEST"], UUID(uuidString:folder) != nil {
            return URL.applicationSupportDirectory.appending(path:"Test-"+folder)
        }
        if ProcessInfo.processInfo.arguments.contains("--cond-preview") {
            return URL.applicationSupportDirectory.appending(path: "LoomCondTest")
        }
        if ProcessInfo.processInfo.arguments.contains("--ui-test") {
            return URL.applicationSupportDirectory.appending(path: "Loom8UITest")
        }
        #endif
        return URL.applicationSupportDirectory.appending(path: "Loom8")
    }
    static var index: URL { folder.appending(path: "studio.json") }
    static func audio(_ id: UUID) -> URL { folder.appending(path: id.uuidString + ".f32") }

    static func load() throws -> Project {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        guard FileManager.default.fileExists(atPath: index.path) else { return Project() }
        let data = try Data(contentsOf:index)
        let project = try JSONDecoder().decode(Project.self, from:data)
        if let root = try JSONSerialization.jsonObject(with:data) as? [String:Any],
           let old = root["performance"] as? [String:Any], old["pads"] != nil {
            let backup = folder.appending(path:"studio-before-sampler.json")
            if !FileManager.default.fileExists(atPath:backup.path) { try data.write(to:backup,options:.atomic) }
        }
        guard project.performance.pads.count == 16, (40...260).contains(project.performance.tempo),
              project.takes.allSatisfy({ $0.start >= 0 && $0.end <= $0.count && $0.end > $0.start && $0.rate > 0 })
        else { throw StudioError("Die gespeicherte Session ist beschädigt.") }
        return project
    }

    static func save(_ project: Project) throws {
        try JSONEncoder().encode(project).write(to: index, options: .atomic)
    }

    static func store(_ samples: [Float], take: Take) throws {
        guard !samples.isEmpty, take.count == samples.count else { throw StudioError("Kein Audiosignal aufgenommen.") }
        try samples.withUnsafeBytes { try Data($0).write(to: audio(take.id), options: .atomic) }
    }

    static func read(_ take: Take, range: Range<Int>? = nil) throws -> [Float] {
        let data = try Data(contentsOf: audio(take.id), options: .mappedIfSafe)
        guard data.count == take.count * 4 else { throw StudioError("Unvollständige Aufnahme.") }
        let frames = range ?? (0..<take.count)
        var result = [Float](repeating: 0, count: frames.count)
        _ = result.withUnsafeMutableBytes { data.copyBytes(to: $0, from: (frames.lowerBound*4)..<(frames.upperBound*4)) }
        return result
    }

    static func imported(_ url: URL) throws -> Take {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        let file = try AVAudioFile(forReading: url, commonFormat: .pcmFormatFloat32, interleaved: false)
        let format = file.processingFormat
        let rate = Int(format.sampleRate.rounded())
        guard rate > 0, file.length > 0, file.length <= min(120 * rate, 12_000_000),
              (1...16).contains(format.channelCount),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 8192) else {
            throw StudioError("Bitte einen Audioclip bis 120 s und maximal 16 Kanälen wählen.")
        }
        var samples = [Float]()
        while true {
            try file.read(into: buffer, frameCount: buffer.frameCapacity)
            if buffer.frameLength == 0 { break }
            samples += mono(buffer, channel: 0)
        }
        let take = Take(name: url.deletingPathExtension().lastPathComponent, rate: rate, count: samples.count)
        try store(samples, take: take)
        return take
    }

    static func mono(_ buffer: AVAudioPCMBuffer, channel: Int) -> [Float] {
        guard let planes = buffer.floatChannelData, buffer.format.channelCount > 0 else { return [] }
        let channels = Int(buffer.format.channelCount)
        let a = min(channels-1, max(0, channel-1))
        let b = channel == 0 ? min(channels-1, 1) : a
        let stride = buffer.stride
        return (0..<Int(buffer.frameLength)).map { i in
            let sample = (planes[a][i*stride] + planes[b][i*stride]) * 0.5
            return sample.isFinite ? sample : 0
        }
    }

    static func export(_ take: Take) throws -> URL {
        let pcm = try read(take, range: take.bounds).map { Int16(clamping: Int((min(1, max(-1, $0)) * 32767).rounded())) }
        let temp = URL.temporaryDirectory.appending(path: take.id.uuidString)
        try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true)
        let url = temp.appending(path: SampleNames.clean(take.name) + ".wav")
        try WAV.write16(pcm, rate: take.rate).write(to: url, options: .atomic)
        return url
    }

    static var backups: [URL] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "lsmp" }.sorted { $0.lastPathComponent > $1.lastPathComponent }
    }

    static func backup(_ bytes: [UInt8]) throws {
        let stamp = Int64(Date().timeIntervalSince1970 * 1000)
        let url = folder.appending(path: "\(stamp).lsmp")
        let data = Data(bytes)
        try data.write(to: url, options: .atomic)
        guard try Data(contentsOf: url) == data else { throw StudioError("Backup konnte nicht geprüft werden.") }
        for old in backups.dropFirst(10) { try? FileManager.default.removeItem(at: old) }
    }
}
