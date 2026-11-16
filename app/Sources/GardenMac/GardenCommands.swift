import GardenKit
import SwiftUI

/// Menu bar commands (docs/sun-map-build-brief.md section 8): the View menu's sections and
/// inspector, and the Garden menu for beds, months, play and export.
struct GardenCommands: Commands {
    let model: GardenModel
    @AppStorage(WalkScan.storageKey) private var realScan = false

    var body: some Commands {
        SidebarCommands()
        ToolbarCommands()

        CommandGroup(before: .sidebar) {
            ForEach(GardenSection.allCases) { section in
                Button(section.title) { model.section = section }
                    .keyboardShortcut(section.shortcut, modifiers: .command)
            }
            Divider()
            Button(model.showInspector ? "Hide Inspector" : "Show Inspector") { model.showInspector.toggle() }
                .keyboardShortcut("i", modifiers: [.command, .option])
                .disabled(model.section != .sunMap)
            Divider()
        }

        CommandMenu("Garden") {
            Button("Next Bed") { model.moveBed(1) }
                .keyboardShortcut(.rightArrow, modifiers: [.command, .option])
            Button("Previous Bed") { model.moveBed(-1) }
                .keyboardShortcut(.leftArrow, modifiers: [.command, .option])
            Divider()
            Button("Next Month") { model.moveMonth(1) }
                .keyboardShortcut("]", modifiers: .command)
                .disabled(model.monthIndex >= (model.garden?.months.count ?? 0) - 1)
            Button("Previous Month") { model.moveMonth(-1) }
                .keyboardShortcut("[", modifiers: .command)
                .disabled(model.monthIndex <= 0)
            Divider()
            // Space only while the Sun map is up, so it never eats a typed space elsewhere.
            Button(model.isPlaying ? "Pause" : "Play") { model.togglePlay() }
                .keyboardShortcut(.space, modifiers: [])
                .disabled(model.section != .sunMap)
            Divider()
            Button("Export Sun Hours…") { model.isExportingSunHours = true }
                .keyboardShortcut("e", modifiers: .command)
                .disabled(model.garden == nil)
        }

        CommandMenu("Walkthrough") {
            Button(model.presenting ? "Stop Presenting" : "Present") {
                model.section = .walk
                model.presenting.toggle()
            }
            .keyboardShortcut("p", modifiers: [.command, .option])
            Divider()
            Button("Guided Tour") { model.requestWalk(.tour) }
                .keyboardShortcut("g", modifiers: [.command, .option])
            Button("Season Time-Lapse") { model.requestWalk(.seasonLapse) }
                .keyboardShortcut("l", modifiers: [.command, .option])
            Button("Year Shadow Sweep") { model.requestWalk(.yearSweep) }
                .keyboardShortcut("y", modifiers: [.command, .option])
            Button("Crop-Shade What-If") { model.requestWalk(.whatIf) }
                .keyboardShortcut("k", modifiers: [.command, .option])
            Divider()
            Toggle("Real Scan", isOn: $realScan)
                .keyboardShortcut("r", modifiers: [.command, .option])
                .disabled(WalkScan.url(dataRoot: (model.repository as? FileRepository)?.root) == nil)
                .help("Show the LiDAR scan around the beds instead of the modelled garden")
            Divider()
            Button("Export Day Movie…") { model.requestWalk(.exportMovie) }
                .keyboardShortcut("e", modifiers: [.command, .option])
        }
    }
}

extension GardenModel {
    /// Open the walkthrough and hand it a command (it starts, or ends when already running).
    func requestWalk(_ request: WalkRequest) {
        section = .walk
        walkRequest = request
    }

    /// Select the next or previous bed in plan order, wrapping around.
    func moveBed(_ step: Int) {
        let ids = garden?.bedsInPlanOrder.map(\.id) ?? []
        guard !ids.isEmpty else { return }
        let i = selectedBed.flatMap { ids.firstIndex(of: $0) } ?? 0
        withAnimation(.snappy) { selectedBed = ids[(i + step + ids.count) % ids.count] }
    }

    /// Move the month by `step`; false at either end.
    @discardableResult
    func moveMonth(_ step: Int) -> Bool {
        let next = monthIndex + step
        guard next >= 0, next < (garden?.months.count ?? 0) else { return false }
        withAnimation(.easeInOut(duration: 0.35)) { monthIndex = next }
        return true
    }

    /// The sidebar's season menu: go to the season's first month with data, unless the
    /// shown month is already in it.
    func pickSeason(_ pick: GardenSeason) {
        guard pick != season, let i = garden?.months.firstIndex(where: { GardenSeason(month: $0) == pick }) else { return }
        withAnimation(.easeInOut(duration: 0.35)) { monthIndex = i }
    }
}
