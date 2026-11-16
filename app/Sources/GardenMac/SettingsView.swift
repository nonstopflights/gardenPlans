import GardenKit
import SwiftUI

/// Where the app keeps its data.
enum StorageChoice: String, CaseIterable, Identifiable {
    /// The PostgREST server when a token is set up, else the repo's data folder.
    case automatic
    /// The repo's data folder (edits land in git), even when a server token exists.
    case files
    var id: String { rawValue }

    init?(environment value: String) {
        switch value {
        case "files": self = .files
        case "server", "auto", "automatic": self = .automatic
        default: return nil
        }
    }

    var title: String {
        switch self {
        case .automatic: "Server when a token is set up, else files"
        case .files: "Files in this checkout's data folder"
        }
    }
}

enum LengthUnit: String, CaseIterable, Identifiable {
    case feet, metres
    var id: String { rawValue }
    var title: String { self == .feet ? "Feet" : "Metres" }

    /// "34 ft" or "10 m" for a length in metres.
    func format(metres: Double) -> String {
        switch self {
        case .feet: "\(Int((metres * 3.28084).rounded())) ft"
        case .metres: "\(Int(metres.rounded())) m"
        }
    }
}

/// The day the Sun map opens on.
enum DefaultDate: String, CaseIterable, Identifiable {
    case midsummer, thisMonth, today
    var id: String { rawValue }

    var title: String {
        switch self {
        case .midsummer: "June 15"
        case .thisMonth: "The 15th of this month"
        case .today: "Today"
        }
    }

    /// In the plan year, held to the months with stored sun (March to October).
    func date(year: Int, months: [Int], now: Date = .now) -> SunDate {
        let first = months.first ?? 3, last = months.last ?? 10
        let today = SunDate(now)
        switch self {
        case .midsummer:
            return SunDate(year: year, month: 6, day: 15)
        case .thisMonth:
            return SunDate(year: year, month: min(max(today.month, first), last), day: 15)
        case .today:
            if today.month < first { return SunDate(year: year, month: first, day: 1) }
            if today.month > last {
                let end = Calendar.current.range(of: .day, in: .month, for: SunDate(year: year, month: last, day: 1).date)?.count ?? 31
                return SunDate(year: year, month: last, day: end)
            }
            return SunDate(year: year, month: today.month, day: today.day)
        }
    }
}

/// UserDefaults keys and readers shared by the model and Settings.
enum AppSettings {
    static let storageKey = "storage"
    static let unitsKey = "units"
    static let defaultDateKey = "defaultDate"
    static let lastSectionKey = "lastSection"
    static let inspectorKey = "sunMapInspector"

    static var storage: StorageChoice {
        UserDefaults.standard.string(forKey: storageKey).flatMap(StorageChoice.init(rawValue:)) ?? .automatic
    }

    static var defaultDate: DefaultDate {
        UserDefaults.standard.string(forKey: defaultDateKey).flatMap(DefaultDate.init(rawValue:)) ?? .midsummer
    }

    /// Agent screenshot runs leave the user's remembered section and window frame alone.
    static var isSnapshotRun: Bool { ProcessInfo.processInfo.environment["GARDEN_WINDOW_SNAPSHOT"] != nil }
}

/// Garden > Settings… (⌘,).
struct SettingsView: View {
    @Environment(GardenModel.self) private var model
    @AppStorage(AppSettings.storageKey) private var storage = StorageChoice.automatic
    @AppStorage(AppSettings.unitsKey) private var units = LengthUnit.feet
    @AppStorage(AppSettings.defaultDateKey) private var defaultDate = DefaultDate.midsummer

    var body: some View {
        Form {
            Section {
                Picker("Storage", selection: $storage) {
                    ForEach(StorageChoice.allCases) { Text($0.title).tag($0) }
                }
                LabeledContent("Now using", value: model.repository.name)
            } footer: {
                Text("A change applies the next time Garden opens. The server needs GARDEN_API_TOKEN or the “garden-api” Keychain item.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Section {
                Picker("Units", selection: $units) {
                    ForEach(LengthUnit.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                Picker("Sun map opens on", selection: $defaultDate) {
                    ForEach(DefaultDate.allCases) { Text($0.title).tag($0) }
                }
            }
        }
        .formStyle(.grouped)
        .frame(width: 460)
        .fixedSize()
    }
}
