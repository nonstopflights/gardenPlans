import Foundation
import Testing
@testable import GardenKit

/// Live checks against the PostgREST server. They run only when GARDEN_API_TOKEN is set,
/// and put the server's data back the way they found it.
@Suite(.enabled(if: ProcessInfo.processInfo.environment["GARDEN_API_TOKEN"] != nil), .serialized)
struct PostgRESTTests {
    let repo = PostgRESTRepository.configured()!

    @Test func editsRoundTripThroughTheServer() async throws {
        let original = try await repo.load()
        #expect(!original.plants.isEmpty)
        #expect(original.problems.isEmpty)

        var plants = original.plants
        plants[0].notes = "API test \(UUID().uuidString.prefix(8))"
        var plan = original.planting
        let firstBed = try #require(plan.beds.first?.id)
        plan[bed: firstBed]?[.fall] = SeasonPlan.Slot(resting: true, note: "API test")

        do {
            try await repo.save(plants: plants)
            try await repo.save(planting: plan)
            let reloaded = try await repo.load()
            #expect(reloaded.plants == plants)
            #expect(reloaded.planting == plan)
        }
        // Restore, even after a failed expectation above.
        try await repo.save(plants: original.plants)
        try await repo.save(planting: original.planting)
        let restored = try await repo.load()
        #expect(restored.plants == original.plants)
        #expect(restored.planting == original.planting)
    }

    @Test func invalidEditsAreRefusedBeforeReachingTheServer() async throws {
        let garden = try await repo.load()
        var plants = garden.plants
        plants.append(Plant(id: "Bad Id", name: "", bed: "Z9", season: .spring))
        await #expect(throws: GardenDataError.self) { try await repo.save(plants: plants) }
        #expect(try await repo.load().plants == garden.plants)
    }

    @Test func aBadTokenIsReportedAsAServerError() async throws {
        let bad = PostgRESTRepository(baseURL: repo.baseURL, token: "not-a-token")
        do {
            _ = try await bad.load()
            Issue.record("expected a server error")
        } catch let GardenDataError.server(code, _) {
            #expect(code == 401)
        }
    }
}
