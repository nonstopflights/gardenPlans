import Foundation
import Testing
@testable import GardenKit

@Suite struct SunMapTests {
    let store: GardenStore
    let garden: Garden

    init() throws {
        store = try GardenStore()
        garden = try store.load()
    }

    @Test func sunScaleBoundaries() {
        #expect(SunScale.index(0) == 0)
        #expect(SunScale.index(1.99) == 0)
        #expect(SunScale.index(2) == 1)
        #expect(SunScale.index(5.99) == 2)
        #expect(SunScale.index(6) == 3)
        #expect(SunScale.index(9.99) == 4)
        #expect(SunScale.index(10) == 5)
        #expect(SunScale.step(6).name == "Full sun" && SunScale.step(5.99).name == "Part sun")
        #expect(SunScale.fullSunHours == 6)
    }

    @Test(arguments: [
        (3, 7, "A2", 7.99, "B6", 3.29),
        (6, 13, "A6", 9.78, "A1", 6.58),
        (9, 5, "A2", 6.70, "B6", 1.66),
        (10, 0, "A1", 4.87, "B4", 1.23),
    ])
    func tiles(month: Int, full: Int, sunniest: String, high: Double, shadiest: String, low: Double) throws {
        let hours = garden.hours(month: month)
        #expect(hours.count == 13)
        #expect(SunRanking.fullSunCount(hours) == full)
        let top = try #require(SunRanking.sunniest(hours)), bottom = try #require(SunRanking.shadiest(hours))
        #expect(top.ids == [sunniest] && abs(top.hours - high) < 0.005)
        #expect(bottom.ids == [shadiest] && abs(bottom.hours - low) < 0.005)
    }

    @Test func tiesAtTwoDecimalsShowBothBeds() {
        let pick = SunRanking.sunniest(["B6": 9.781, "A6": 9.779, "A1": 6])
        #expect(pick?.ids == ["A6", "B6"])
    }

    @Test func gridColumnsAreInPlanOrder() {
        #expect(garden.bedsInPlanOrder.map(\.id) == ["A1", "R", "A2", "A3", "A4", "A5", "A6",
                                                     "B1", "B2", "B3", "B4", "B5", "B6"])
    }

    @Test func csvForOneBed() {
        let lines = garden.sunHoursCSV().split(separator: "\n").map(String.init)
        #expect(lines.first == "bed,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct")
        #expect(lines.count == 14)
        #expect(lines.contains("A4,6.23,9.70,8.96,9.32,9.17,8.56,6.33,2.29"))
        #expect(lines[1].hasPrefix("A1,"))
    }

    /// The oaks shade A4 from mid-afternoon in June (see a4AfternoonShadeMatchesDirection).
    @Test func a4JuneSunWindow() throws {
        let model = try store.shadowModel()
        let a4 = try #require(garden.beds.first { $0.id == "A4" })
        let points = ShadowModel.samplePoints(for: a4, uBearingDegrees: garden.site.bedFrame.uBearingDegrees)
        let window = model.sunWindow(points: points, year: 2026, month: 6, day: 15)
        let first = try #require(window.first), last = try #require(window.last)
        #expect(first < 10, "first sun \(first)")
        #expect(last >= 14 && last <= 16.5, "last sun \(last)")
        #expect(window.cells.count == SunWindow.cellCount)
        #expect(window.cells.contains(true))
    }

    @Test func sunNeedsLoad() throws {
        let needs = try store.sunNeeds()
        #expect(needs["tomato"] == SunNeed(min: 8))
        #expect(needs["brassica"] == SunNeed(min: 4, max: 8.5))
        #expect(needs.count == 5)
        for (family, need) in needs { #expect(need.max.map { $0 >= need.min } ?? true, "\(family)") }
        #expect(garden.sunNeeds == needs)
        #expect(SunNeed(min: 4, max: 8.5).rangeText == "4–8.5" && SunNeed(min: 8).rangeText == "8+")
    }

    @Test(arguments: [3, 4, 5, 6, 7, 8, 9, 10])
    func tallCropsOnlyFitTallBeds(month: Int) throws {
        let fits = garden.cropFits(hours: garden.hours(month: month), needs: garden.sunNeeds)
        #expect(!fits.isEmpty)
        for fit in fits {
            for bed in fit.beds {
                #expect(fit.need.contains(bed.hours))
                let height = try #require(garden.planting.bed(bed.id)?.height)
                if fit.height == .tall { #expect(height == .tall, "\(fit.family) listed \(bed.id)") }
            }
        }
        let tomato = try #require(fits.first { $0.family == "tomato" })
        #expect(tomato.height == .tall)
        #expect(Set(tomato.beds.map(\.id)).isSubset(of: ["A1", "A2", "B1", "B2"]))
    }

    @Test func lightNote() throws {
        let a4 = try #require(garden.sunByTimeOfDay["A4"]?[6])
        #expect(a4.lightNote.hasPrefix("Light is mostly "))
        #expect(SunByTimeOfDay.compassPoint(135) == "south-east")
        #expect(SunByTimeOfDay.compassPoint(359) == "north")
    }

    @Test func surroundingsSitInTheBedFrame() throws {
        let prints = try store.heightModel().footprints(uBearingDegrees: garden.site.bedFrame.uBearingDegrees)
        let shed = try #require(prints.first { $0.group.name == "Shed" })
        #expect(shed.minU > -19.5 && shed.maxU < -13.5)
        #expect(shed.minV > -17.5 && shed.maxV < -12.5)
    }

    @Test func heatFieldAgreesWithStoredHours() throws {
        let model = try store.shadowModel()
        let a4 = try #require(garden.beds.first { $0.id == "A4" })
        let field = model.field(minU: a4.u - 0.25, maxU: a4.u + 0.25, minV: a4.v - 0.25, maxV: a4.v + 0.25,
                                uBearingDegrees: garden.site.bedFrame.uBearingDegrees, year: 2026, month: 6, day: 15)
        #expect(field.cols == 1 && field.rows == 1)
        let stored = try #require(garden.hours("A4", month: 6))
        #expect(abs(field.values[0] - stored) < 1.5, "field \(field.values[0]) stored \(stored)")
        let noon = model.field(minU: a4.u - 0.25, maxU: a4.u + 0.25, minV: a4.v - 0.25, maxV: a4.v + 0.25,
                               uBearingDegrees: garden.site.bedFrame.uBearingDegrees, year: 2026, month: 6, day: 15, localHours: 12)
        #expect(noon.values[0] > 0.5)
    }
}
