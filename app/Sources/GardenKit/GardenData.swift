import CryptoKit
import Foundation

public enum GardenDataError: Error, CustomStringConvertible, Equatable {
    case missing(String)
    case unsupportedContract(String)
    case checksumMismatch(String)
    case unknownFile(String)

    public var description: String {
        switch self {
        case let .missing(path): "Data file not found: \(path)"
        case let .unsupportedContract(v): "Data contract \(v) is not supported (this build reads \(Contract.supportedMajor).x)"
        case let .checksumMismatch(path): "Checksum mismatch for \(path)"
        case let .unknownFile(id): "The manifest has no file with id \(id)"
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
    public func data(at path: String) throws -> Data {
        guard let root = Bundle.module.resourceURL?.appending(path: "data") else {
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
}
