// SPDX-License-Identifier: MPL-2.0
// Editing and detection adapted from web/js/{dsp,fm1}.js.
import Foundation

/// Metadata only. All positions are in the original file, with an exclusive end.
public struct Take: Codable, Identifiable, Equatable, Sendable {
    public let id: UUID
    public var name: String
    public let rate: Int
    public let count: Int
    public var start: Int
    public var end: Int
    public var root: Int
    public var bars = 0
    public var loop = false
    public var markers: [Int] = []

    public init(name: String, rate: Int, count: Int) {
        id = UUID()
        self.name = name
        self.rate = rate
        self.count = count
        start = 0
        end = count
        root = SampleNames.noteFromName(name)
    }

    public var bounds: Range<Int> { start..<end }
    public var duration: Double { Double(end - start) / Double(rate) }
    public var starts: [Int] { [start] + markers.filter { $0 > start && $0 < end }.sorted() }
    public var slices: [Range<Int>] {
        let points = starts
        return zip(points, points.dropFirst() + [end]).map { $0..<$1 }
    }
    public var fractions: [Int]? {
        let points = starts
        guard points.count > 1 else { return nil }
        return points.map { Int((Double($0 - start) * 65536 / Double(bounds.count)).rounded()) }
    }
    public func source(_ audio: [Float]) -> SourceSample {
        SourceSample(name: SampleNames.clean(name), samples: audio[bounds].map(Double.init),
                     sourceRate: rate, loop: loop ? SampleLoop(0, bounds.count - 1) : nil,
                     root: fractions == nil ? root : BankLayout.loopRoot, bars: bars, cuts: fractions)
    }
}

public enum EditorDSP {
    public static func trim(_ x: [Float], rate: Int) -> Range<Int> {
        let hop = max(1, Int((Double(rate) * 0.005).rounded()))
        var levels: [Float] = []
        for i in stride(from: 0, to: x.count, by: hop) {
            let frame = x[i..<min(i + hop, x.count)]
            let energy = frame.reduce(Float.zero) { $0 + $1 * $1 }
            levels.append(sqrt(energy / Float(frame.count)))
        }
        guard let peak = levels.max(), peak > 0 else { return x.indices }
        let floor = levels.sorted()[levels.count / 10]
        let threshold = min(peak * 0.1, max(floor * 4, peak * 0.003162))
        guard let a = levels.firstIndex(where: { $0 > threshold }),
              let b = levels.lastIndex(where: { $0 > threshold }) else { return x.indices }
        return max(0, (a - 1) * hop)..<min(x.count, (b + 2) * hop)
    }

    public static func onsets(_ x: [Float], in range: Range<Int>, rate: Int, sensitivity: Double) -> [Int] {
        let hop = max(1, Int((Double(rate) * 0.005).rounded()))
        let n = range.count / hop
        guard n >= 3 else { return [] }
        var level = [Double](), rise = Array(repeating: 0.0, count: n)
        for k in 0..<n {
            let a = range.lowerBound + k * hop
            var energy = 0.0
            for i in max(1, a)..<(a + hop) {
                let d = Double(x[i] - x[i-1])
                energy += d * d
            }
            level.append(10 * log10(energy / Double(hop) + 1e-12))
            if k >= 2 { rise[k] = max(0, level[k] - max(level[k-1], level[k-2])) }
        }
        let delta = 10 - 6 * sensitivity
        let floor = (level.max() ?? 0) - 15 - 30 * sensitivity
        let gap = Int(0.06 * Double(rate))
        var peaks: [Int] = []
        for k in 2..<n where rise[k] >= delta && level[k] >= floor && rise[k] >= rise[k-1] {
            if k+1 < n && rise[k+1] > rise[k] { continue }
            let near = rise[max(2, k-10)...min(n-1, k+10)].sorted()
            if rise[k] - near[near.count/2] < delta { continue }
            if let last = peaks.last, (k-last) * hop < gap {
                if rise[k] > rise[last] { peaks[peaks.count-1] = k }
            } else { peaks.append(k) }
        }
        return peaks.filter { ($0 - 1) * hop >= gap && range.count - ($0 - 1) * hop >= gap }
            .sorted { rise[$0] > rise[$1] }.prefix(31).sorted().map { range.lowerBound + ($0-1)*hop }
    }

    /// YIN on the loudest 100 ms. Downsample for a bounded analysis cost on high-rate USB recordings.
    public static func root(_ samples: ArraySlice<Float>, rate: Int) -> Int? {
        let skip = max(1, rate / 12000)
        let sr = Double(rate) / Double(skip)
        let maxLag = Int(sr / 40), window = min(samples.count / skip, Int(sr / 10))
        guard window >= 2 * maxLag + 32 else { return nil }
        var best = 0.0, at = samples.startIndex
        for start in stride(from: at, through: samples.endIndex - window * skip, by: max(1, window * skip / 10)) {
            var power = 0.0
            for j in stride(from: 0, to: window, by: 4) {
                let s = Double(samples[start + j * skip])
                power += s*s
            }
            if power > best { best = power; at = start }
        }
        guard best > 1e-8 else { return nil }
        let x = (0..<window).map { Double(samples[at + $0 * skip]) }
        var sum = 0.0, diff = [1.0]
        for lag in 1...maxLag {
            var d = 0.0
            for j in 0..<(window - maxLag) {
                let v = x[j] - x[j+lag]
                d += v*v
            }
            sum += d
            diff.append(sum > 0 ? d * Double(lag) / sum : 1)
        }
        guard let lag = (max(2, Int(sr / 2000))..<maxLag).first(where: {
            diff[$0] < 0.15 && diff[$0] <= diff[$0+1]
        }) else { return nil }
        let a = diff[lag-1], b = diff[lag], c = diff[lag+1]
        let offset = (a - c) / max(1e-12, 2 * (a + c - 2*b))
        let hz = sr / (Double(lag) + offset)
        guard hz.isFinite, (39...2100).contains(hz) else { return nil }
        return Int((69 + 12 * log2(hz / 440)).rounded())
    }
}
