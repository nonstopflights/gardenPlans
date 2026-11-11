import Foundation
import Testing
@testable import GardenKit

@Suite struct ContractTests {
    let store: GardenStore

    init() throws { store = try GardenStore() }

    @Test func manifestIsSupported() {
        #expect(store.manifest.major == Contract.supportedMajor)
        #expect(store.manifest.files.count == 9)
    }

    @Test func everyFileMatchesItsChecksum() throws {
        for entry in store.manifest.files {
            let data = try store.raw(entry.id)
            #expect(data.count == entry.bytes, "\(entry.path)")
        }
    }

    @Test func site() throws {
        let site = try store.site()
        #expect(abs(site.latitude - 39.93198) < 1e-6)
        #expect(site.months == [3, 4, 5, 6, 7, 8, 9, 10])
    }

    @Test func bedsIncludeTheRoundBed() throws {
        let beds = try store.beds()
        #expect(beds.count > 1)
        let round = try #require(beds.first { $0.id == "R" })
        #expect(round.shape == .circle(diameter: 1.15))
    }

    @Test func sunHoursCoverEveryBed() throws {
        let sun = try store.sunHours()
        for bed in try store.beds() {
            let s = try #require(sun[bed.id], "no sun hours for \(bed.id)")
            #expect(s.monthly.count == 8)
        }
    }

    @Test func tamperedFileIsRejected() throws {
        struct Tampered: GardenDataSource {
            func data(at path: String) throws -> Data {
                let real = try BundledDataSource().data(at: path)
                return path == "beds.json" ? real + Data(" ".utf8) : real
            }
        }
        let tampered = try GardenStore(source: Tampered())
        #expect(throws: GardenDataError.checksumMismatch("beds.json")) { try tampered.beds() }
    }
}
