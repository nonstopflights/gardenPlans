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
                .frame(minWidth: 1180, minHeight: 700)
        }
        .defaultSize(width: 1440, height: 900)
        .windowToolbarStyle(.unified)
        .commands { GardenCommands(model: model) }

        Settings {
            SettingsView()
                .environment(model)
        }
    }
}

/// `swift run` starts a plain process; make it a regular app with a Dock icon and focus.
final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApplication.shared.setActivationPolicy(.regular)
        NSApplication.shared.activate()
        MainActor.assumeIsolated {
            WalkSnapshot.runIfRequested()
            WindowSnapshot.runIfRequested()
            WalkMovie.runIfRequested()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

@MainActor @Observable
final class GardenModel {
    enum SaveState: Equatable {
        case idle, pending, saving, saved(Date), readOnly
        case failed(String)
    }

    private(set) var garden: Garden?
    var error: String?
    // The selection lives here (not in view @State) so every screen shares it.
    /// The section on screen; remembered between launches (GARDEN_SECTION overrides it).
    var section: GardenSection = GardenModel.initialSection {
        didSet {
            guard section != oldValue else { return }
            if section != .sunMap { isPlaying = false }
            if !AppSettings.isSnapshotRun { UserDefaults.standard.set(section.rawValue, forKey: AppSettings.lastSectionKey) }
        }
    }
    /// The Sun map's inspector (⌘⌥I); remembered between launches.
    var showInspector = UserDefaults.standard.object(forKey: AppSettings.inspectorKey) as? Bool ?? true {
        didSet { UserDefaults.standard.set(showInspector, forKey: AppSettings.inspectorKey) }
    }
    /// Garden > Export Sun Hours… (⌘E) and the season grid's Export button.
    var isExportingSunHours = false
    var selectedBed: String? = "A4"
    var selectedPlant: Plant.ID?
    /// Seed library, Journal and Photos selections (S3 to S5; see LibraryModel.swift).
    var selectedSeed: Seed.ID?
    var selectedEntry: JournalEntry.ID?
    /// A new journal entry being written; it joins journal.json only when saved.
    var journalDraft: JournalEntry?
    /// Journal bed filter (nil: all beds) and Photos filters.
    var journalBed: String?
    var photosFilter = PhotosFilter()
    var monthIndex = 3 { // June
        // Picking a month moves the date to that month's 15th (the stored figures' day).
        didSet { if date.month != month { date = SunDate(year: date.year, month: month, day: 15) } }
    }
    /// The day the Sun map shows; the 15th of `month` unless a day is picked.
    var date = SunDate(year: 2026, month: 6, day: 15)
    /// Sun map: daily totals or the sun at `clock`.
    var sunMode: SunMode = .daily
    /// Local clock hours for "At a time" (5:00-21:30).
    var clock = 14.0
    var isPlaying = false
    /// Phase 5 Present mode: full screen, sidebar and toolbar hidden, the walkthrough only.
    var presenting = false
    /// A walkthrough command from the menu bar, handled (and cleared) by the walkthrough.
    var walkRequest: WalkRequest?
    /// Live sun calculations (ShadowModel) behind the Sun map.
    let sunMap = SunMapModel()

    /// Storage behind the app. Swap in another `GardenRepository` (CloudKit, Supabase)
    /// without touching the screens.
    let repository: any GardenRepository
    private(set) var saveState: SaveState = .idle
    /// The window's undo manager, handed over by ContentView; the key window's as a fallback
    /// (SwiftUI can hand over nil before the window exists).
    @ObservationIgnored weak var windowUndoManager: UndoManager?
    var undoManager: UndoManager? { windowUndoManager ?? NSApp.keyWindow?.undoManager }

    var site: SiteInfo? { garden?.site }
    var beds: [Bed] { garden?.beds ?? [] }
    var sun: [String: BedSun] { garden?.sun ?? [:] }
    var plants: [Plant] { garden?.plants ?? [] }
    var seeds: [Seed] { garden?.seeds ?? [] }
    var journal: [JournalEntry] { garden?.journal ?? [] }
    var photos: [Photo] { garden?.photos ?? [] }
    var planting: SeasonPlan? { garden?.planting }
    var contractVersion: String { garden?.contractVersion ?? "" }
    var canEdit: Bool { garden != nil && repository.canSave }
    /// Rule breaks in the current edits; saving waits until they are fixed.
    var problems: [String] { garden?.problems ?? [] }
    /// Calendar month (3-10) for `monthIndex`.
    var month: Int { garden?.months[safe: monthIndex] ?? 6 }
    /// Planting season the selected month falls in.
    var season: GardenSeason { GardenSeason(month: month) ?? .summer }

    private static var initialSection: GardenSection {
        let env = ProcessInfo.processInfo.environment["GARDEN_SECTION"]
        return (env ?? UserDefaults.standard.string(forKey: AppSettings.lastSectionKey)).flatMap(GardenSection.init(rawValue:)) ?? .sunMap
    }

    init(repository: (any GardenRepository)? = nil) {
        self.repository = repository ?? Self.defaultRepository()
        if !self.repository.canSave { saveState = .readOnly }
        // Load synchronously from disk on launch so the first frame has data.
        do {
            let store = try GardenStore(source: (self.repository as? FileRepository).map { DirectoryDataSource(root: $0.root) }
                                        ?? BundledDataSource())
            garden = try store.load()
            if let garden {
                sunMap.load(store: store, garden: garden)
                setDate(AppSettings.defaultDate.date(year: garden.planting.year, months: garden.months))
            }
        } catch {
            self.error = String(describing: error)
        }
        // A server repository can't load synchronously: show the bundled copy, then swap in
        // the server's plants and plan.
        if !(self.repository is FileRepository || self.repository is BundledRepository) {
            Task { await reload() }
        }
    }

    /// The PostgREST server when a token is set up (GARDEN_API_TOKEN or the "garden-api"
    /// Keychain item; Settings > Storage or GARDEN_STORE=files forces the folder), else the repo's /data folder
    /// when running from a checkout (edits land in git), else the read-only bundled copy.
    static func defaultRepository() -> any GardenRepository {
        let choice = ProcessInfo.processInfo.environment["GARDEN_STORE"].flatMap(StorageChoice.init(environment:))
            ?? AppSettings.storage
        if choice != .files, let server = PostgRESTRepository.configured() { return server }
        // #filePath is app/Sources/GardenMac/GardenMacApp.swift; the repo root is four levels up.
        let root = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().appending(path: "data")
        if FileManager.default.fileExists(atPath: root.appending(path: "manifest.json").path) {
            let repo = FileRepository(root: root)
            if repo.canSave { return repo }
        }
        return BundledRepository()
    }

    // MARK: Editing

    func plant(_ id: Plant.ID) -> Plant? { plants.first { $0.id == id } }

    /// Change one plant. `field` names the edit for the Undo menu; consecutive edits to
    /// the same field of the same plant (typing) undo as one step.
    func update(_ id: Plant.ID, _ field: String, _ change: (inout Plant) -> Void) {
        guard var plants = garden?.plants, let i = plants.firstIndex(where: { $0.id == id }) else { return }
        var plant = plants[i]
        change(&plant)
        guard plant != plants[i] else { return }
        plants[i] = plant
        commit(plants: plants, action: "Edit \(field)", coalesceKey: "\(id).\(field)")
    }

    /// Add a plant to the selected bed for the current season and select it.
    @discardableResult
    func addPlant(name: String = "New plant") -> Plant.ID? {
        guard var plants = garden?.plants else { return nil }
        let bed = selectedBed ?? beds.first?.id ?? "A1"
        let id = Plant.makeID(name: name, variety: "", taken: Set(plants.map(\.id)))
        plants.append(Plant(id: id, name: name, bed: bed, season: season))
        commit(plants: plants, action: "Add Plant")
        selectedPlant = id
        return id
    }

    func duplicatePlant(_ id: Plant.ID) {
        guard var plants = garden?.plants, let i = plants.firstIndex(where: { $0.id == id }) else { return }
        let s = plants[i]
        // A copy gets its own id and no tray (a tray number belongs to one seed pot).
        let copy = Plant(id: Plant.makeID(name: s.name, variety: s.variety, taken: Set(plants.map(\.id))),
                         name: s.name, variety: s.variety, family: s.family, tray: nil, height: s.height,
                         seedsReady: s.seedsReady, bed: s.bed, season: s.season, notes: s.notes)
        plants.insert(copy, at: i + 1)
        commit(plants: plants, action: "Duplicate Plant")
        selectedPlant = copy.id
    }

    func deletePlants(_ ids: Set<Plant.ID>) {
        guard var plants = garden?.plants, !ids.isEmpty else { return }
        plants.removeAll { ids.contains($0.id) }
        commit(plants: plants, action: ids.count == 1 ? "Delete Plant" : "Delete Plants")
        if let selected = selectedPlant, ids.contains(selected) { selectedPlant = nil }
    }

    /// Change one bed's season plan (a crop, resting, or its height class).
    func updatePlan(_ bed: String, _ field: String, _ change: (inout SeasonPlan.BedPlan) -> Void) {
        guard var planting = garden?.planting, var plan = planting[bed: bed] else { return }
        change(&plan)
        guard plan != planting[bed: bed] else { return }
        planting[bed: bed] = plan
        commit(planting: planting, action: "Edit \(bed) \(field)", coalesceKey: "\(bed).\(field)")
    }

    // MARK: Undo and autosave

    private var lastCoalesce: (key: String, time: Date)?
    @ObservationIgnored private var saveTask: Task<Void, Never>?
    /// Files with edits not yet written.
    private var dirty = Set<EditedFile>()

    enum EditedFile: CaseIterable { case seeds, photos, journal, plants, planting }

    /// Everything an undo step restores.
    private struct Snapshot {
        var plants: [Plant], planting: SeasonPlan, seeds: [Seed], journal: [JournalEntry], photos: [Photo]
        init(_ g: Garden) { plants = g.plants; planting = g.planting; seeds = g.seeds; journal = g.journal; photos = g.photos }
    }

    /// Apply edits as one undo step. Typing in one field (`coalesceKey`) undoes as one step.
    func commit(plants: [Plant]? = nil, planting: SeasonPlan? = nil, seeds: [Seed]? = nil,
                journal: [JournalEntry]? = nil, photos: [Photo]? = nil, action: String, coalesceKey: String? = nil) {
        guard let garden else { return }
        let now = Date()
        let coalesce = coalesceKey != nil && lastCoalesce?.key == coalesceKey
            && now.timeIntervalSince(lastCoalesce!.time) < 1.5 && undoManager?.canUndo == true
        if !coalesce { registerUndo(Snapshot(garden), action: action) }
        lastCoalesce = coalesceKey.map { ($0, now) }
        apply(plants: plants, planting: planting, seeds: seeds, journal: journal, photos: photos)
    }

    private func registerUndo(_ snapshot: Snapshot, action: String) {
        guard let undoManager else { return }
        undoManager.registerUndo(withTarget: self) { model in
            MainActor.assumeIsolated {
                guard let current = model.garden else { return }
                model.registerUndo(Snapshot(current), action: action)
                model.lastCoalesce = nil
                model.apply(plants: snapshot.plants, planting: snapshot.planting, seeds: snapshot.seeds,
                            journal: snapshot.journal, photos: snapshot.photos)
                if let id = model.selectedPlant, !snapshot.plants.contains(where: { $0.id == id }) { model.selectedPlant = nil }
                if let id = model.selectedSeed, !snapshot.seeds.contains(where: { $0.id == id }) { model.selectedSeed = nil }
                if let id = model.selectedEntry, !snapshot.journal.contains(where: { $0.id == id }) { model.selectedEntry = nil }
            }
        }
        undoManager.setActionName(action)
    }

    private func apply(plants: [Plant]?, planting: SeasonPlan?, seeds: [Seed]? = nil,
                       journal: [JournalEntry]? = nil, photos: [Photo]? = nil) {
        if let plants, plants != garden?.plants { garden?.plants = plants; dirty.insert(.plants) }
        if let planting, planting != garden?.planting { garden?.planting = planting; dirty.insert(.planting) }
        if let seeds, seeds != garden?.seeds { garden?.seeds = seeds; dirty.insert(.seeds) }
        if let journal, journal != garden?.journal { garden?.journal = journal; dirty.insert(.journal) }
        if let photos, photos != garden?.photos { garden?.photos = photos; dirty.insert(.photos) }
        scheduleSave()
    }

    private func scheduleSave() {
        guard repository.canSave, !dirty.isEmpty else { return }
        saveState = .pending
        saveTask?.cancel()
        saveTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(700))
            guard !Task.isCancelled else { return }
            await self?.save()
        }
    }

    /// Write pending edits through the repository. Edits that break a rule stay in memory
    /// (shown in the status) until they are fixed.
    func save() async {
        guard let garden, !dirty.isEmpty else { return }
        if !garden.problems.isEmpty {
            saveState = .failed(garden.problems[0] + (garden.problems.count > 1 ? " (+\(garden.problems.count - 1) more)" : ""))
            return
        }
        saveState = .saving
        // Each file is checked against the others as saved, so an edit that spans files
        // (a new photo and the entry that shows it, a deleted seed and the photos that named
        // it) only goes through in the right order. Retry the refused ones while any succeed.
        var pending = EditedFile.allCases.filter(dirty.contains)
        dirty.subtract(pending)
        var lastError: Error?
        while !pending.isEmpty {
            var failed: [EditedFile] = []
            for file in pending {
                do {
                    switch file {
                    case .seeds: try await repository.save(seeds: garden.seeds)
                    case .photos: try await repository.save(photos: garden.photos)
                    case .journal: try await repository.save(journal: garden.journal)
                    case .plants: try await repository.save(plants: garden.plants)
                    case .planting: try await repository.save(planting: garden.planting)
                    }
                } catch {
                    failed.append(file)
                    lastError = error
                }
            }
            if failed.count == pending.count { break }
            pending = failed
        }
        if pending.isEmpty || lastError == nil {
            saveState = .saved(.now)
        } else {
            dirty.formUnion(pending)
            saveState = .failed(String(describing: lastError!))
        }
    }

    /// Re-read the repository, dropping unsaved edits (e.g. after a git checkout).
    func reload() async {
        saveTask?.cancel()
        do {
            garden = try await repository.load()
            dirty = []
            undoManager?.removeAllActions()
            saveState = repository.canSave ? .idle : .readOnly
        } catch {
            saveState = .failed(String(describing: error))
        }
    }
}

extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
