import CryptoKit
import Foundation

public enum GardenDataError: Error, CustomStringConvertible, Equatable {
    case missing(String)
    case unsupportedContract(String)
    case checksumMismatch(String)
    case unknownFile(String)
    case invalid([String])
    case readOnly(String)
    /// A server refused or failed a request: status code (0 = no response) and message.
    case server(Int, String)

    public var description: String {
        switch self {
        case let .missing(path): "Data file not found: \(path)"
        case let .unsupportedContract(v): "Data contract \(v) is not supported (this build reads \(Contract.supportedMajor).x)"
        case let .checksumMismatch(path): "Checksum mismatch for \(path)"
        case let .unknownFile(id): "The manifest has no file with id \(id)"
        case let .invalid(problems): "Not saved: " + problems.joined(separator: "; ")
        case let .readOnly(name): "\(name) is read-only"
        case let .server(0, message): "Server unreachable: \(message)"
        case let .server(code, message): "Server error \(code): \(message)"
        }
    }
}

/// Where the data contract lives. Bundled resources today; a directory on disk
/// for development; an HTTP source can be added later for the iOS or web app.
public protocol GardenDataSource: Sendable {
    func data(at path: String) throws -> Data
}

/// Reads the copy of /data bundled into GardenKit by scripts/app/sync_data.sh.
public struct BundledDataSource: GardenDataSource {
    public init() {}
    /// The bundled data folder.
    public static var root: URL? { Bundle.module.resourceURL?.appending(path: "data") }
    public func data(at path: String) throws -> Data {
        guard let root = Self.root else {
            throw GardenDataError.missing(path)
        }
        return try DirectoryDataSource(root: root).data(at: path)
    }
}

/// Reads a data directory on disk, such as the repo's /data.
public struct DirectoryDataSource: GardenDataSource {
    public let root: URL
    public init(root: URL) { self.root = root }
    public func data(at path: String) throws -> Data {
        let url = root.appending(path: path)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw GardenDataError.missing(path)
        }
        return try Data(contentsOf: url)
    }
}

/// Loads the manifest, checks its version, and decodes files by id with
/// their SHA-256 verified against the manifest.
public struct GardenStore: Sendable {
    public let source: any GardenDataSource
    public let manifest: Manifest

    public init(source: any GardenDataSource = BundledDataSource()) throws {
        self.source = source
        manifest = try JSONDecoder().decode(Manifest.self, from: source.data(at: "manifest.json"))
        guard manifest.major == Contract.supportedMajor else {
            throw GardenDataError.unsupportedContract(manifest.contractVersion)
        }
    }

    public func raw(_ id: String) throws -> Data {
        guard let entry = manifest.entry(id) else { throw GardenDataError.unknownFile(id) }
        let data = try source.data(at: entry.path)
        let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        guard digest == entry.sha256 else { throw GardenDataError.checksumMismatch(entry.path) }
        return data
    }

    public func decode<T: Decodable>(_ type: T.Type, id: String) throws -> T {
        try JSONDecoder().decode(T.self, from: raw(id))
    }

    public func site() throws -> SiteInfo { try decode(SiteInfo.self, id: "site") }
    public func beds() throws -> [Bed] { try decode([Bed].self, id: "beds") }
    public func sunHours() throws -> [String: BedSun] { try decode([String: BedSun].self, id: "sunHours") }
    /// bed → calendar month → when the sun arrives.
    public func sunByTimeOfDay() throws -> [String: [Int: SunByTimeOfDay]] {
        try decode([String: [String: SunByTimeOfDay]].self, id: "sunByTimeOfDay").mapValues { months in
            Dictionary(uniqueKeysWithValues: months.compactMap { key, value in Int(key).map { ($0, value) } })
        }
    }
    public func cropShade() throws -> CropShade { try decode(CropShade.self, id: "cropShade") }
    public func planting() throws -> SeasonPlan { try decode(SeasonPlan.self, id: "planting") }
    public func plants() throws -> [Plant] { try decode([Plant].self, id: "plants") }

    /// Everything the flat screens need, loaded and checked in one go.
    public func load() throws -> Garden {
        try Garden(site: site(), beds: beds(), sun: sunHours(), sunByTimeOfDay: sunByTimeOfDay(),
                   cropShade: cropShade(), planting: planting(), plants: plants(),
                   sunNeeds: sunNeeds(), seeds: seeds(), journal: journal(), photos: photos(),
                   contractVersion: manifest.contractVersion)
    }
}

/// The loaded garden: read-only data plus lookups shared by every client.
public struct Garden: Sendable {
    public let site: SiteInfo
    /// Beds in natural order (A1, A2 … A6, B1 … B6, R).
    public let beds: [Bed]
    public let sun: [String: BedSun]
    public let sunByTimeOfDay: [String: [Int: SunByTimeOfDay]]
    public let cropShade: CropShade
    public var planting: SeasonPlan
    public var plants: [Plant]
    /// Crop family → hours of sun it needs (empty before contract 1.3.0).
    public let sunNeeds: [String: SunNeed]
    /// Seed library, journal and photo index (empty before contract 1.3.0).
    public var seeds: [Seed]
    public var journal: [JournalEntry]
    public var photos: [Photo]
    public let contractVersion: String

    public init(site: SiteInfo, beds: [Bed], sun: [String: BedSun],
                sunByTimeOfDay: [String: [Int: SunByTimeOfDay]], cropShade: CropShade,
                planting: SeasonPlan, plants: [Plant], sunNeeds: [String: SunNeed] = [:],
                seeds: [Seed] = [], journal: [JournalEntry] = [], photos: [Photo] = [], contractVersion: String) {
        self.site = site
        self.beds = beds.sorted { $0.id.localizedStandardCompare($1.id) == .orderedAscending }
        self.sun = sun
        self.sunByTimeOfDay = sunByTimeOfDay
        self.cropShade = cropShade
        self.planting = planting
        self.plants = plants
        self.sunNeeds = sunNeeds
        self.seeds = seeds
        self.journal = journal
        self.photos = photos
        self.contractVersion = contractVersion
    }

    /// Calendar months the sun results cover (March–October).
    public var months: [Int] { site.months }

    /// Sun hours per day for a bed in a calendar month.
    public func hours(_ bed: String, month: Int) -> Double? {
        guard let i = months.firstIndex(of: month), let monthly = sun[bed]?.monthly, i < monthly.count else { return nil }
        return monthly[i]
    }

    public func plants(in bed: String) -> [Plant] { plants.filter { $0.bed == bed } }
    public func plan(for bed: String) -> SeasonPlan.BedPlan? { planting.bed(bed) }

    /// Data problems a client should surface: beds missing from a file, or invalid edits.
    public var problems: [String] {
        var found: [String] = []
        for id in beds.map(\.id) {
            if sun[id] == nil { found.append("No sun hours for \(id)") }
            if sunByTimeOfDay[id] == nil { found.append("No time-of-day split for \(id)") }
        }
        return found + GardenValidator.problems(plants: plants, planting: planting, bedIDs: beds.map(\.id))
            + GardenValidator.problems(seeds: seeds, journal: journal, photos: photos, plants: plants, bedIDs: beds.map(\.id))
    }
}
