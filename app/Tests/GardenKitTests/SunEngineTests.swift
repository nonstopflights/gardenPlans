import Foundation
import Testing
@testable import GardenKit

/// Reference values dumped from site/sun.js by scripts/sun/fixture.js.
struct SunFixture: Decodable {
    struct Position: Decodable { let y, m, d: Int; let h, utcMs, alt, az, decl, eqt: Double }
    struct Offset: Decodable { let y, m, d: Int; let offset: Double }
    struct Day: Decodable { let y, m, d: Int; let sunrise, noon, sunset: Double }
    struct Leaf: Decodable { let doy: Int; let t: Double }
    let lat, lon: Double
    let positions: [Position]
    let offsets: [Offset]
    let days: [Day]
    let leaf: [Leaf]

    static func load() throws -> SunFixture {
        let url = try #require(Bundle.module.url(forResource: "sun", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode(SunFixture.self, from: Data(contentsOf: url))
    }
}

@Suite struct SunEngineTests {
    let fixture: SunFixture
    init() throws { fixture = try SunFixture.load() }

    @Test func localTimeConvertsToTheSameInstant() {
        for p in fixture.positions {
            #expect(SunEngine.utcMilliseconds(year: p.y, month: p.m, day: p.d, localHours: p.h) == p.utcMs,
                    "\(p.y)-\(p.m)-\(p.d) \(p.h)")
        }
    }

    @Test func positionsMatchTheJavaScriptEngine() {
        // Solstices and equinoxes every half hour, plus four arbitrary times.
        #expect(fixture.positions.count > 100)
        for p in fixture.positions {
            let s = SunEngine.position(utcMilliseconds: p.utcMs, latitude: fixture.lat, longitude: fixture.lon)
            #expect(abs(s.altitude - p.alt) < 0.01, "alt \(p.y)-\(p.m)-\(p.d) \(p.h)")
            #expect(abs(s.azimuth - p.az) < 0.01, "az \(p.y)-\(p.m)-\(p.d) \(p.h)")
            #expect(abs(s.declination - p.decl) < 0.0001)
            #expect(abs(s.equationOfTime - p.eqt) < 0.0001)
        }
    }

    @Test func easternDaylightTime() {
        for o in fixture.offsets {
            #expect(SunEngine.easternOffsetHours(year: o.y, month: o.m, day: o.d) == o.offset, "\(o.y)-\(o.m)-\(o.d)")
        }
    }

    @Test func sunriseNoonAndSunset() {
        for d in fixture.days {
            let day = SunEngine.day(year: d.y, month: d.m, day: d.d, latitude: fixture.lat, longitude: fixture.lon)
            let oneSecond = 1.0 / 3600
            #expect(abs(day.sunrise - d.sunrise) < oneSecond, "sunrise \(d.m)-\(d.d)")
            #expect(abs(day.noon - d.noon) < 10 * oneSecond, "noon \(d.m)-\(d.d)")
            #expect(abs(day.sunset - d.sunset) < oneSecond, "sunset \(d.m)-\(d.d)")
        }
        // June 21, 2026 in Willow Street: about 5:37 AM to 8:37 PM EDT.
        let june = SunEngine.day(year: 2026, month: 6, day: 21, latitude: fixture.lat, longitude: fixture.lon)
        #expect(abs(june.sunrise - (5 + 37.0 / 60)) < 2.0 / 60)
        #expect(abs(june.sunset - (20 + 37.0 / 60)) < 2.0 / 60)
    }

    @Test func leafCanopy() {
        for l in fixture.leaf {
            #expect(abs(ShadowModel.leafTransmittance(dayOfYear: l.doy) - l.t) < 1e-12, "day \(l.doy)")
        }
        #expect(SunEngine.dayOfYear(year: 2026, month: 1, day: 1) == 1)
        #expect(SunEngine.dayOfYear(year: 2028, month: 12, day: 31) == 366)
    }
}

/// The Swift shadow model reproduces the precomputed sun hours in bed_results.json.
@Suite struct ShadowModelTests {
    @Test func monthlyHoursMatchTheStoredResults() async throws {
        let store = try GardenStore()
        let model = try store.shadowModel()
        let garden = try store.load()
        // Every bed in June, plus A4 for every month. Stored values are rounded to 0.01.
        var cases = garden.beds.map { ($0, 6) }
        if let a4 = garden.beds.first(where: { $0.id == "A4" }) { cases += garden.months.map { (a4, $0) } }
        for (bed, month) in cases {
            let points = ShadowModel.samplePoints(for: bed)
            let hours = model.dailyHours(points: points, year: 2026, month: month, day: 15, stepMinutes: 15).hours
            let mean = hours.reduce(0, +) / Double(hours.count)
            let stored = try #require(garden.hours(bed.id, month: month))
            #expect(abs(mean - stored) <= 0.0051, "\(bed.id) month \(month): \(mean) vs \(stored)")
        }
    }

    @Test func takingTheOaksAwayAddsAfternoonSun() throws {
        let store = try GardenStore()
        var model = try store.shadowModel()
        let a4 = try #require(try store.beds().first { $0.id == "A4" })
        let points = ShadowModel.samplePoints(for: a4)
        let with = model.dailyHours(points: points, year: 2026, month: 9, day: 15, stepMinutes: 15).hours
        model.disabled = ["1"] // Oaks behind the shed
        let without = model.dailyHours(points: points, year: 2026, month: 9, day: 15, stepMinutes: 15).hours
        #expect(without.reduce(0, +) > with.reduce(0, +))
    }
}
