import Foundation

/// The data contract version this build understands. Clients accept any
/// manifest with the same major version (see data/manifest.json).
public enum Contract {
    public static let supportedMajor = 1
}

/// data/manifest.json: the entry point every client reads first.
public struct Manifest: Codable, Sendable, Equatable {
    public struct Entry: Codable, Sendable, Equatable, Identifiable {
        public let id: String
        public let path: String
        public let schema: String
        public let bytes: Int
        public let sha256: String
        public let description: String
    }

    public let contractVersion: String
    public let files: [Entry]

    public var major: Int { Int(contractVersion.split(separator: ".").first ?? "") ?? -1 }

    public func entry(_ id: String) -> Entry? { files.first { $0.id == id } }
}

/// data/site.json
public struct SiteInfo: Codable, Sendable, Equatable {
    public struct Frost: Codable, Sendable, Equatable {
        public let lastSpring: String
        public let firstFall: String
    }
    public struct BedFrame: Codable, Sendable, Equatable {
        public let uBearingDegrees: Double
        public let vBearingDegrees: Double
        public let units: String
    }

    public let name: String
    public let place: String
    public let latitude: Double
    public let longitude: Double
    public let timeZone: String
    public let frost: Frost
    public let bedFrame: BedFrame
    public let months: [Int]
}

/// One entry of data/beds.json. Rectangular beds have L and W; the round bed has d.
public struct Bed: Codable, Sendable, Equatable, Identifiable {
    public enum Shape: Sendable, Equatable {
        case rectangle(length: Double, width: Double)
        case circle(diameter: Double)
    }

    public let id: String
    /// Centre in the bed frame, meters (u south-east, v north-east).
    public let u: Double
    public let v: Double
    public let shape: Shape

    enum CodingKeys: String, CodingKey { case id, u, v, L, W, d }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        u = try c.decode(Double.self, forKey: .u)
        v = try c.decode(Double.self, forKey: .v)
        if let d = try c.decodeIfPresent(Double.self, forKey: .d) {
            shape = .circle(diameter: d)
        } else {
            shape = .rectangle(length: try c.decode(Double.self, forKey: .L),
                               width: try c.decode(Double.self, forKey: .W))
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(u, forKey: .u)
        try c.encode(v, forKey: .v)
        switch shape {
        case let .rectangle(length, width):
            try c.encode(length, forKey: .L)
            try c.encode(width, forKey: .W)
        case let .circle(diameter):
            try c.encode(diameter, forKey: .d)
        }
    }
}

/// One bed's entry in data/bed_results.json: sun hours per day.
public struct BedSun: Codable, Sendable, Equatable {
    public struct Season: Codable, Sendable, Equatable {
        public let mean: Double
        public let min: Double
        public let max: Double
    }
    public let winter: Season
    public let spring: Season
    public let summer: Season
    public let fall: Season
    /// Mean sun hours per day for March through October.
    public let monthly: [Double]
}
