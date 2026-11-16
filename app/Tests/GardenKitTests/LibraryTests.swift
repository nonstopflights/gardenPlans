import Foundation
import Testing
@testable import GardenKit

/// A throwaway copy of the bundled data contract.
private func scratchCopy() throws -> URL {
    let source = try #require(BundledDataSource.root)
    let dest = FileManager.default.temporaryDirectory.appending(path: "garden-lib-\(UUID().uuidString)")
    try FileManager.default.copyItem(at: source, to: dest)
    return dest
}

@Suite struct LibraryTests {
    @Test func bundledLibraryDecodesAndValidates() throws {
        let garden = try GardenStore(source: BundledDataSource()).load()
        #expect(garden.seeds.count == 55)
        #expect(garden.journal.count == 48)
        #expect(garden.photos.count == 66)
        #expect(garden.problems.isEmpty, "\(garden.problems)")
        #expect(garden.plants.allSatisfy { $0.seed != nil }, "every planted variety links to its packet")
        #expect(garden.seed("tomato-cherokee-purple")?.family == "tomato")
        #expect(garden.journal(bed: "R").count == 2)
        let newest = garden.journal()
        #expect(zip(newest, newest.dropFirst()).allSatisfy { $0.date >= $1.date })
        #expect(Set(garden.seeds.map(\.status)) == [.current, .want, .past])
    }

    @Test func dayChecksRealCalendarDates() {
        #expect(GardenValidator.isDay("2026-04-04"))
        #expect(GardenValidator.isDay("2028-02-29"))
        #expect(!GardenValidator.isDay("2026-02-30"))
        #expect(!GardenValidator.isDay("2026-13-01"))
        #expect(!GardenValidator.isDay("2026-4-4"))
        #expect(!GardenValidator.isDay("26-04-04xx"))
    }

    @Test func validatorReportsBrokenLibraryData() throws {
        let garden = try GardenStore(source: BundledDataSource()).load()
        var seeds = garden.seeds
        seeds.append(seeds[0])
        seeds.append(Seed(id: "Bad Seed", name: " "))
        let journal = [
            JournalEntry(id: "j1", date: "2026-02-30", bed: "Z9", plant: "nope", seed: "missing",
                         text: "  ", photos: ["no-photo"]),
        ]
        let photos = [Photo(id: "p1", file: "../escape.jpg", takenOn: "2026-04-01", bed: "Q1", seed: "ghost")]
        var plants = garden.plants
        plants[0].seed = "not-a-seed"
        let found = GardenValidator.problems(seeds: seeds, journal: journal, photos: photos,
                                             plants: plants, bedIDs: garden.beds.map(\.id))
        for needle in ["Two seeds share the id", "lower-case", "has no name", "is not YYYY-MM-DD",
                       "unknown bed Z9", "unknown plant nope", "unknown seed missing", "unknown photo no-photo",
                       "has no text", "plain file name", "unknown bed Q1", "unknown seed ghost",
                       "points to unknown seed not-a-seed"] {
            #expect(found.contains { $0.contains(needle) }, "missing: \(needle)")
        }
    }

    @Test func savingUnchangedLibraryRewritesIdenticalBytes() async throws {
        let root = try scratchCopy()
        defer { try? FileManager.default.removeItem(at: root) }
        let names = ["seeds.json", "journal.json", "photos.json", "plants.json", "manifest.json"]
        let before = try names.map { try Data(contentsOf: root.appending(path: $0)) }
        let repo = FileRepository(root: root)
        let garden = try await repo.load()
        try await repo.save(seeds: garden.seeds)
        try await repo.save(journal: garden.journal)
        try await repo.save(photos: garden.photos)
        try await repo.save(plants: garden.plants)
        let after = try names.map { try Data(contentsOf: root.appending(path: $0)) }
        for (i, name) in names.enumerated() { #expect(before[i] == after[i], "\(name) layout changed") }
    }

    @Test func libraryEditsRoundTrip() async throws {
        let root = try scratchCopy()
        defer { try? FileManager.default.removeItem(at: root) }
        let repo = FileRepository(root: root)
        var garden = try await repo.load()

        let seedID = Seed.makeID(name: "Basil", variety: "Genovese", taken: Set(garden.seeds.map(\.id)))
        garden.seeds.append(Seed(id: seedID, name: "Basil", variety: "Genovese", family: "herb",
                                 height: .short, status: .want, notes: "Buy in March"))
        try await repo.save(seeds: garden.seeds)
        garden.photos.append(Photo(id: "2026-06-01-basil", file: "2026-06-01-basil.jpg", takenOn: "2026-06-01",
                                   bed: "R", seed: seedID, caption: "First leaves"))
        try await repo.save(photos: garden.photos)
        garden.journal.append(JournalEntry(id: "2026-06-01-basil", date: "2026-06-01", bed: "R", seed: seedID,
                                           text: "Basil up", photos: ["2026-06-01-basil"]))
        try await repo.save(journal: garden.journal)

        let reloaded = try await repo.load()
        #expect(reloaded.seed(seedID)?.status == .want)
        #expect(reloaded.photo("2026-06-01-basil")?.caption == "First leaves")
        #expect(reloaded.journal(bed: "R").first?.text == "Basil up")
        #expect(reloaded.problems.isEmpty, "\(reloaded.problems)")
        #expect(repo.photosFolder.lastPathComponent == "photos")
    }

    @Test func invalidLibraryEditsAreNotSaved() async throws {
        let root = try scratchCopy()
        defer { try? FileManager.default.removeItem(at: root) }
        let repo = FileRepository(root: root)
        let garden = try await repo.load()
        let names = ["seeds.json", "journal.json", "photos.json", "plants.json"]
        let before = try names.map { try Data(contentsOf: root.appending(path: $0)) }

        await #expect(throws: GardenDataError.self) { try await repo.save(seeds: garden.seeds + [garden.seeds[0]]) }
        // Dropping a seed that plants still point to is refused too.
        let used = try #require(garden.plants.first?.seed)
        await #expect(throws: GardenDataError.self) { try await repo.save(seeds: garden.seeds.filter { $0.id != used }) }
        await #expect(throws: GardenDataError.self) {
            try await repo.save(journal: garden.journal + [JournalEntry(id: "x", date: "2026-02-30", text: "hi")])
        }
        await #expect(throws: GardenDataError.self) {
            try await repo.save(photos: garden.photos + [Photo(id: "x", file: "a/b.jpg", takenOn: "2026-01-01")])
        }
        var plants = garden.plants
        plants[0].seed = "not-a-seed"
        await #expect(throws: GardenDataError.self) { try await repo.save(plants: plants) }

        let after = try names.map { try Data(contentsOf: root.appending(path: $0)) }
        #expect(before == after)
    }

    @Test func olderManifestLoadsEmptyAndGainsEntriesOnSave() async throws {
        let root = try scratchCopy()
        defer { try? FileManager.default.removeItem(at: root) }
        let manifestURL = root.appending(path: "manifest.json")
        var manifest = try #require(JSONSerialization.jsonObject(with: Data(contentsOf: manifestURL)) as? [String: Any])
        let files = try #require(manifest["files"] as? [[String: Any]])
        manifest["files"] = files.filter { !["seeds", "journal", "photos"].contains($0["id"] as? String) }
        try JSONSerialization.data(withJSONObject: manifest).write(to: manifestURL)
        var plants = try await FileRepository(root: root).load().plants
        for i in plants.indices { plants[i].seed = nil }
        // Plants still carry seed ids in the file, so strip them the way a 1.2.0 folder would look.
        let repo = FileRepository(root: root)
        try await repo.save(plants: plants)

        let old = try await repo.load()
        #expect(old.seeds.isEmpty && old.journal.isEmpty && old.photos.isEmpty)

        try await repo.save(seeds: [Seed(id: "dill", name: "Dill", family: "herb")])
        let reloaded = try await repo.load()
        #expect(reloaded.seeds.map(\.id) == ["dill"])
        let text = try String(contentsOf: manifestURL, encoding: .utf8)
        #expect(text.contains("\"seeds.json\""))
    }
}
