import Foundation
import Testing
@testable import GardenKit

/// A throwaway copy of the bundled data contract.
private func scratchCopy() throws -> URL {
    let source = try #require(BundledDataSource.root)
    let dest = FileManager.default.temporaryDirectory.appending(path: "garden-\(UUID().uuidString)")
    try FileManager.default.copyItem(at: source, to: dest)
    return dest
}

@Suite struct RepositoryTests {
    @Test func savingUnchangedDataRewritesIdenticalBytes() async throws {
        let root = try scratchCopy()
        defer { try? FileManager.default.removeItem(at: root) }
        let before = try ["plants.json", "planting.json", "manifest.json"].map { try Data(contentsOf: root.appending(path: $0)) }
        let repo = FileRepository(root: root)
        let garden = try await repo.load()
        try await repo.save(plants: garden.plants)
        try await repo.save(planting: garden.planting)
        let after = try ["plants.json", "planting.json", "manifest.json"].map { try Data(contentsOf: root.appending(path: $0)) }
        #expect(before[0] == after[0], "plants.json layout changed")
        #expect(before[1] == after[1], "planting.json layout changed")
        #expect(before[2] == after[2], "manifest.json layout changed")
    }

    @Test func editsRoundTripAndUpdateTheManifest() async throws {
        let root = try scratchCopy()
        defer { try? FileManager.default.removeItem(at: root) }
        let repo = FileRepository(root: root)
        var garden = try await repo.load()

        let id = Plant.makeID(name: "Basil", variety: "Genovese", taken: Set(garden.plants.map(\.id)))
        #expect(id == "basil-genovese")
        garden.plants.append(Plant(id: id, name: "Basil", variety: "Genovese", family: "herb",
                                   bed: "R", season: .summer, notes: "Pinch flowers"))
        garden.plants[0].tray = nil
        try await repo.save(plants: garden.plants)

        var plan = garden.planting
        plan[bed: "A5"]?[.fall] = SeasonPlan.Slot(crop: "Garlic")
        try await repo.save(planting: plan)

        // Reloading verifies every SHA-256 in the rewritten manifest.
        let reloaded = try await repo.load()
        #expect(reloaded.plants.count == garden.plants.count)
        #expect(reloaded.plants.last?.notes == "Pinch flowers")
        #expect(reloaded.plants[0].tray == nil)
        #expect(reloaded.plan(for: "A5")?.fall.crop == "Garlic")
        #expect(reloaded.problems.isEmpty)
        let text = try String(contentsOf: root.appending(path: "plants.json"), encoding: .utf8)
        #expect(text.contains("\"tray\": null"), "unknown values stay as explicit nulls")
    }

    @Test func invalidEditsAreNotSaved() async throws {
        let root = try scratchCopy()
        defer { try? FileManager.default.removeItem(at: root) }
        let repo = FileRepository(root: root)
        let garden = try await repo.load()
        let before = try Data(contentsOf: root.appending(path: "plants.json"))

        var plants = garden.plants
        plants.append(plants[0]) // duplicate id
        plants.append(Plant(id: "Bad Id", name: "", bed: "Z9", season: .spring))
        await #expect(throws: GardenDataError.self) { try await repo.save(plants: plants) }
        let problems = GardenValidator.problems(plants: plants, planting: garden.planting, bedIDs: garden.beds.map(\.id))
        #expect(problems.contains { $0.contains("share the id") })
        #expect(problems.contains { $0.contains("lower-case") })
        #expect(problems.contains { $0.contains("unknown bed Z9") })
        #expect(problems.contains { $0.contains("no name") })

        var plan = garden.planting
        plan[bed: "A1"]?[.spring] = SeasonPlan.Slot(crop: "  ")
        await #expect(throws: GardenDataError.self) { try await repo.save(planting: plan) }
        #expect(try Data(contentsOf: root.appending(path: "plants.json")) == before)
    }

    @Test func bundledDataIsReadOnly() async throws {
        let repo = BundledRepository()
        #expect(!repo.canSave)
        let garden = try await repo.load()
        await #expect(throws: GardenDataError.readOnly(repo.name)) { try await repo.save(plants: garden.plants) }
    }

    @Test func idsAreUniqueSlugs() {
        #expect(Plant.makeID(name: "Pepper", variety: "Pasilla Bajío", taken: []) == "pepper-pasilla-bajio")
        #expect(Plant.makeID(name: "Kale", variety: "", taken: ["kale"]) == "kale-2")
        #expect(Plant.makeID(name: "", variety: "", taken: []) == "plant")
    }
}
