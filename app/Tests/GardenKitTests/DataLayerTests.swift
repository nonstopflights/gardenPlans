import Foundation
import Testing
@testable import GardenKit

@Suite struct DataLayerTests {
    let garden: Garden

    init() throws { garden = try GardenStore().load() }

    @Test func everyFileLoadsWithoutProblems() {
        #expect(garden.problems.isEmpty, "\(garden.problems)")
    }

    @Test func thirteenBedsInNaturalOrder() {
        #expect(garden.beds.count == 13)
        #expect(garden.beds.map(\.id) == ["A1", "A2", "A3", "A4", "A5", "A6",
                                          "B1", "B2", "B3", "B4", "B5", "B6", "R"])
    }

    @Test func eightMonthsMarchToOctober() {
        #expect(garden.months == Array(3...10))
        for bed in garden.beds {
            #expect(garden.sun[bed.id]?.monthly.count == 8)
            #expect(garden.sunByTimeOfDay[bed.id]?.keys.sorted() == Array(3...10))
        }
    }

    @Test func knownValues() {
        #expect(garden.hours("A4", month: 6) == 9.32) // shown as 9.3 h
        #expect(garden.site.frost.lastSpring == "04-28")
        #expect(garden.site.frost.firstFall == "10-11")
    }

    @Test func timeOfDayBinsAddUpToTheTotal() throws {
        for (bed, months) in garden.sunByTimeOfDay {
            for (month, split) in months {
                #expect(split.bins.count == SunByTimeOfDay.windows.count)
                #expect(abs(split.bins.reduce(0, +) - split.total) < 0.1, "\(bed) month \(month)")
            }
        }
    }

    @Test func cropShade() {
        #expect(garden.cropShade.months == [6, 8])
        let worst = garden.cropShade.losses(cropIn: "A3", month: 6).first
        #expect(worst?.bed == "B2")
        #expect(worst?.hours == 1.72)
        #expect(garden.cropShade.loss(to: "B2", from: ["A3"], month: 6) == 1.72)
    }

    @Test func planting() throws {
        #expect(garden.planting.beds.count == 13)
        let a5 = try #require(garden.plan(for: "A5"))
        #expect(a5.height == .medium)
        #expect(a5[.fall].resting)
        #expect(a5[.fall].label == "Rest under leaf mulch")
        let tall = garden.planting.beds.filter { $0.height == .tall }.map(\.id).sorted()
        #expect(tall == ["A1", "A2", "B1", "B2"]) // tall crops only on these
        #expect(GardenSeason(month: 6) == .summer)
        #expect(GardenSeason(month: 1) == nil)
    }

    @Test func plants() {
        #expect(garden.plants.count == 15)
        #expect(Set(garden.plants.map(\.id)).count == 15)
        #expect(garden.plants(in: "B3").count == 4)
        #expect(garden.plants.first { $0.variety == "Mushroom Basket" }?.tray == 15)
    }
}
