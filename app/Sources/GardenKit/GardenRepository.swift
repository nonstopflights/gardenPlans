import CryptoKit
import Foundation

/// Where the garden is loaded from and where edits are saved.
///
/// The app talks only to this protocol, so the storage behind it can change without
/// touching any screen: `FileRepository` writes the JSON data contract today; a
/// CloudKit (SwiftData) or Supabase repository can conform later and be passed in instead.
public protocol GardenRepository: Sendable {
    /// Shown in the UI, e.g. "data/ folder" or "iCloud".
    var name: String { get }
    /// False for sources that cannot take edits, such as the bundled copy.
    var canSave: Bool { get }
    func load() async throws -> Garden
    func save(plants: [Plant]) async throws
    func save(planting: SeasonPlan) async throws
    /// Library files (contract 1.3.0). Default implementations refuse, so older
    /// conformers keep compiling.
    func save(seeds: [Seed]) async throws
    func save(journal: [JournalEntry]) async throws
    func save(photos: [Photo]) async throws
}

extension GardenRepository {
    public func save(seeds: [Seed]) async throws { throw GardenDataError.readOnly(name) }
    public func save(journal: [JournalEntry]) async throws { throw GardenDataError.readOnly(name) }
    public func save(photos: [Photo]) async throws { throw GardenDataError.readOnly(name) }
}

/// The copy of the contract bundled into the app. Read-only.
public struct BundledRepository: GardenRepository {
    public init() {}
    public var name: String { "Bundled data" }
    public var canSave: Bool { false }
    public func load() async throws -> Garden { try GardenStore(source: BundledDataSource()).load() }
    public func save(plants: [Plant]) async throws { throw GardenDataError.readOnly(name) }
    public func save(planting: SeasonPlan) async throws { throw GardenDataError.readOnly(name) }
}

/// A data-contract folder on disk (the repo's /data in development). Saves keep the
/// contract format, so git is the edit history and other clients read the same files:
/// the file is validated, written atomically, and its manifest entry (bytes, SHA-256)
/// is updated.
public actor FileRepository: GardenRepository {
    public nonisolated let root: URL
    public init(root: URL) { self.root = root }

    public nonisolated var name: String { "\(root.lastPathComponent)/ folder" }
    public nonisolated var canSave: Bool { FileManager.default.isWritableFile(atPath: root.path) }

    public func load() async throws -> Garden {
        try GardenStore(source: DirectoryDataSource(root: root)).load()
    }

    public func save(plants: [Plant]) async throws {
        let garden = try await load()
        try GardenValidator.check(plants: plants, planting: garden.planting, bedIDs: garden.beds.map(\.id))
        let seedProblems = GardenValidator.seedProblems(plants: plants, seeds: garden.seeds)
        if !seedProblems.isEmpty { throw GardenDataError.invalid(seedProblems) }
        try write(ContractJSON.format(JSONEncoder.contract.encode(plants), expandDepth: 1), id: "plants")
    }

    public func save(planting: SeasonPlan) async throws {
        let garden = try await load()
        try GardenValidator.check(plants: garden.plants, planting: planting, bedIDs: garden.beds.map(\.id))
        try write(ContractJSON.format(JSONEncoder.contract.encode(planting), expandDepth: 2), id: "planting")
    }

    /// The folder photo files live in: `media/photos/` beside this data folder.
    public nonisolated var photosFolder: URL { MediaFolder.photos(forDataRoot: root) }

    public func save(seeds: [Seed]) async throws {
        let garden = try await load()
        try GardenValidator.check(seeds: seeds, journal: garden.journal, photos: garden.photos,
                                  plants: garden.plants, bedIDs: garden.beds.map(\.id))
        try write(ContractJSON.format(JSONEncoder.contract.encode(seeds), expandDepth: 1), id: "seeds")
    }

    public func save(journal: [JournalEntry]) async throws {
        let garden = try await load()
        try GardenValidator.check(seeds: garden.seeds, journal: journal, photos: garden.photos,
                                  plants: garden.plants, bedIDs: garden.beds.map(\.id))
        try write(ContractJSON.format(JSONEncoder.contract.encode(journal), expandDepth: 1), id: "journal")
    }

    /// Saves the photo index only; copying image files into `photosFolder` is the caller's job.
    public func save(photos: [Photo]) async throws {
        let garden = try await load()
        try GardenValidator.check(seeds: garden.seeds, journal: garden.journal, photos: photos,
                                  plants: garden.plants, bedIDs: garden.beds.map(\.id))
        try write(ContractJSON.format(JSONEncoder.contract.encode(photos), expandDepth: 1), id: "photos")
    }

    /// Manifest entries for the optional 1.3.0 files, added on first save to an older folder.
    private static let optionalEntries: [String: (path: String, description: String)] = [
        "seeds": ("seeds.json", "Seed library: seeds on hand, wanted or used up (optional, contract 1.3.0)."),
        "journal": ("journal.json", "Dated garden journal entries (optional, contract 1.3.0)."),
        "photos": ("photos.json", "Photo index; the files live in media/photos/, outside the manifest (optional, contract 1.3.0)."),
    ]

    /// Writes one contract file and updates its manifest entry, keeping every other
    /// manifest key (and its exact text) as it was.
    private func write(_ data: Data, id: String) throws {
        let manifestURL = root.appending(path: "manifest.json")
        var manifest = try ContractJSON.parse(Data(contentsOf: manifestURL))
        guard case var .object(top) = manifest,
              let filesIndex = top.firstIndex(where: { $0.key == "files" }),
              case var .array(files) = top[filesIndex].value
        else { throw GardenDataError.unknownFile(id) }
        if !files.contains(where: { $0["id"] == .string(id) }), let extra = Self.optionalEntries[id] {
            let schema = "schema/" + extra.path.replacingOccurrences(of: ".json", with: ".schema.json")
            files.append(.object([
                .init(key: "id", value: .string(id)), .init(key: "path", value: .string(extra.path)),
                .init(key: "schema", value: .string(schema)), .init(key: "bytes", value: .number("0")),
                .init(key: "sha256", value: .string("")), .init(key: "description", value: .string(extra.description)),
            ]))
        }
        guard let entryIndex = files.firstIndex(where: { $0["id"] == .string(id) }),
              case var .object(entry) = files[entryIndex],
              let path = files[entryIndex]["path"]?.stringValue
        else { throw GardenDataError.unknownFile(id) }

        let digest = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        entry.set("bytes", .number(String(data.count)))
        entry.set("sha256", .string(digest))
        files[entryIndex] = .object(entry)
        top[filesIndex].value = .array(files)
        manifest = .object(top)

        try data.write(to: root.appending(path: path), options: .atomic)
        try ContractJSON.format(manifest, expandDepth: .max).write(to: manifestURL, options: .atomic)
    }
}

extension JSONEncoder {
    /// Keys in declaration order, UTF-8 and slashes unescaped; ContractJSON adds the layout.
    static var contract: JSONEncoder {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        return encoder
    }
}

// MARK: - Validation

/// The rules a save must pass; the same rules as the JSON Schemas plus cross-file checks.
public enum GardenValidator {
    public static func problems(plants: [Plant], planting: SeasonPlan, bedIDs: [String]) -> [String] {
        var found: [String] = []
        let beds = Set(bedIDs)
        var seen = Set<String>()
        for plant in plants {
            let label = plant.variety.isEmpty ? plant.name : "\(plant.name) \(plant.variety)"
            if plant.id.isEmpty || plant.id.contains(where: { !("a"..."z").contains($0) && !("0"..."9").contains($0) && $0 != "-" }) {
                found.append("Plant id \"\(plant.id)\" must be lower-case letters, digits and dashes")
            }
            if !seen.insert(plant.id).inserted { found.append("Two plants share the id \(plant.id)") }
            if plant.name.trimmingCharacters(in: .whitespaces).isEmpty { found.append("A plant (\(plant.id)) has no name") }
            if let tray = plant.tray, tray < 1 { found.append("\(label): tray must be 1 or more") }
            if !beds.contains(plant.bed) { found.append("\(label) is in unknown bed \(plant.bed)") }
        }
        var planned = Set<String>()
        for bed in planting.beds {
            if !beds.contains(bed.id) { found.append("The season plan has unknown bed \(bed.id)") }
            if !planned.insert(bed.id).inserted { found.append("The season plan lists \(bed.id) twice") }
            for season in GardenSeason.allCases {
                let slot = bed[season]
                let crop = slot.crop?.trimmingCharacters(in: .whitespaces) ?? ""
                if crop.isEmpty && !slot.resting {
                    found.append("\(bed.id) \(season.rawValue): give a crop or mark it resting")
                }
            }
        }
        for id in bedIDs where !planned.contains(id) { found.append("No season plan for \(id)") }
        return found
    }

    public static func check(plants: [Plant], planting: SeasonPlan, bedIDs: [String]) throws {
        let found = problems(plants: plants, planting: planting, bedIDs: bedIDs)
        if !found.isEmpty { throw GardenDataError.invalid(found) }
    }
}

// MARK: - Contract JSON layout

/// Reads and writes JSON keeping key order and literal text, laid out like the files in
/// /data: containers expanded with two-space indents down to `expandDepth`, deeper ones
/// (and arrays of plain values) on one line with ", " and ": " separators.
enum ContractJSON: Equatable {
    indirect case object([Member])
    indirect case array([ContractJSON])
    /// Raw literal text, quotes and escapes included.
    case literal(String)

    struct Member: Equatable { var key: String; var value: ContractJSON }

    static func string(_ s: String) -> ContractJSON {
        let data = (try? JSONEncoder.contract.encode(s)) ?? Data("\"\"".utf8)
        return .literal(String(decoding: data, as: UTF8.self))
    }
    static func number(_ text: String) -> ContractJSON { .literal(text) }

    subscript(key: String) -> ContractJSON? {
        guard case let .object(members) = self else { return nil }
        return members.first { $0.key == key }?.value
    }

    // MARK: Parse

    static func parse(_ data: Data) throws -> ContractJSON {
        var parser = Parser(bytes: Array(data))
        let value = try parser.value()
        parser.skipSpace()
        guard parser.i == parser.bytes.count else { throw parser.error() }
        return value
    }

    private struct Parser {
        let bytes: [UInt8]
        var i = 0

        func error() -> Error {
            DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "Bad JSON at byte \(i)"))
        }

        mutating func skipSpace() {
            while i < bytes.count, [0x20, 0x0A, 0x0D, 0x09].contains(bytes[i]) { i += 1 }
        }

        mutating func value() throws -> ContractJSON {
            skipSpace()
            guard i < bytes.count else { throw error() }
            switch bytes[i] {
            case UInt8(ascii: "{"):
                i += 1
                var members: [Member] = []
                skipSpace()
                if i < bytes.count, bytes[i] == UInt8(ascii: "}") { i += 1; return .object(members) }
                while true {
                    skipSpace()
                    let keyText = try stringLiteral()
                    let key = try JSONDecoder().decode(String.self, from: Data(keyText.utf8))
                    skipSpace()
                    guard i < bytes.count, bytes[i] == UInt8(ascii: ":") else { throw error() }
                    i += 1
                    members.append(Member(key: key, value: try value()))
                    skipSpace()
                    guard i < bytes.count else { throw error() }
                    if bytes[i] == UInt8(ascii: ",") { i += 1; continue }
                    if bytes[i] == UInt8(ascii: "}") { i += 1; return .object(members) }
                    throw error()
                }
            case UInt8(ascii: "["):
                i += 1
                var items: [ContractJSON] = []
                skipSpace()
                if i < bytes.count, bytes[i] == UInt8(ascii: "]") { i += 1; return .array(items) }
                while true {
                    items.append(try value())
                    skipSpace()
                    guard i < bytes.count else { throw error() }
                    if bytes[i] == UInt8(ascii: ",") { i += 1; continue }
                    if bytes[i] == UInt8(ascii: "]") { i += 1; return .array(items) }
                    throw error()
                }
            case UInt8(ascii: "\""):
                return .literal(try stringLiteral())
            default:
                let start = i
                while i < bytes.count, !",]} \n\r\t".utf8.contains(bytes[i]) { i += 1 }
                guard i > start else { throw error() }
                return .literal(String(decoding: bytes[start..<i], as: UTF8.self))
            }
        }

        mutating func stringLiteral() throws -> String {
            guard i < bytes.count, bytes[i] == UInt8(ascii: "\"") else { throw error() }
            let start = i
            i += 1
            while i < bytes.count {
                if bytes[i] == UInt8(ascii: "\\") { i += 2; continue }
                if bytes[i] == UInt8(ascii: "\"") {
                    i += 1
                    return String(decoding: bytes[start..<i], as: UTF8.self)
                }
                i += 1
            }
            throw error()
        }
    }

    // MARK: Format

    /// Key order of the contract files (JSONEncoder does not keep declaration order).
    static let keyOrder = ["year", "seasons", "beds",
                           "id", "file", "takenOn", "date",
                           "name", "variety", "family", "tray", "height", "seedsReady", "bed", "plant", "season",
                           "seed", "status", "notes", "text", "caption", "source", "photos",
                           "spring", "summer", "fall", "crop", "resting", "note"]

    /// Lays out freshly encoded data, putting keys in `keyOrder` first.
    static func format(_ data: Data, expandDepth: Int) throws -> Data {
        try format(parse(data).ordered(), expandDepth: expandDepth)
    }

    func ordered() -> ContractJSON {
        switch self {
        case .literal: return self
        case let .array(items): return .array(items.map { $0.ordered() })
        case let .object(members):
            let rank = { (k: String) in Self.keyOrder.firstIndex(of: k) ?? Int.max }
            let sorted = members.enumerated().sorted {
                (rank($0.element.key), $0.offset) < (rank($1.element.key), $1.offset)
            }
            return .object(sorted.map { Member(key: $0.element.key, value: $0.element.value.ordered()) })
        }
    }

    static func format(_ value: ContractJSON, expandDepth: Int) -> Data {
        var out = ""
        value.write(into: &out, depth: 0, expandDepth: expandDepth)
        return Data((out + "\n").utf8)
    }

    private var isPlain: Bool { if case .literal = self { true } else { false } }

    private func write(into out: inout String, depth: Int, expandDepth: Int) {
        switch self {
        case let .literal(text):
            out += text
        case let .array(items):
            if items.isEmpty { out += "[]"; return }
            if depth >= expandDepth || items.allSatisfy(\.isPlain) {
                out += "["
                for (n, item) in items.enumerated() {
                    if n > 0 { out += ", " }
                    item.write(into: &out, depth: depth + 1, expandDepth: expandDepth)
                }
                out += "]"
            } else {
                let pad = String(repeating: "  ", count: depth + 1)
                out += "[\n"
                for (n, item) in items.enumerated() {
                    out += pad
                    item.write(into: &out, depth: depth + 1, expandDepth: expandDepth)
                    out += n < items.count - 1 ? ",\n" : "\n"
                }
                out += String(repeating: "  ", count: depth) + "]"
            }
        case let .object(members):
            if members.isEmpty { out += "{}"; return }
            func key(_ k: String) -> String { ContractJSON.string(k).text + ": " }
            if depth >= expandDepth {
                out += "{"
                for (n, m) in members.enumerated() {
                    if n > 0 { out += ", " }
                    out += key(m.key)
                    m.value.write(into: &out, depth: depth + 1, expandDepth: expandDepth)
                }
                out += "}"
            } else {
                let pad = String(repeating: "  ", count: depth + 1)
                out += "{\n"
                for (n, m) in members.enumerated() {
                    out += pad + key(m.key)
                    m.value.write(into: &out, depth: depth + 1, expandDepth: expandDepth)
                    out += n < members.count - 1 ? ",\n" : "\n"
                }
                out += String(repeating: "  ", count: depth) + "}"
            }
        }
    }

    private var text: String { if case let .literal(t) = self { t } else { "" } }

    /// The decoded string, if this is a string literal.
    var stringValue: String? {
        guard case let .literal(t) = self, t.hasPrefix("\"") else { return nil }
        return try? JSONDecoder().decode(String.self, from: Data(t.utf8))
    }
}

extension [ContractJSON.Member] {
    mutating func set(_ key: String, _ value: ContractJSON) {
        if let i = firstIndex(where: { $0.key == key }) { self[i].value = value }
        else { append(.init(key: key, value: value)) }
    }
}
