import Foundation
import Testing
@testable import GardenKit

@Suite struct ContractTests {
    let store: GardenStore

    init() throws { store = try GardenStore() }

    @Test func manifestIsSupported() {
        #expect(store.manifest.major == Contract.supportedMajor)
        #expect(store.manifest.files.count == 14)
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

    @Test func terrainDecodes() throws {
        let t = try store.terrain()
        #expect(t.columns == 220 && t.rows == 160)
        #expect(t.heightsCm.count == 220 * 160 && t.classes.count == 220 * 160)
        #expect(t.casters.count == 99)
        #expect(t.beds.count == 13)
        // Lawn sits near 0 m; the oaks reach well above 12 m.
        #expect(t.heightsCm.max()! > 1800)
        #expect(abs(t.east(column: 0) - (-69.75)) < 1e-9 && abs(t.north(row: 0) - 34.75) < 1e-9)
        let a4 = try #require(t.beds.first { $0.id == "A4" })
        #expect(a4.L != nil && a4.g < 0)
    }

    /// The walkthrough's shadows come from this grid; on June 21 the oaks reach A4 after about
    /// 2 pm. The 2–4 pm sun on A4 from a terrain ray-march should match direction.json.
    @Test func a4AfternoonShadeMatchesDirection() throws {
        let t = try store.terrain(), site = try store.site()
        let a4 = try #require(t.beds.first { $0.id == "A4" })
        let th = site.bedFrame.uBearingDegrees * .pi / 180
        let e = a4.u * sin(th) + a4.v * sin(th - .pi / 2), n = a4.u * cos(th) + a4.v * cos(th - .pi / 2)
        func lit(_ h: Double) -> Bool {
            let p = SunEngine.position(at: SunEngine.date(year: 2026, month: 6, day: 21, localHours: h),
                                       latitude: site.latitude, longitude: site.longitude)
            return t.isSunlit(east: e, north: n, height: a4.g + 0.3, altitude: p.altitude, azimuth: p.azimuth)
        }
        #expect(lit(14))
        #expect(!lit(16.5))
        let minutes = stride(from: 14.0, to: 16.0, by: 1.0 / 60).filter(lit).count
        let expected = try #require(store.sunByTimeOfDay()["A4"]?[6]?.bins[3])
        #expect(abs(Double(minutes) / 60 - expected) < 0.5, "ray-march \(Double(minutes) / 60) h vs \(expected) h")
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
