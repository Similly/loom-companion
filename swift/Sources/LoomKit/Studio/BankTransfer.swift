// SPDX-License-Identifier: MPL-2.0
import Foundation

public enum BankTransfer {
    /// Validate stored offsets before decoding or reusing user-supplied bank data.
    public static func checked(_ image: [UInt8]) throws -> [BankSample] {
        guard let h = Bank.parseHeader(image), h.count > 0,
              h.size == BankLayout.size || h.size == BankLayout.oldSizeMax,
              image.count == BankLayout.headerSize + h.dataLength, image.count <= h.size,
              CRC32.checksum(image.dropFirst(BankLayout.headerSize)) == h.crc else {
            throw LoomLinkError.damaged
        }
        let block = h.version == 2 ? BankLayout.blockV2 : BankLayout.block
        for e in h.entries {
            let table = e.flags & BankLayout.flagWavetable != 0
            let bytes = table ? e.count : (e.count + 1) / 2
            guard e.count > 0, e.adpcmOffset >= BankLayout.headerSize, e.adpcmOffset + bytes <= image.count,
                  table || ((4000...48000).contains(e.rate) && e.checkpointOffset >= BankLayout.headerSize
                            && e.checkpointOffset + (e.count + block - 1) / block * 4 <= image.count) else {
                throw LoomLinkError.damaged
            }
        }
        return Bank.samples(in: image)
    }

    /// The firmware persists only the used entries. The erased padding reads back as FF.
    static func equal(_ a: [UInt8]?, _ b: [UInt8]?) -> Bool {
        guard let a, let b else { return a == b }
        guard let header = Bank.parseHeader(a) else { return false }
        let used = BankLayout.firstEntry + header.count * BankLayout.entrySize
        return a.prefix(used) == b.prefix(used) && a.dropFirst(BankLayout.headerSize) == b.dropFirst(BankLayout.headerSize)
    }

    public static func replace(on link: LoomLink, expected: [UInt8]?, with next: [UInt8]?,
                               backup: @Sendable ([UInt8]) throws -> Void,
                               progress: @escaping @Sendable (Double) -> Void) async throws -> [UInt8]? {
        if let next {
            _ = try checked(next)
            guard Bank.parseHeader(next)?.size == BankLayout.size else { throw LoomLinkError.tooOld }
        }
        let info = try await link.sampleInfo()
        guard info.version == 2, info.sizeKB * 1024 == BankLayout.size else { throw LoomLinkError.tooOld }
        let current = try await link.readBank { progress($0 * 0.3) }
        guard equal(current, expected) else {
            throw LoomLinkError.refused("Die Bank wurde zwischenzeitlich verändert. Bitte erneut lesen.")
        }
        if let current { try backup(current) }
        try Task.checkCancellation()
        try await link.sendBank(next) { progress(0.3 + $0 * 0.4) }
        let result = try await link.readBank { progress(0.7 + $0 * 0.3) }
        guard equal(next, result) else { throw LoomLinkError.damaged }
        progress(1)
        return result
    }
}
