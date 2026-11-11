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
    var site: SiteInfo?
    var beds: [Bed] = []
    var sun: [String: BedSun] = [:]
    var contractVersion = ""
    // The selection lives here (not in view @State) so every screen shares it.
    var section: Section = .sun
    var monthIndex = 3 // June
    var error: String?

    init() {
        do {
            let store = try GardenStore()
            contractVersion = store.manifest.contractVersion
            site = try store.site()
            beds = try store.beds().sorted { $0.id.localizedStandardCompare($1.id) == .orderedAscending }
            sun = try store.sunHours()
        } catch {
            self.error = String(describing: error)
        }
    }
}
