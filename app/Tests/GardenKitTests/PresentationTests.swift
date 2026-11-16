import Foundation
import Testing
@testable import GardenKit

@Suite struct PresentationTests {
    let garden: Garden

    init() throws { garden = try GardenStore().load() }

    // MARK: Tour

    @Test func tourStopsComeFromTheData() throws {
        let stops = GuidedTour.stops(garden: garden, month: 6, year: 2026)
        #expect(stops.map(\.kind) == [.overview, .sunniest, .shadiest, .tallNorthWest])
        let hours = garden.hours(month: 6)
        // Sunniest and shadiest agree with the ranking (A6 and A1 in June, see SunMapTests).
        #expect(stops[1].bed == SunRanking.sunniest(hours)?.ids.first)
        #expect(stops[2].bed == SunRanking.shadiest(hours)?.ids.first)
        #expect(stops[1].bed == "A6" && stops[2].bed == "A1")
        #expect(stops[1].caption.hasPrefix("9.8 hours"))
        // The tall-crop stop is a bed holding tall crops in summer, the sunniest of them.
        let tall = garden.cropHeights(season: .summer).filter { $0.value == .tall }.keys
        let nw = try #require(stops[3].bed)
        #expect(tall.contains(nw))
        #expect(tall.allSatisfy { (hours[$0] ?? 0) <= (hours[nw] ?? 0) })
        #expect(stops[0].caption.contains("13 beds"))
    }

    @Test func tourFollowsTheMonth() {
        let october = GuidedTour.stops(garden: garden, month: 10, year: 2026)
        #expect(october[1].bed == "A1" && october[2].bed == "B4")
    }

    @Test func northWestShadowsHoldThroughTheMorning() {
        let s = garden.site
        let june = GuidedTour.northWestShadow(year: 2026, month: 6, day: 21, latitude: s.latitude, longitude: s.longitude,
                                              axisBearing: s.bedFrame.vBearingDegrees)
        // The sun passes the bearing opposite the long axis (about 223°) in the early afternoon.
        #expect(june.until > 13 && june.until < 16)
        #expect(june.share > 0.5 && june.share < 0.8)
    }

    // MARK: Presets

    @Test func presetStepping() {
        let p = [5.6, 9, 12, 15, 18, 20.5]
        #expect(DayPresets.step(from: 12, by: 1, in: p) == 3)
        #expect(DayPresets.step(from: 12, by: -1, in: p) == 1)
        #expect(DayPresets.step(from: 13.2, by: 1, in: p) == 3)
        #expect(DayPresets.step(from: 13.2, by: -1, in: p) == 2)
        #expect(DayPresets.step(from: 20.5, by: 1, in: p) == 5)
        #expect(DayPresets.step(from: 4, by: -1, in: p) == 0)
        #expect(DayPresets.step(from: 4, by: 1, in: p) == 0)
    }

    // MARK: What-if

    @Test func cropShadeIsKeyedByMonthNotHeight() throws {
        let garden = try GardenStore().load()
        let shade = garden.cropShade
        #expect(shade.months == [6, 8])
        // June 15: a 6 ft crop in A3 takes most from B2 (1.72 h); August 15: still B2 (1.73 h).
        let worst = shade.worst(cropIn: "A3")
        #expect(worst.map(\.month) == [6, 8])
        #expect(worst[0].bed == "B2" && abs(worst[0].hours - 1.72) < 0.001)
        #expect(worst[1].bed == "B2" && abs(worst[1].hours - 1.73) < 0.001)
        #expect(CropShadeNote.text(bed: "A3", shade: shade)
                == "As a 6 ft crop here it costs bed B2 1.7 h of sun a day in June and 1.7 h in August.")
        #expect(CropShadeNote.text(bed: "B1", shade: shade)
                == "As a 6 ft crop here it casts no shade worth noting on its neighbours.")
        // A key outside 1–12 is a height, not a month: refuse it.
        #expect(throws: DecodingError.self) { try JSONDecoder().decode(CropShade.self, from: Data(#"{"14":{}}"#.utf8)) }
    }

    @Test func whatIfUsesCropShadeHours() throws {
        let june = garden.hours(month: 6)
        let w = garden.cropShade.whatIf(cropIn: "A3", month: 6, hours: june)
        // cropshade.json, June: a 6 ft crop in A3 takes 1.72 h from B2, 0.49 from A2, 0.18 from B3, 0.09 from A4.
        #expect(w.changes.map(\.bed) == ["B2", "A2", "B3", "A4"])
        let b2 = try #require(w.changes.first)
        #expect(abs(b2.loss - 1.72) < 1e-9)
        #expect(abs(b2.after - ((june["B2"] ?? 0) - 1.72)) < 1e-9)
        #expect(abs(w.totalLoss - (1.72 + 0.49 + 0.18 + 0.09)) < 1e-9)
        let after = w.apply(to: june)
        #expect(after["A3"] == june["A3"] && after["A6"] == june["A6"])
        #expect(garden.cropShade.whatIf(cropIn: "B1", hours: june).changes.isEmpty)
        // August is the other month in the file; A3 then costs A2 more (1.42 h).
        let aug = garden.cropShade.whatIf(cropIn: "A3", month: 8, hours: garden.hours(month: 8))
        #expect(aug.month == 8 && aug.changes.first { $0.bed == "A2" }.map { abs($0.loss - 1.42) < 1e-9 } == true)
        #expect(garden.cropShade.months == [6, 8])
    }

    @Test func whatIfNeverGoesBelowZero() {
        let w = garden.cropShade.whatIf(cropIn: "A4", month: 6, hours: ["B3": 1.0, "A3": 5])
        #expect(w.changes.first { $0.bed == "B3" }?.after == 0)
        #expect(w.changes.first { $0.bed == "B3" }?.loss == 1)
    }

    // MARK: Season time-lapse and crops

    @Test func seasonLapseRunsMarchToOctober() throws {
        let lapse = SeasonLapse(months: garden.months)
        #expect(lapse.month(at: 0) == 3 && lapse.month(at: 1) == 10)
        #expect(lapse.season(at: 0) == .spring && lapse.season(at: 0.5) == .summer && lapse.season(at: 1) == .fall)
        let june = lapse.progress(ofIndex: 3)
        #expect(lapse.month(at: june) == 6)
        #expect(lapse.hours(garden, bed: "A4", at: june) == garden.hours("A4", month: 6))
        // Halfway between June and July the hours are the mean of the two.
        let mid = (june + lapse.progress(ofIndex: 4)) / 2
        let a = try #require(garden.hours("A4", month: 6)), b = try #require(garden.hours("A4", month: 7))
        #expect(abs((lapse.hours(garden, bed: "A4", at: mid) ?? 0) - (a + b) / 2) < 1e-9)
        #expect(lapse.month(at: lapse.stepped(from: june, by: 1)) == 7)
        #expect(lapse.month(at: lapse.stepped(from: 1, by: 1)) == 10)
    }

    @Test func cropsSwapWithTheSeason() {
        let spring = garden.cropHeights(season: .spring), summer = garden.cropHeights(season: .summer),
            fall = garden.cropHeights(season: .fall)
        #expect(summer["A2"] == .tall && spring["A2"] == .short) // tomatoes after salad greens
        #expect(spring["A6"] == nil && summer["A6"] != nil)      // melons only in summer
        #expect(fall["A5"] == nil && summer["A5"] == .medium)    // squash done by fall
        #expect(summer.count == 13)
    }

    // MARK: Year sweep

    @Test func yearSweepCoversTheYear() {
        #expect(YearSweep.date(progress: 0, year: 2026) == (1, 1))
        #expect(YearSweep.date(progress: 1, year: 2026) == (12, 31))
        #expect(YearSweep.date(progress: 1, year: 2028) == (12, 31))
        let p = YearSweep.progress(year: 2026, month: 6, day: 21)
        #expect(YearSweep.date(progress: p, year: 2026) == (6, 21))
    }
}
