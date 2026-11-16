import AppKit
import GardenKit
import SwiftUI

/// The window's sections, in sidebar order (docs/sun-map-build-brief.md section 3).
enum GardenSection: String, CaseIterable, Identifiable {
    case overview, sunMap, gardenPlan, plants, journal, seeds, season, photos, walk
    var id: String { rawValue }

    var title: String {
        switch self {
        case .overview: "Overview"
        case .sunMap: "Sun map"
        case .gardenPlan: "Garden plan"
        case .plants: "Plants"
        case .journal: "Journal"
        case .seeds: "Seed library"
        case .season: "Season calendar"
        case .photos: "Photos"
        case .walk: "3D walkthrough"
        }
    }

    var symbol: String {
        switch self {
        case .overview: "house"
        case .sunMap: "sun.max"
        case .gardenPlan: "square.grid.2x2"
        case .plants: "leaf"
        case .journal: "book"
        case .seeds: "archivebox"
        case .season: "calendar"
        case .photos: "photo.on.rectangle"
        case .walk: "figure.walk"
        }
    }

    /// ⌘1 to ⌘9 in sidebar order.
    var shortcut: KeyEquivalent {
        KeyEquivalent(Character(String((Self.allCases.firstIndex(of: self) ?? 0) + 1)))
    }
}

/// The window: a system sidebar and the chosen section.
struct ContentView: View {
    @Environment(GardenModel.self) private var model
    @Environment(\.undoManager) private var undoManager
    @State private var columns = NavigationSplitViewVisibility.all
    @State private var columnsBeforePresenting = NavigationSplitViewVisibility.all

    var body: some View {
        @Bindable var model = model
        NavigationSplitView(columnVisibility: $columns) {
            Sidebar()
                .navigationSplitViewColumnWidth(min: 220, ideal: 240, max: 300)
        } detail: {
            detail
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.background)
                .navigationTitle(model.section.title)
                .toolbar(removing: .title)
                .toolbar(model.presenting ? .hidden : .automatic, for: .windowToolbar)
        }
        .tint(Theme.green)
        .onChange(of: model.presenting) { _, on in
            if on { columnsBeforePresenting = columns; columns = .detailOnly } else { columns = columnsBeforePresenting }
            PresentWindow.apply(on)
        }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didExitFullScreenNotification)) { _ in
            // Leaving full screen by the system control (⌃⌘F, the green button) ends Present too.
            PresentWindow.enteredFullScreen = false
            if model.presenting { model.presenting = false }
        }
        .background(WindowFrameAutosave())
        .fileExporter(isPresented: $model.isExportingSunHours,
                      document: CSVDocument(text: model.garden?.sunHoursCSV() ?? ""),
                      contentType: .commaSeparatedText, defaultFilename: "sun-hours-\(model.date.year).csv") { _ in }
        .onAppear { model.windowUndoManager = undoManager }
        .onChange(of: undoManager) { _, new in model.windowUndoManager = new }
    }

    @ViewBuilder private var detail: some View {
        if let error = model.error {
            ContentUnavailableView("Could not load the garden data", systemImage: "exclamationmark.triangle",
                                   description: Text(error))
        } else {
            switch model.section {
            case .sunMap: SunMapView()
            case .season: SeasonView()
            case .plants: PlantsView()
            case .walk: WalkView()
            case .journal: JournalView()
            case .seeds: SeedLibraryView()
            case .photos: PhotosView()
            case .overview: OverviewView()
            case .gardenPlan: GardenPlanView()
            }
        }
    }
}

/// Sections whose screens come in later steps (S3 to S7).
struct SectionPlaceholder: View {
    let section: GardenSection

    var body: some View {
        ContentUnavailableView {
            Label(section.title, systemImage: section.symbol)
        } description: {
            Text(description)
        }
    }

    private var description: String {
        switch section {
        case .overview: "A summary of the garden this week: sun, what to sow, and recent notes."
        case .gardenPlan: "The measured plan of the beds, paths and surroundings."
        case .journal: "Dated notes on what you sowed, harvested and saw, bed by bed."
        case .seeds: "The seeds you have, how many, and when they were packed."
        case .photos: "Photos of the beds through the season."
        default: ""
        }
    }
}

// MARK: - Sidebar

struct Sidebar: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        List(selection: Binding(get: { model.section }, set: { if let s = $0 { model.section = s } })) {
            ForEach(GardenSection.allCases) { section in
                Label(section.title, systemImage: section.symbol)
                    .badge(badge(section))
                    .tag(section)
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .top, spacing: 0) { header }
        .safeAreaInset(edge: .bottom, spacing: 0) { footer }
    }

    private func badge(_ section: GardenSection) -> Int {
        switch section {
        case .plants: model.plants.count
        case .journal: model.journal.count
        case .seeds: model.seeds.count
        default: 0
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 1) {
                Text(model.site?.name ?? "Garden")
                    .font(.title3.weight(.semibold))
                Text(model.site?.place ?? "")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            SeasonMenu()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.top, 4)
        .padding(.bottom, 8)
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: 10) {
            ScanCard()
            SaveStatus()
            HStack {
                Text(model.site?.place ?? "")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer()
                SettingsLink {
                    Image(systemName: "gearshape")
                }
                .buttonStyle(.borderless)
                .help("Settings (⌘,)")
                .accessibilityLabel("Settings")
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }
}

/// "2027 · Summer": the plan year and the season the shown month falls in.
struct SeasonMenu: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        Menu {
            ForEach(GardenSeason.allCases) { season in
                Button {
                    model.pickSeason(season)
                } label: {
                    if season == model.season {
                        Label(season.rawValue.capitalized, systemImage: "checkmark")
                    } else {
                        Text(season.rawValue.capitalized)
                    }
                }
            }
        } label: {
            Text("\(String(model.planting?.year ?? model.date.year)) · \(model.season.rawValue.capitalized)")
        }
        .menuStyle(.button)
        .buttonStyle(.bordered)
        .controlSize(.small)
        .fixedSize()
        .help("Season")
    }
}

/// What the LiDAR scan holds: the beds and the obstructions in the sun model.
struct ScanCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let obstructions = model.sunMap.shadow?.heights.groups.count ?? 0
        Label {
            Text("\(model.beds.count) beds, \(obstructions) obstructions modeled")
                .font(.caption)
                .fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: "dot.radiowaves.left.and.right").foregroundStyle(Theme.green)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Season calendar: the frost dates that bound the plan.
struct FrostCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel("Frost dates")
            if let frost = model.site?.frost {
                row("snowflake", "Last spring frost", Theme.frostDate(frost.lastSpring))
                row("leaf.arrow.triangle.circlepath", "First fall frost", Theme.frostDate(frost.firstFall))
                if let days = growingDays(frost) {
                    Text("\(days) frost-free days")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Theme.greenDeep)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Theme.greenSoft, in: Capsule())
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func row(_ symbol: String, _ title: String, _ date: String) -> some View {
        HStack(spacing: 10) {
            Image(systemName: symbol).foregroundStyle(Theme.green).frame(width: 18)
            VStack(alignment: .leading, spacing: 0) {
                Text(title).font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.ink2)
                Text(date).font(.system(size: 17, weight: .bold, design: .rounded)).foregroundStyle(Theme.ink)
            }
        }
    }

    private func growingDays(_ frost: SiteInfo.Frost) -> Int? {
        let year = model.planting?.year ?? 2026
        func date(_ s: String) -> Date? {
            let p = s.split(separator: "-").compactMap { Int($0) }
            guard p.count == 2 else { return nil }
            return Calendar.current.date(from: DateComponents(year: year, month: p[0], day: p[1]))
        }
        guard let a = date(frost.lastSpring), let b = date(frost.firstFall) else { return nil }
        return Calendar.current.dateComponents([.day], from: a, to: b).day
    }
}

/// Plants: how many plants of each height, and seeds still to get.
struct PlantCounts: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let plants = model.plants
        VStack(alignment: .leading, spacing: 10) {
            SectionLabel("By height")
            ForEach([HeightClass.tall, .medium, .short], id: \.self) { h in
                HStack {
                    RoundedRectangle(cornerRadius: 4).fill(Theme.heightFill(h)).frame(width: 14, height: 14)
                    Text(h.rawValue.capitalized).font(.system(size: 13, weight: .medium))
                    Spacer()
                    Text("\(plants.filter { $0.height == h }.count)")
                        .font(.system(size: 13, weight: .bold, design: .rounded))
                }
                .foregroundStyle(Theme.ink)
            }
            let missing = plants.filter { !$0.seedsReady }.count
            Text(missing == 0 ? "All seeds on hand" : "\(missing) still need seeds")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(missing == 0 ? Theme.greenDeep : Theme.warnInk)
                .padding(.horizontal, 10).padding(.vertical, 5)
                .background(missing == 0 ? Theme.greenSoft : Theme.warn, in: Capsule())
                .padding(.top, 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}

// MARK: - Save status

/// Where edits go and whether they made it: saved, saving, or why not.
struct SaveStatus: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let (text, symbol, color): (String, String, Color) = switch model.saveState {
        case .idle: ("Saves to \(model.repository.name)", "externaldrive", .secondary)
        case .pending, .saving: ("Saving…", "arrow.triangle.2.circlepath", .secondary)
        case let .saved(date): ("Saved \(date.formatted(date: .omitted, time: .shortened)) to \(model.repository.name)",
                                "checkmark.circle", Theme.green)
        case .readOnly: ("Read-only: \(model.repository.name)", "lock", .secondary)
        case let .failed(why): ("Not saved: \(why)", "exclamationmark.triangle.fill", .red)
        }
        Label(text, systemImage: symbol)
            .labelStyle(.titleAndIcon)
            .font(.caption)
            .foregroundStyle(color)
            .lineLimit(2)
            .truncationMode(.tail)
            .help(text)
            .contentTransition(.symbolEffect(.replace))
            .animation(.snappy, value: model.saveState)
    }
}

// MARK: - Window frame

/// Keeps the window's size and place between launches (not during agent snapshots).
struct WindowFrameAutosave: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        DispatchQueue.main.async {
            guard ProcessInfo.processInfo.environment["GARDEN_WINDOW_SNAPSHOT"] == nil, let window = view.window else { return }
            window.setFrameAutosaveName("Garden main window")
        }
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) {}
}
