import GardenKit
import SwiftUI

enum Section: String, CaseIterable, Identifiable {
    case walk, plan, season, plants
    var id: String { rawValue }

    var title: String {
        switch self {
        case .walk: "Walkthrough"
        case .plan: "Plan and sun"
        case .season: "Season"
        case .plants: "Plants"
        }
    }

    var symbol: String {
        switch self {
        case .walk: "figure.walk"
        case .plan: "sun.max"
        case .season: "calendar"
        case .plants: "leaf"
        }
    }

    var shortcut: KeyEquivalent {
        switch self {
        case .walk: "1"
        case .plan: "2"
        case .season: "3"
        case .plants: "4"
        }
    }
}

/// The window: the boards' sidebar on the left, the chosen screen on the right.
struct ContentView: View {
    @Environment(GardenModel.self) private var model
    @Environment(\.undoManager) private var undoManager

    var body: some View {
        HStack(spacing: 0) {
            Sidebar()
                .frame(width: 248)
            Rectangle().fill(Theme.sidebarLine).frame(width: 1)
            detail
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.background)
        }
        .ignoresSafeArea()
        .preferredColorScheme(.light)
        .tint(Theme.green)
        .onAppear { model.windowUndoManager = undoManager }
        .onChange(of: undoManager) { _, new in model.windowUndoManager = new }
    }

    @ViewBuilder private var detail: some View {
        if let error = model.error {
            ContentUnavailableView("Could not load the garden data", systemImage: "exclamationmark.triangle",
                                   description: Text(error))
        } else {
            switch model.section {
            case .plan: PlanView()
            case .season: SeasonView()
            case .plants: PlantsView()
            case .walk:
                ContentUnavailableView {
                    Label("Walkthrough", systemImage: "figure.walk")
                } description: {
                    Text("The 3D walk through the garden for \(Theme.monthName(model.month)), bed \(model.selectedBed ?? "A1"), arrives in Phase 4.")
                } actions: {
                    Button("Back to Plan and sun") { model.section = .plan }
                        .buttonStyle(GreenButtonStyle())
                }
            }
        }
    }
}

// MARK: - Sidebar

struct Sidebar: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 2) {
                Text(model.site?.name ?? "Garden")
                    .font(.system(size: 22, weight: .bold))
                    .foregroundStyle(Theme.ink)
                Text(model.site?.place ?? "")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Theme.ink2)
            }
            .padding(.top, 48)
            .padding(.bottom, 20)

            VStack(spacing: 4) {
                ForEach(Section.allCases) { NavRow(section: $0) }
            }

            ScrollView {
                context
                    .padding(.top, 24)
            }
            .scrollIndicators(.never)

            Spacer(minLength: 12)
            SaveStatus()
                .padding(.bottom, 16)
        }
        .padding(.horizontal, 16)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(Theme.sidebar)
    }

    @ViewBuilder private var context: some View {
        switch model.section {
        case .plan, .walk: BedSunList()
        case .season: FrostCard()
        case .plants: PlantCounts()
        }
    }
}

struct NavRow: View {
    @Environment(GardenModel.self) private var model
    let section: Section

    var body: some View {
        let on = model.section == section
        Button { withAnimation(.snappy(duration: 0.2)) { model.section = section } } label: {
            HStack(spacing: 10) {
                Image(systemName: section.symbol)
                    .font(.system(size: 15, weight: .semibold))
                    .frame(width: 22)
                Text(section.title)
                    .font(.system(size: 15, weight: on ? .semibold : .medium))
                Spacer()
            }
            .foregroundStyle(on ? .white : Theme.sidebarInk)
            .padding(.horizontal, 12)
            .frame(height: 44)
            .background(on ? Theme.green : .clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .keyboardShortcut(section.shortcut, modifiers: .command)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// Plan sidebar: every bed with its hours for the chosen month.
struct BedSunList: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionLabel("Beds · \(Theme.monthName(model.month)) sun")
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(model.beds.sorted { Theme.natural($0.id, $1.id) }) { bed in
                    let hours = model.garden?.hours(bed.id, month: model.month) ?? 0
                    let on = model.selectedBed == bed.id
                    Button { model.selectedBed = bed.id } label: {
                        HStack(spacing: 8) {
                            RoundedRectangle(cornerRadius: 4).fill(Theme.sunFill(hours)).frame(width: 14, height: 14)
                            Text(bed.id).font(.system(size: 13, weight: .bold))
                            Spacer(minLength: 0)
                            Text(String(format: "%.1f", hours))
                                .font(.system(size: 13, weight: .medium, design: .rounded))
                                .monospacedDigit()
                                .foregroundStyle(Theme.ink2)
                        }
                        .foregroundStyle(Theme.ink)
                        .padding(.horizontal, 10)
                        .frame(height: 34)
                        .background(on ? .white : .white.opacity(0.45), in: RoundedRectangle(cornerRadius: 10))
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(on ? Theme.green : .clear, lineWidth: 1.5))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(String(format: "Bed %@, %.1f hours", bed.id, hours))
                }
            }
        }
    }
}

/// Season sidebar: the frost dates that bound the plan.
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
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white.opacity(0.7), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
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

/// Plants sidebar: how many plants of each height, and seeds still to get.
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
    }
}

// MARK: - Save status

/// Where edits go and whether they made it: saved, saving, or why not.
struct SaveStatus: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let (text, symbol, color): (String, String, Color) = switch model.saveState {
        case .idle: ("Saves to \(model.repository.name)", "externaldrive", Theme.ink3)
        case .pending, .saving: ("Saving…", "arrow.triangle.2.circlepath", Theme.ink2)
        case let .saved(date): ("Saved \(date.formatted(date: .omitted, time: .shortened)) to \(model.repository.name)",
                                "checkmark.circle", Theme.green)
        case .readOnly: ("Read-only: \(model.repository.name)", "lock", Theme.ink3)
        case let .failed(why): ("Not saved: \(why)", "exclamationmark.triangle.fill", .red)
        }
        Label(text, systemImage: symbol)
            .labelStyle(.titleAndIcon)
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(color)
            .lineLimit(2)
            .truncationMode(.tail)
            .help(text)
            .contentTransition(.symbolEffect(.replace))
            .animation(.snappy, value: model.saveState)
    }
}
