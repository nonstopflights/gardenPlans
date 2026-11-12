import Foundation
#if canImport(Security)
import Security
#endif

/// Plants and the season plan stored in Postgres behind PostgREST (see db/001_garden.sql).
///
/// The server speaks the same JSON as data/plants.json and data/planting.json through
/// four functions, so this type only moves contract values over HTTP:
/// `GET rpc/garden_plants`, `GET rpc/garden_planting`, `POST rpc/save_plants`,
/// `POST rpc/save_planting`. Each save is one transaction on the server, which keeps
/// the replaced version in `garden_history`.
///
/// Static facts about the yard (beds, sun hours, terrain) still come from the bundled
/// contract; only the editable files live on the server.
public struct PostgRESTRepository: GardenRepository {
    public let baseURL: URL
    private let token: String
    private let session: URLSession

    public init(baseURL: URL, token: String, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.token = token
        self.session = session
    }

    public var name: String { baseURL.host() ?? baseURL.absoluteString }
    public var canSave: Bool { true }

    public func load() async throws -> Garden {
        var garden = try GardenStore(source: BundledDataSource()).load()
        async let plants: [Plant] = call("garden_plants")
        async let plan: SeasonPlan? = call("garden_planting")
        garden.plants = try await plants
        // An empty server has no plan yet; keep the bundled one until the first save.
        if let plan = try await plan { garden.planting = plan }
        return garden
    }

    public func save(plants: [Plant]) async throws {
        let garden = try await load()
        try GardenValidator.check(plants: plants, planting: garden.planting, bedIDs: garden.beds.map(\.id))
        let _: [Plant] = try await call("save_plants", body: ["items": plants])
    }

    public func save(planting: SeasonPlan) async throws {
        let garden = try await load()
        try GardenValidator.check(plants: garden.plants, planting: planting, bedIDs: garden.beds.map(\.id))
        let _: SeasonPlan? = try await call("save_planting", body: ["plan": planting])
    }

    /// Calls a PostgREST function: GET without a body, POST with one.
    private func call<Result: Decodable>(_ function: String, body: [String: some Encodable]? = [String: Int]?.none) async throws -> Result {
        var request = URLRequest(url: baseURL.appending(path: "rpc/\(function)"))
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.timeoutInterval = 15
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder.contract.encode(body)
        }
        let (data, response): (Data, URLResponse)
        do { (data, response) = try await session.data(for: request) }
        catch { throw GardenDataError.server(0, error.localizedDescription) }

        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            // PostgREST errors are {"code", "message", "details", "hint"}.
            let message = (try? JSONDecoder().decode(ServerMessage.self, from: data))?.message
                ?? String(decoding: data.prefix(300), as: UTF8.self)
            throw GardenDataError.server(status, message)
        }
        return try JSONDecoder().decode(Result.self, from: data)
    }

    private struct ServerMessage: Decodable { let message: String }
}

extension PostgRESTRepository {
    /// The server named by `GARDEN_API_URL` (default https://api.elchert.net) with the token
    /// from `GARDEN_API_TOKEN` or the login Keychain item "garden-api" (account = host).
    /// Nil when no token is set up, so the app falls back to the data/ folder.
    public static func configured(environment: [String: String] = ProcessInfo.processInfo.environment) -> PostgRESTRepository? {
        guard let url = URL(string: environment["GARDEN_API_URL"] ?? "https://api.elchert.net"),
              let host = url.host() else { return nil }
        let token = environment["GARDEN_API_TOKEN"] ?? Keychain.password(service: "garden-api", account: host)
        guard let token, !token.isEmpty else { return nil }
        return PostgRESTRepository(baseURL: url, token: token)
    }
}

/// Reads a generic password from the login Keychain without ever showing a prompt.
enum Keychain {
    static func password(service: String, account: String) -> String? {
        #if os(macOS)
        // Ask /usr/bin/security, which created the item and is on its access list. A debug
        // build is unbundled and re-signed on every build, so reading the item directly makes
        // macOS put up an access prompt that can't be shown and blocks the app's launch.
        let process = Process()
        process.executableURL = URL(filePath: "/usr/bin/security")
        process.arguments = ["find-generic-password", "-s", service, "-a", account, "-w"]
        let output = Pipe()
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        guard (try? process.run()) != nil else { return nil }
        let deadline = Date().addingTimeInterval(5)
        while process.isRunning && Date() < deadline { usleep(20_000) }
        if process.isRunning { process.terminate(); return nil }
        guard process.terminationStatus == 0 else { return nil }
        let data = output.fileHandleForReading.readDataToEndOfFile()
        return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
        #elseif canImport(Security)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
        #else
        return nil
        #endif
    }
}
