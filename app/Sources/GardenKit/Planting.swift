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
        public let crop: String?
        public let resting: Bool
        public let note: String?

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
        public let height: HeightClass
        public let spring: Slot
        public let summer: Slot
        public let fall: Slot

        public subscript(season: GardenSeason) -> Slot {
            switch season {
            case .spring: spring
            case .summer: summer
            case .fall: fall
            }
        }
    }

    public let year: Int
    public let seasons: [GardenSeason]
    public let beds: [BedPlan]

    public func bed(_ id: String) -> BedPlan? { beds.first { $0.id == id } }
}

/// plants.json: a placed plant.
public struct Plant: Codable, Sendable, Equatable, Identifiable {
    public let id: String
    public let name: String
    public let variety: String
    public let family: String
    public let tray: Int?
    public let height: HeightClass?
    public let seedsReady: Bool
    public let bed: String
    public let season: GardenSeason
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

/// cropshade.json: hours of June sun a tall crop in one bed takes from each neighbour.
public struct CropShade: Sendable, Equatable {
    /// heightFeet → bed holding the crop → neighbour → hours lost per day.
    public let table: [Int: [String: [String: Double]]]

    public var heights: [Int] { table.keys.sorted() }

    /// Neighbours shaded by a crop of `feet` in `bed`, worst first.
    public func losses(cropIn bed: String, feet: Int) -> [(bed: String, hours: Double)] {
        (table[feet]?[bed] ?? [:])
            .map { (bed: $0.key, hours: $0.value) }
            .sorted { $0.hours > $1.hours }
    }

    /// Hours `bed` loses when crops of `feet` stand in the given beds.
    public func loss(to bed: String, from cropBeds: some Sequence<String>, feet: Int) -> Double {
        cropBeds.reduce(0) { $0 + (table[feet]?[$1]?[bed] ?? 0) }
    }
}

extension CropShade: Decodable {
    public init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode([String: [String: [String: Double]]].self)
        var table: [Int: [String: [String: Double]]] = [:]
        for (key, value) in raw {
            guard let feet = Int(key) else {
                throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath,
                                                        debugDescription: "Height key \(key) is not a number"))
            }
            table[feet] = value
        }
        self.table = table
    }
}
