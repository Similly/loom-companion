// SPDX-License-Identifier: MPL-2.0
import Foundation

/// Timeline in host seconds, shared by USB input and the instrument output.
/// Readers take short blocks; the audio thread never waits for a large export.
public final class History: @unchecked Sendable {
    private let lock = NSLock()
    private var data: [Float]
    private var total = 0
    private var end = 0.0
    private var generation = 0
    public let rate: Int
    public init(rate: Int, seconds: Int = 125) {
        self.rate = rate
        data = .init(repeating: 0, count: seconds*rate)
    }
    public var span: Range<Double> {
        lock.lock(); defer { lock.unlock() }
        return end-Double(min(total,data.count))/Double(rate)..<end
    }
    public func write(_ a: UnsafePointer<Float>, _ b: UnsafePointer<Float>?, count: Int, time: Double) {
        lock.lock(); defer { lock.unlock() }
        if abs(time-end) > 0.08 { total = 0; generation += 1 }
        var k = total % data.count
        for i in 0..<count {
            data[k] = b.map { (a[i]+$0[i])*0.5 } ?? a[i]
            k += 1
            if k == data.count { k = 0 }
        }
        total += count
        end = time + Double(count)/Double(rate)
    }
    public func read(_ interval: Range<Double>) -> [Float]? {
        lock.lock()
        let from = total + Int(((interval.lowerBound-end)*Double(rate)).rounded())
        let n = Int((Double(rate)*(interval.upperBound-interval.lowerBound)).rounded())
        let epoch = generation
        let valid = n > 0 && from >= max(0,total-data.count) && from+n <= total+1
        lock.unlock()
        guard valid else { return nil }
        var result = [Float](repeating: 0,count:n)
        for i in stride(from: 0,to:n,by:4096) {
            lock.lock()
            guard epoch == generation && from+i >= total-data.count else { lock.unlock(); return nil }
            for j in i..<min(i+4096,n) { result[j] = data[min(total-1,from+j)%data.count] }
            lock.unlock()
        }
        return result
    }
    public static func mix(_ a: [Float], _ b: [Float]) -> [Float] {
        guard !a.isEmpty && !b.isEmpty else { return [] }
        var result = a
        for i in a.indices {
            let pos = Double(i)*Double(b.count)/Double(a.count)
            let k = Int(pos)
            let x = b[k]+(b[min(k+1,b.count-1)]-b[k])*Float(pos-Double(k))
            result[i] = min(1,max(-1,(a[i]+x)*0.71))
        }
        return result
    }
}
