import Foundation

// Contract 1.3.0 library files: seeds.json, journal.json and photos.json (S3 to S5).
// All three are optional in the manifest, so a 1.2.0 data folder loads with them empty.

/// Seed library status, matching the Garden Planner's own filters.
public enum SeedStatus: String, Codable, Sendable, CaseIterable, Identifiable {
    /// Seeds on hand.
    case current
    /// To buy.
    case want
    /// Used up or dropped.
    case past
    public var id: String { rawValue }
}

/// seeds.json: one packet in the seed library.
public struct Seed: Codable, Sendable, Equatable, Hashable, Identifiable {
    public let id: String
    public var name: String
    public var variety: String
    public var family: String
    public var height: HeightClass?
    public var status: SeedStatus
    public var notes: String?

    public init(id: String, name: String, variety: String = "", family: String = "",
                height: HeightClass? = nil, status: SeedStatus = .current, notes: String? = nil) {
        self.id = id
        self.name = name
        self.variety = variety
        self.family = family
        self.height = height
        self.status = status
        self.notes = notes
    }

    enum CodingKeys: String, CodingKey { case id, name, variety, family, height, status, notes }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encode(variety, forKey: .variety)
        try c.encode(family, forKey: .family)
        try c.encodeIfPresent(height, forKey: .height)
        try c.encode(status, forKey: .status)
        if let notes, !notes.isEmpty { try c.encode(notes, forKey: .notes) }
    }

    /// A lower-case slug id from name and variety that is not in `taken`.
    public static func makeID(name: String, variety: String, taken: Set<String>) -> String {
        Plant.makeID(name: name, variety: variety, taken: taken)
    }
}

/// journal.json: one dated entry.
public struct JournalEntry: Codable, Sendable, Equatable, Hashable, Identifiable {
    public let id: String
    /// YYYY-MM-DD.
    public var date: String
    public var bed: String?
    public var plant: String?
    public var seed: String?
    public var text: String
    /// Photo ids from photos.json.
    public var photos: [String]?

    public init(id: String, date: String, bed: String? = nil, plant: String? = nil, seed: String? = nil,
                text: String, photos: [String]? = nil) {
        self.id = id
        self.date = date
        self.bed = bed
        self.plant = plant
        self.seed = seed
        self.text = text
        self.photos = photos
    }

    enum CodingKeys: String, CodingKey { case id, date, bed, plant, seed, text, photos }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(date, forKey: .date)
        try c.encodeIfPresent(bed, forKey: .bed)
        try c.encodeIfPresent(plant, forKey: .plant)
        try c.encodeIfPresent(seed, forKey: .seed)
        try c.encode(text, forKey: .text)
        if let photos, !photos.isEmpty { try c.encode(photos, forKey: .photos) }
    }
}

/// photos.json: one photo. The file itself lives in `media/photos/` beside `data/`.
public struct Photo: Codable, Sendable, Equatable, Hashable, Identifiable {
    public let id: String
    /// File name inside media/photos/.
    public var file: String
    /// YYYY-MM-DD.
    public var takenOn: String
    public var bed: String?
    public var seed: String?
    public var caption: String?
    /// Web address a catalog picture came from.
    public var source: String?

    public init(id: String, file: String, takenOn: String, bed: String? = nil, seed: String? = nil,
                caption: String? = nil, source: String? = nil) {
        self.id = id
        self.file = file
        self.takenOn = takenOn
        self.bed = bed
        self.seed = seed
        self.caption = caption
        self.source = source
    }

    enum CodingKeys: String, CodingKey { case id, file, takenOn, bed, seed, caption, source }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(file, forKey: .file)
        try c.encode(takenOn, forKey: .takenOn)
        try c.encodeIfPresent(bed, forKey: .bed)
        try c.encodeIfPresent(seed, forKey: .seed)
        if let caption, !caption.isEmpty { try c.encode(caption, forKey: .caption) }
        if let source, !source.isEmpty { try c.encode(source, forKey: .source) }
    }

    /// The image file under a media/photos folder.
    public func url(in photosFolder: URL) -> URL { photosFolder.appending(path: file) }
}

/// Where photo files live for a data folder: `media/photos/` beside `data/`.
public enum MediaFolder {
    public static func photos(forDataRoot root: URL) -> URL {
        root.deletingLastPathComponent().appending(path: "media/photos", directoryHint: .isDirectory)
    }
}

extension GardenStore {
    /// seeds.json; empty when the manifest predates contract 1.3.0.
    public func seeds() throws -> [Seed] {
        guard manifest.entry("seeds") != nil else { return [] }
        return try decode([Seed].self, id: "seeds")
    }

    /// journal.json; empty when the manifest predates contract 1.3.0.
    public func journal() throws -> [JournalEntry] {
        guard manifest.entry("journal") != nil else { return [] }
        return try decode([JournalEntry].self, id: "journal")
    }

    /// photos.json; empty when the manifest predates contract 1.3.0.
    public func photos() throws -> [Photo] {
        guard manifest.entry("photos") != nil else { return [] }
        return try decode([Photo].self, id: "photos")
    }
}

extension Garden {
    public func seed(_ id: String) -> Seed? { seeds.first { $0.id == id } }
    public func photo(_ id: String) -> Photo? { photos.first { $0.id == id } }
    /// Journal entries newest first, optionally for one bed.
    public func journal(bed: String? = nil) -> [JournalEntry] {
        journal.filter { bed == nil || $0.bed == bed }
            .sorted { ($0.date, $0.id) > ($1.date, $1.id) }
    }
}

// MARK: - Validation

extension GardenValidator {
    /// Rules for the library files: ids unique slugs, references exist, dates are
    /// real YYYY-MM-DD days. `plants` is checked for its optional seed ids.
    public static func problems(seeds: [Seed], journal: [JournalEntry], photos: [Photo],
                                plants: [Plant], bedIDs: [String]) -> [String] {
        var found: [String] = []
        let beds = Set(bedIDs)
        let plantIDs = Set(plants.map(\.id))
        let seedIDs = Set(seeds.map(\.id))
        let photoIDs = Set(photos.map(\.id))

        func checkID(_ id: String, kind: String, seen: inout Set<String>) {
            if !isSlug(id) { found.append("\(kind) id \"\(id)\" must be lower-case letters, digits and dashes") }
            if !seen.insert(id).inserted { found.append("Two \(kind.lowercased())s share the id \(id)") }
        }

        var seen = Set<String>()
        for seed in seeds {
            checkID(seed.id, kind: "Seed", seen: &seen)
            if seed.name.trimmingCharacters(in: .whitespaces).isEmpty { found.append("A seed (\(seed.id)) has no name") }
        }
        found += seedProblems(plants: plants, seeds: seeds)

        seen = []
        for entry in journal {
            checkID(entry.id, kind: "Journal entry", seen: &seen)
            if !isDay(entry.date) { found.append("Journal entry \(entry.id): date \"\(entry.date)\" is not YYYY-MM-DD") }
            if let bed = entry.bed, !beds.contains(bed) { found.append("Journal entry \(entry.id) is in unknown bed \(bed)") }
            if let plant = entry.plant, !plantIDs.contains(plant) { found.append("Journal entry \(entry.id) points to unknown plant \(plant)") }
            if let seed = entry.seed, !seedIDs.contains(seed) { found.append("Journal entry \(entry.id) points to unknown seed \(seed)") }
            for photo in entry.photos ?? [] where !photoIDs.contains(photo) {
                found.append("Journal entry \(entry.id) points to unknown photo \(photo)")
            }
            if entry.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { found.append("Journal entry \(entry.id) has no text") }
        }

        seen = []
        for photo in photos {
            checkID(photo.id, kind: "Photo", seen: &seen)
            if photo.file.isEmpty || photo.file.contains("/") || photo.file.contains("\\") || photo.file.hasPrefix(".") {
                found.append("Photo \(photo.id): file must be a plain file name inside media/photos/")
            }
            if !isDay(photo.takenOn) { found.append("Photo \(photo.id): date \"\(photo.takenOn)\" is not YYYY-MM-DD") }
            if let bed = photo.bed, !beds.contains(bed) { found.append("Photo \(photo.id) is in unknown bed \(bed)") }
            if let seed = photo.seed, !seedIDs.contains(seed) { found.append("Photo \(photo.id) points to unknown seed \(seed)") }
        }
        return found
    }

    public static func check(seeds: [Seed], journal: [JournalEntry], photos: [Photo],
                             plants: [Plant], bedIDs: [String]) throws {
        let found = problems(seeds: seeds, journal: journal, photos: photos, plants: plants, bedIDs: bedIDs)
        if !found.isEmpty { throw GardenDataError.invalid(found) }
    }

    /// Plants whose optional seed id is not in the seed library.
    public static func seedProblems(plants: [Plant], seeds: [Seed]) -> [String] {
        let seedIDs = Set(seeds.map(\.id))
        return plants.compactMap { plant in
            guard let seed = plant.seed, !seedIDs.contains(seed) else { return nil }
            return "Plant \(plant.id) points to unknown seed \(seed)"
        }
    }

    static func isSlug(_ id: String) -> Bool {
        !id.isEmpty && !id.contains { !("a"..."z").contains($0) && !("0"..."9").contains($0) && $0 != "-" }
    }

    /// A real calendar day written as YYYY-MM-DD.
    public static func isDay(_ text: String) -> Bool {
        let parts = text.split(separator: "-", omittingEmptySubsequences: false)
        guard text.count == 10, parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              parts.allSatisfy({ $0.allSatisfy(\.isASCII) && $0.allSatisfy(\.isNumber) }),
              let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]) else { return false }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let components = DateComponents(year: y, month: m, day: d)
        guard let date = calendar.date(from: components) else { return false }
        let back = calendar.dateComponents([.year, .month, .day], from: date)
        return back.year == y && back.month == m && back.day == d
    }
}
