import GardenKit
import SwiftUI

enum Section: String, CaseIterable, Identifiable {
    case today = "Today", sun = "Sun", plan = "Plan", season = "Season", walk = "Walk", simulate = "Simulate", plants = "Plants"
    var id: String { rawValue }
    var symbol: String {
        switch self {
        case .today: "sun.horizon"
        case .sun: "sun.max"
        case .plan: "square.grid.3x3"
        case .season: "calendar"
        case .walk: "figure.walk"
        case .simulate: "slider.horizontal.below.sun.max"
        case .plants: "leaf"
        }
    }
}

struct ContentView: View {
    @Environment(GardenModel.self) private var model
    @Environment(\.undoManager) private var undoManager

    var body: some View {
        @Bindable var model = model
        let section = model.section
        return NavigationSplitView {
            List(Section.allCases, selection: $model.section) { item in
                Label(item.rawValue, systemImage: item.symbol).tag(item)
            }
            .navigationSplitViewColumnWidth(min: 170, ideal: 190)
            .safeAreaInset(edge: .bottom) {
                Text("Data contract \(model.contractVersion)")
                    .font(.caption.monospaced())
                    .foregroundStyle(Theme.ink3)
                    .padding(10)
            }
        } detail: {
            Group {
                if let error = model.error {
                    ContentUnavailableView("Could not load the garden data", systemImage: "exclamationmark.triangle",
                                           description: Text(error))
                } else if section == .sun {
                    SunOverview()
                } else if section == .plants {
                    PlantsView()
                } else if section == .season {
                    SeasonView()
                } else {
                    ContentUnavailableView(section.rawValue, systemImage: section.symbol,
                                           description: Text("Coming in a later phase of docs/garden-app-plan.md."))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.paper)
            .navigationTitle(model.site?.name ?? "Garden")
            .navigationSubtitle(model.site?.place ?? "")
            .toolbar {
                ToolbarItem(placement: .status) { SaveStatus() }
            }
        }
        .tint(Theme.sun)
        .onAppear { model.windowUndoManager = undoManager }
        .onChange(of: undoManager) { _, new in model.windowUndoManager = new }
    }
}

/// Where edits go and whether they made it: saved, saving, or why not.
struct SaveStatus: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let (text, symbol, color): (String, String, Color) = switch model.saveState {
        case .idle: ("Saves to \(model.repository.name)", "externaldrive", Theme.ink3)
        case .pending, .saving: ("Saving…", "arrow.triangle.2.circlepath", Theme.ink2)
        case let .saved(date): ("Saved \(date.formatted(date: .omitted, time: .shortened)) to \(model.repository.name)",
                                "checkmark.circle", Theme.leaf)
        case .readOnly: ("Read-only: \(model.repository.name)", "lock", Theme.ink3)
        case let .failed(why): ("Not saved: \(why)", "exclamationmark.triangle.fill", .red)
        }
        Label(text, systemImage: symbol)
            .labelStyle(.titleAndIcon)
            .font(.callout)
            .foregroundStyle(color)
            .lineLimit(1)
            .truncationMode(.tail)
            .frame(maxWidth: 380)
            .help(text)
            .contentTransition(.symbolEffect(.replace))
            .animation(.snappy, value: model.saveState)
    }
}

/// Phase 0 proof that the contract loads end to end: sun hours per bed for a chosen month.
struct SunOverview: View {
    @Environment(GardenModel.self) private var model

    private let monthNames = ["Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"]

    var body: some View {
        @Bindable var model = model
        let monthIndex = model.monthIndex
        return VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Sun hours per day")
                        .font(.system(size: 26, weight: .semibold))
                        .foregroundStyle(Theme.ink)
                    if let site = model.site {
                        Text(String(format: "%.5f, %.5f · last frost %@ · first frost %@",
                                    site.latitude, site.longitude, site.frost.lastSpring, site.frost.firstFall))
                            .font(.callout.monospaced())
                            .foregroundStyle(Theme.ink2)
                    }
                }
                Spacer()
                Picker("Month", selection: $model.monthIndex) {
                    ForEach(monthNames.indices, id: \.self) { Text(monthNames[$0]).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .frame(maxWidth: 420)
            }

            ScrollView {
                LazyVStack(spacing: 8) {
                    ForEach(model.beds) { bed in
                        BedSunRow(bed: bed, hours: model.sun[bed.id]?.monthly[monthIndex] ?? 0)
                    }
                }
                .padding(14)
                .background(Theme.sheet, in: RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.line))
            }
        }
        .padding(24)
        .animation(.snappy, value: monthIndex)
    }
}

struct BedSunRow: View {
    let bed: Bed
    let hours: Double
    private let scale = 15.0

    var body: some View {
        HStack(spacing: 12) {
            Text(bed.id)
                .font(.body.monospaced().weight(.medium))
                .frame(width: 40, alignment: .leading)
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.line.opacity(0.5))
                    Capsule().fill(Theme.sun)
                        .frame(width: geo.size.width * min(hours / scale, 1))
                }
            }
            .frame(height: 10)
            Text(String(format: "%.1f h", hours))
                .font(.callout.monospaced())
                .foregroundStyle(Theme.ink2)
                .frame(width: 56, alignment: .trailing)
        }
        .foregroundStyle(Theme.ink)
        .accessibilityElement(children: .combine)
    }
}

#Preview("Sun hours", traits: .fixedLayout(width: 900, height: 560)) {
    SunOverview()
        .environment(GardenModel())
        .background(Theme.paper)
}
