import Foundation

/// Height class a bed is planned for, or a plant grows to.
public enum HeightClass: String, Codable, Sendable, CaseIterable, Comparable {
    case short, medium, tall

    public static func < (a: Self, b: Self) -> Bool {
        allCases.firstIndex(of: a)! < allCases.firstIndex(of: b)!
    }
}

/// Growing seasons in the plan (winter is not planted).
public enum GardenSeason: String, Codable, Sendable, CaseIterable, Identifiable {
    case spring, summer, fall
    public var id: String { rawValue }

    /// The planting season a calendar month (1-12) falls in; nil for winter months.
    public init?(month: Int) {
        switch month {
        case 3...5: self = .spring
        case 6...8: self = .summer
        case 9...11: self = .fall
        default: return nil
        }
    }
}

/// planting.json: what grows in each bed, season by season.
public struct SeasonPlan: Codable, Sendable, Equatable {
    public struct Slot: Codable, Sendable, Equatable {
        public var crop: String?
        public var resting: Bool
        public var note: String?

        public init(crop: String? = nil, resting: Bool = false, note: String? = nil) {
            self.crop = crop
            self.resting = resting
            self.note = note
        }

        public static let rest = Slot(resting: true)

        enum CodingKeys: String, CodingKey { case crop, resting, note }

        public init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            crop = try c.decodeIfPresent(String.self, forKey: .crop)
            resting = try c.decodeIfPresent(Bool.self, forKey: .resting) ?? false
            note = try c.decodeIfPresent(String.self, forKey: .note)
        }

        public func encode(to encoder: Encoder) throws {
            var c = encoder.container(keyedBy: CodingKeys.self)
            try c.encodeIfPresent(crop, forKey: .crop)
            if resting { try c.encode(true, forKey: .resting) }
            try c.encodeIfPresent(note, forKey: .note)
        }

        /// Text to show: the crop, the resting note, or "Rest".
        public var label: String { crop ?? note ?? "Rest" }
    }

    public struct BedPlan: Codable, Sendable, Equatable, Identifiable {
        public let id: String
        public var height: HeightClass
        public var spring: Slot
        public var summer: Slot
        public var fall: Slot

        public init(id: String, height: HeightClass, spring: Slot, summer: Slot, fall: Slot) {
            self.id = id
            self.height = height
            self.spring = spring
            self.summer = summer
            self.fall = fall
        }

        public subscript(season: GardenSeason) -> Slot {
            get {
                switch season {
                case .spring: spring
                case .summer: summer
                case .fall: fall
                }
            }
            set {
                switch season {
                case .spring: spring = newValue
                case .summer: summer = newValue
                case .fall: fall = newValue
                }
            }
        }
    }

    public var year: Int
    public var seasons: [GardenSeason]
    public var beds: [BedPlan]

    public init(year: Int, seasons: [GardenSeason] = GardenSeason.allCases, beds: [BedPlan]) {
        self.year = year
        self.seasons = seasons
        self.beds = beds
    }

    public func bed(_ id: String) -> BedPlan? { beds.first { $0.id == id } }

    /// Read or replace one bed's plan by id (setting an unknown id does nothing).
    public subscript(bed id: String) -> BedPlan? {
        get { bed(id) }
        set {
            guard let newValue, let i = beds.firstIndex(where: { $0.id == id }) else { return }
            beds[i] = newValue
        }
    }
}

/// plants.json: a placed plant.
public struct Plant: Codable, Sendable, Equatable, Hashable, Identifiable {
    /// Stable id; set when the plant is created and kept when it is renamed.
    public let id: String
    public var name: String
    public var variety: String
    public var family: String
    public var tray: Int?
    public var height: HeightClass?
    public var seedsReady: Bool
    public var bed: String
    public var season: GardenSeason
    /// Seed library id from seeds.json (contract 1.3.0, optional).
    public var seed: String?
    public var notes: String?

    public init(id: String, name: String, variety: String = "", family: String = "", tray: Int? = nil,
                height: HeightClass? = nil, seedsReady: Bool = false, bed: String,
                season: GardenSeason, notes: String? = nil, seed: String? = nil) {
        self.id = id
        self.name = name
        self.variety = variety
        self.family = family
        self.tray = tray
        self.height = height
        self.seedsReady = seedsReady
        self.bed = bed
        self.season = season
        self.seed = seed
        self.notes = notes
    }

    enum CodingKeys: String, CodingKey {
        case id, name, variety, family, tray, height, seedsReady, bed, season, seed, notes
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encode(variety, forKey: .variety)
        try c.encode(family, forKey: .family)
        try c.encode(tray, forKey: .tray) // null when unknown: the schema requires the key
        try c.encode(height, forKey: .height)
        try c.encode(seedsReady, forKey: .seedsReady)
        try c.encode(bed, forKey: .bed)
        try c.encode(season, forKey: .season)
        if let seed, !seed.isEmpty { try c.encode(seed, forKey: .seed) }
        if let notes, !notes.isEmpty { try c.encode(notes, forKey: .notes) }
    }

    /// A lower-case slug id from name and variety that is not in `taken`.
    public static func makeID(name: String, variety: String, taken: Set<String>) -> String {
        let words = "\(name) \(variety)".lowercased()
            .folding(options: .diacriticInsensitive, locale: nil)
            .split { !$0.isLetter && !$0.isNumber }
        let base = words.isEmpty ? "plant" : words.joined(separator: "-")
        var id = base, n = 2
        while taken.contains(id) { id = "\(base)-\(n)"; n += 1 }
        return id
    }
}

/// direction.json: when in the day a bed gets its sun, for one month.
public struct SunByTimeOfDay: Codable, Sendable, Equatable {
    /// Clock-time windows matching `bins`.
    public static let windows = ["Before 10", "10–12", "12–2", "2–4", "After 4"]

    /// Sun hours per day.
    public let total: Double
    /// Hours in each of `windows`.
    public let bins: [Double]
    /// Sun-weighted mean azimuth (degrees from north) and altitude of the light.
    public let azimuth: Double
    public let altitude: Double

    enum CodingKeys: String, CodingKey {
        case total = "tot", bins, azimuth = "az", altitude = "alt"
    }
}

/// cropshade.json: hours of sun a 6 ft crop (top 7.5 ft above the ground) filling one bed takes
/// from each neighbour. Keyed by *month* (6 = June 15, 8 = August 15; scripts/sun/cropshade.js),
/// not by crop height.
public struct CropShade: Sendable, Equatable {
    /// The crop every entry describes.
    public static let cropFeet = 6

    /// month → bed holding the crop → neighbour → hours lost per day.
    public let table: [Int: [String: [String: Double]]]

    /// Months the file covers (its top-level keys), in order.
    public var months: [Int] { table.keys.sorted() }

    /// Neighbours shaded by a 6 ft crop in `bed` in `month`, worst first.
    public func losses(cropIn bed: String, month: Int) -> [(bed: String, hours: Double)] {
        (table[month]?[bed] ?? [:])
            .map { (bed: $0.key, hours: $0.value) }
            .sorted { $0.hours > $1.hours || ($0.hours == $1.hours && $0.bed < $1.bed) }
    }

    /// Hours `bed` loses in `month` when 6 ft crops stand in the given beds.
    public func loss(to bed: String, from cropBeds: some Sequence<String>, month: Int) -> Double {
        cropBeds.reduce(0) { $0 + (table[month]?[$1]?[bed] ?? 0) }
    }

    /// The neighbour a 6 ft crop in `bed` shades most in each covered month (nil for a month
    /// where no neighbour loses `atLeast` hours).
    public func worst(cropIn bed: String, atLeast: Double = 0.1) -> [(month: Int, bed: String?, hours: Double)] {
        months.map { m in
            guard let w = losses(cropIn: bed, month: m).first(where: { $0.bed != bed }), w.hours >= atLeast
            else { return (m, nil, 0) }
            return (m, w.bed, w.hours)
        }
    }
}

extension CropShade: Decodable {
    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode([String: [String: [String: Double]]].self)
        var table: [Int: [String: [String: Double]]] = [:]
        for (key, value) in raw {
            guard let month = Int(key), (1...12).contains(month) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath,
                                                        debugDescription: "Month key \(key) is not 1–12"))
            }
            table[month] = value
        }
        self.table = table
    }
}
