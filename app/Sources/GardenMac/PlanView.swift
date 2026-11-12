import GardenKit
import SwiftUI

/// Plan and sun (MacPlan board): the beds to scale coloured by sun, a month × bed heat
/// grid, and an inspector for the selected bed.
struct PlanView: View {
    @Environment(GardenModel.self) private var model
    @FocusState private var gridFocused: Bool

    private var bedIDs: [String] { model.beds.map(\.id).sorted(by: Theme.natural) }

    var body: some View {
        @Bindable var model = model
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                ScreenHeader(subtitle: "\(model.site?.place ?? "") · \(Theme.monthName(model.month)) sun",
                             title: "Plan and sun") {
                    PillSegments(options: Array(model.garden?.months.indices ?? 0..<0),
                                 selection: $model.monthIndex, width: 52) { i in
                        Theme.shortMonth(model.garden?.months[i] ?? 6)
                    }
                }
                HStack(alignment: .top, spacing: 20) {
                    VStack(spacing: 20) {
                        planCard
                        heatCard
                    }
                    BedInspector()
                        .frame(width: 264)
                }
            }
            .padding(.horizontal, 24)
            .padding(.top, 36)
            .padding(.bottom, 24)
        }
        .focusable()
        .focused($gridFocused)
        .focusEffectDisabled()
        .onKeyPress(.leftArrow) { moveBed(-1) }
        .onKeyPress(.rightArrow) { moveBed(1) }
        .onKeyPress(.upArrow) { moveMonth(-1) }
        .onKeyPress(.downArrow) { moveMonth(1) }
        .onAppear { gridFocused = true }
    }

    // MARK: Plan

    private var planCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                SectionLabel("Plan · hours of sun a day in \(Theme.monthName(model.month))")
                Spacer()
                SunLegend()
            }
            GardenMap(beds: model.beds, selected: model.selectedBed, inset: 8,
                      fill: { Theme.sunFill(hours($0.id)) },
                      onTap: { model.selectedBed = $0 }) { bed, scale in
                let h = hours(bed.id)
                VStack(spacing: 0) {
                    Text(bed.id).font(.system(size: 13, weight: .bold))
                    Text(String(format: "%.1f h", h))
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .opacity(bed.minSide * scale > 46 ? 0.85 : 0)
                }
                .foregroundStyle(Theme.sunText(h))
                .accessibilityLabel(String(format: "Bed %@, %@, %.1f hours", bed.id, Theme.monthName(model.month), h))
            }
            .frame(height: 290)
            .animation(.easeInOut(duration: 0.35), value: model.monthIndex)
        }
        .card()
    }

    // MARK: Heat grid

    private var heatCard: some View {
        let months = model.garden?.months ?? []
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                SectionLabel("Sun hours by month")
                Spacer()
                Text("Click a cell, or use the arrow keys")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Theme.ink3)
            }
            Grid(horizontalSpacing: 4, verticalSpacing: 4) {
                GridRow {
                    Color.clear.frame(width: 36, height: 16)
                    ForEach(bedIDs, id: \.self) { id in
                        Text(id)
                            .font(.system(size: 12, weight: model.selectedBed == id ? .heavy : .semibold))
                            .foregroundStyle(model.selectedBed == id ? Theme.ink : Theme.ink2)
                            .frame(maxWidth: .infinity)
                    }
                }
                ForEach(months.indices, id: \.self) { i in
                    GridRow {
                        Text(Theme.shortMonth(months[i]))
                            .font(.system(size: 12, weight: i == model.monthIndex ? .heavy : .semibold))
                            .foregroundStyle(i == model.monthIndex ? Theme.ink : Theme.ink2)
                            .frame(width: 36, alignment: .leading)
                        ForEach(bedIDs, id: \.self) { id in
                            heatCell(bed: id, monthIndex: i, month: months[i])
                        }
                    }
                }
            }
        }
        .card()
    }

    private func heatCell(bed: String, monthIndex: Int, month: Int) -> some View {
        let h = model.garden?.hours(bed, month: month) ?? 0
        let selected = bed == model.selectedBed && monthIndex == model.monthIndex
        let inCross = bed == model.selectedBed || monthIndex == model.monthIndex
        return Text(String(format: "%.1f", h))
            .font(.system(size: 12, weight: selected ? .heavy : .semibold, design: .rounded))
            .monospacedDigit()
            .foregroundStyle(Theme.sunText(h))
            .frame(maxWidth: .infinity, minHeight: 34)
            .background(Theme.sunFill(h).opacity(model.selectedBed == nil || inCross ? 1 : 0.82),
                        in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .stroke(Theme.ink, lineWidth: selected ? 2.5 : 0)
            }
            .contentShape(Rectangle())
            .onTapGesture {
                withAnimation(.snappy(duration: 0.25)) {
                    model.selectedBed = bed
                    model.monthIndex = monthIndex
                }
                gridFocused = true
            }
            .accessibilityElement()
            .accessibilityLabel(String(format: "Bed %@, %@, %.1f hours", bed, Theme.monthName(month), h))
            .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    }

    // MARK: Keys

    private func moveBed(_ step: Int) -> KeyPress.Result {
        guard !bedIDs.isEmpty else { return .ignored }
        let i = bedIDs.firstIndex(of: model.selectedBed ?? "") ?? 0
        withAnimation(.snappy(duration: 0.2)) { model.selectedBed = bedIDs[(i + step + bedIDs.count) % bedIDs.count] }
        return .handled
    }

    private func moveMonth(_ step: Int) -> KeyPress.Result {
        let count = model.garden?.months.count ?? 0
        guard count > 0 else { return .ignored }
        withAnimation(.snappy(duration: 0.2)) { model.monthIndex = min(max(model.monthIndex + step, 0), count - 1) }
        return .handled
    }

    private func hours(_ bed: String) -> Double { model.garden?.hours(bed, month: model.month) ?? 0 }
}

/// The five sun-ramp swatches.
struct SunLegend: View {
    var body: some View {
        HStack(spacing: 10) {
            ForEach(Theme.sunLegend, id: \.label) { item in
                HStack(spacing: 4) {
                    RoundedRectangle(cornerRadius: 3).fill(Theme.sunFill(item.hours)).frame(width: 12, height: 12)
                    Text(item.label).font(.system(size: 11, weight: .medium)).foregroundStyle(Theme.ink2)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Inspector

/// The selected bed: its sun this month, across the season, and what grows there.
struct BedInspector: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        if let id = model.selectedBed, let bed = model.beds.first(where: { $0.id == id }) {
            content(bed)
        } else {
            Text("Pick a bed on the plan.")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(Theme.ink2)
                .frame(maxWidth: .infinity, minHeight: 200)
                .card()
        }
    }

    private func content(_ bed: Bed) -> some View {
        let months = model.garden?.months ?? []
        let hours = model.garden?.hours(bed.id, month: model.month) ?? 0
        let plan = model.planting?.bed(bed.id)
        let slot = plan?[model.season]
        return VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 12) {
                BedChip(id: bed.id, fill: Theme.sunFill(hours), text: Theme.sunText(hours), size: 56)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Bed \(bed.id)").font(.system(size: 20, weight: .bold)).foregroundStyle(Theme.ink)
                    Text("\(plan.map { $0.height.rawValue.capitalized + " crops · " } ?? "")\(bed.sizeText)")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Theme.ink2)
                }
            }

            VStack(alignment: .leading, spacing: 0) {
                Text(String(format: "%.1f", hours))
                    .font(Theme.number(52))
                    .foregroundStyle(Theme.ink)
                    .contentTransition(.numericText(value: hours))
                Text("hours of sun a day in \(Theme.monthName(model.month))")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Theme.ink2)
            }
            .accessibilityElement(children: .combine)

            HStack(alignment: .bottom, spacing: 5) {
                ForEach(months.indices, id: \.self) { i in
                    let h = model.garden?.hours(bed.id, month: months[i]) ?? 0
                    let on = i == model.monthIndex
                    VStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                            .fill(Theme.sunFill(h))
                            .frame(height: max(h * 9, 4))
                            .overlay(RoundedRectangle(cornerRadius: 5).stroke(Theme.ink, lineWidth: on ? 2 : 0))
                        Text(String(Theme.shortMonth(months[i]).prefix(1)))
                            .font(.system(size: 11, weight: on ? .heavy : .semibold))
                            .foregroundStyle(on ? Theme.ink : Theme.ink3)
                    }
                    .frame(maxWidth: .infinity)
                    .contentShape(Rectangle())
                    .onTapGesture { withAnimation(.snappy) { model.monthIndex = i } }
                    .accessibilityElement()
                    .accessibilityLabel(String(format: "%@, %.1f hours", Theme.monthName(months[i]), h))
                }
            }
            .frame(height: 140, alignment: .bottom)

            VStack(alignment: .leading, spacing: 6) {
                SectionLabel("Growing in \(model.season.rawValue)")
                Text(slot.map { $0.resting ? "Resting\($0.note.map { " · " + $0 } ?? "")" : ($0.crop ?? "Nothing planned") }
                     ?? "Nothing planned")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Theme.greenDeep)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.greenSoft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))

            VStack(alignment: .leading, spacing: 8) {
                ForEach(notes(bed), id: \.self) { note in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Circle().fill(Theme.sun).frame(width: 6, height: 6)
                        Text(note).font(.system(size: 13)).foregroundStyle(Theme.ink2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

            Button { model.section = .walk } label: {
                Label("See it in the walkthrough", systemImage: "figure.walk")
            }
            .buttonStyle(GreenButtonStyle(full: true))
        }
        .card()
        .animation(.snappy(duration: 0.25), value: model.selectedBed)
        .animation(.snappy(duration: 0.25), value: model.monthIndex)
    }

    /// When the light comes, and how many plants are placed here.
    private func notes(_ bed: Bed) -> [String] {
        var out: [String] = []
        if let tod = model.garden?.sunByTimeOfDay[bed.id]?[model.month], let best = tod.bins.indices.max(by: { tod.bins[$0] < tod.bins[$1] }) {
            out.append(String(format: "Most light %@ (%.1f h)", SunByTimeOfDay.windows[best].lowercased(), tod.bins[best]))
        }
        let count = model.garden?.plants(in: bed.id).count ?? 0
        out.append(count == 0 ? "No plants placed here yet" : "\(count) plant\(count == 1 ? "" : "s") placed here")
        return out
    }
}
