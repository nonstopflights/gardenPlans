import AppKit
import GardenKit
import SwiftUI

@main
struct GardenMacApp: App {
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate
    @State private var model = GardenModel()

    var body: some Scene {
        WindowGroup("Garden") {
            ContentView()
                .environment(model)
                .frame(minWidth: 900, minHeight: 560)
        }
        .windowToolbarStyle(.unified)
    }
}

/// `swift run` starts a plain process; make it a regular app with a Dock icon and focus.
final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApplication.shared.setActivationPolicy(.regular)
        NSApplication.shared.activate()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

@MainActor @Observable
final class GardenModel {
    private(set) var garden: Garden?
    var error: String?
    // The selection lives here (not in view @State) so every screen shares it.
    var section: Section = .sun
    var selectedBed: String? = "A4"
    var monthIndex = 3 // June

    var site: SiteInfo? { garden?.site }
    var beds: [Bed] { garden?.beds ?? [] }
    var sun: [String: BedSun] { garden?.sun ?? [:] }
    var contractVersion: String { garden?.contractVersion ?? "" }
    /// Calendar month (3-10) for `monthIndex`.
    var month: Int { garden?.months[safe: monthIndex] ?? 6 }
    /// Planting season the selected month falls in.
    var season: GardenSeason { GardenSeason(month: month) ?? .summer }

    init() {
        do {
            let garden = try GardenStore().load()
            self.garden = garden
            if !garden.problems.isEmpty { error = garden.problems.joined(separator: "\n") }
        } catch {
            self.error = String(describing: error)
        }
    }
}

extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
