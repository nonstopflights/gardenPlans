import Foundation
import Testing
@testable import GardenKit

/// "What fits where" from the seed library (S3).
@Suite struct SeedFitsTests {
    let garden: Garden

    init() throws { garden = try GardenStore().load() }

    @Test(arguments: [3, 4, 5, 6, 7, 8, 9, 10])
    func tallSeedCropsOnlyFitTallBeds(month: Int) throws {
        let fits = garden.seedFits(hours: garden.hours(month: month), needs: garden.sunNeeds)
        #expect(!fits.isEmpty)
        for fit in fits {
            for bed in fit.beds {
                #expect(fit.need.contains(bed.hours))
                let height = try #require(garden.planting.bed(bed.id)?.height)
                if fit.height == .tall { #expect(height == .tall, "\(fit.family) listed \(bed.id)") }
            }
        }
    }

    @Test func familiesComeFromTheLibrary() throws {
        let fits = garden.seedFits(hours: garden.hours(month: 6), needs: garden.sunNeeds)
        // Beans are in the library (wanted) but not in plants.json.
        let beans = try #require(fits.first { $0.family == "bean" })
        #expect(beans.varieties.isEmpty, "No bean seeds on hand, so no varieties listed")
        let tomato = try #require(fits.first { $0.family == "tomato" })
        let onHand = garden.seeds.filter { $0.family == "tomato" && $0.status == .current }.map(\.displayName)
        #expect(tomato.varieties == onHand)
        #expect(tomato.height == .tall)
    }

    @Test func pastSeedsAreLeftOut() {
        var g = garden
        g.seeds = g.seeds.map { var s = $0; if s.family == "lettuce" { s.status = .past }; return s }
        let fits = g.seedFits(hours: g.hours(month: 6), needs: g.sunNeeds)
        #expect(!fits.contains { $0.family == "lettuce" })
    }
}
