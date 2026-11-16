import AppKit
import Charts
import GardenKit
import SwiftUI

/// The Sun map's right column: the selected bed, then What fits where.
/// Kept as one view so S2 can move it into `.inspector` unchanged.
struct SunMapInspector: View {
    var body: some View {
        VStack(spacing: 20) {
            BedSunCard()
            WhatFitsCard()
        }
    }
}

// MARK: - Bed card

struct BedSunCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        if let id = model.selectedBed, let bed = model.beds.first(where: { $0.id == id }) {
            let hours = model.sunHours(id) ?? 0
            VStack(alignment: .leading, spacing: 18) {
                header(bed, hours: hours)
                bigNumber(hours)
                MonthlyBars(bed: id)
                    .frame(height: 140)
                SunWindowStrip(bed: id)
                growing(id)
                lightNote(id)
                HStack(spacing: 10) {
                    Button { model.newJournalEntry(bed: bed.id) } label: {
                        Label("Journal entry", systemImage: "square.and.pencil").frame(maxWidth: .infinity, minHeight: 28)
                    }
                    .disabled(!model.canEdit)
                    .help("Write a journal entry for bed \(bed.id)")
                    Button { model.section = .walk } label: {
                        Label("See in 3D", systemImage: "cube.fill")
                    }
                    .buttonStyle(GreenButtonStyle(full: true))
                }
            }
            .card()
        } else {
            Text("Select a bed on the plan")
                .font(.system(size: 14)).foregroundStyle(Theme.ink2)
                .frame(maxWidth: .infinity, minHeight: 120)
                .card()
        }
    }

    private func header(_ bed: Bed, hours: Double) -> some View {
        let height = model.planting?.bed(bed.id)?.height
        return HStack(alignment: .top, spacing: 12) {
            BedChip(id: bed.id, fill: Theme.sunFill(hours), text: Theme.sunText(hours), size: 52)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 8) {
                    Text("Bed \(bed.id)").font(.system(size: 20, weight: .bold)).foregroundStyle(Theme.ink)
                    Text(SunScale.step(hours).name)
                        .font(.system(size: 11, weight: .semibold))
                        .padding(.horizontal, 7).padding(.vertical, 2)
                        .foregroundStyle(Theme.warnInk)
                        .background(Theme.warn, in: Capsule())
                }
                Text("\(height.map { $0.rawValue.capitalized + " crops" } ?? "No height set") · \(bed.sizeText)")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            Spacer(minLength: 0)
            Menu {
                Button("New journal entry") { model.newJournalEntry(bed: bed.id) }.disabled(!model.canEdit)
                Button("Show in 3D") { model.section = .walk }
                Button("Copy sun hours") { copyHours(bed.id) }
            } label: {
                Image(systemName: "ellipsis")
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .fixedSize()
            .accessibilityLabel("More for bed \(bed.id)")
        }
    }

    private func bigNumber(_ hours: Double) -> some View {
        HStack(alignment: .center, spacing: 12) {
            Text(SunFormat.hours(hours))
                .font(Theme.number(56)).monospacedDigit()
                .foregroundStyle(Theme.ink)
                .contentTransition(.numericText())
            Text(model.date.isStoredDay
                 ? "hours of sun a day\nin \(Theme.monthName(model.month))"
                 : "hours of sun\non \(model.date.date.formatted(.dateTime.month(.wide).day()))")
                .font(.system(size: 15)).foregroundStyle(Theme.ink2)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func growing(_ id: String) -> some View {
        let slot = model.garden?.plan(for: id)?[model.season]
        let plants = model.plants.filter { $0.bed == id && $0.season == model.season }
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                SectionLabel("Growing this season")
                Spacer()
                Button("All plants") { model.section = .plants }
                    .buttonStyle(.link)
                    .font(.system(size: 13, weight: .semibold))
            }
            if let slot, slot.crop != nil || slot.note != nil {
                Text("\(model.season.rawValue.capitalized) plan: \(slot.label)")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            if plants.isEmpty {
                Text("Nothing planned")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink3)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(12)
                    .background(Theme.field, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            }
            ForEach(plants) { plant in
                Button {
                    model.selectedPlant = plant.id
                    model.section = .plants
                } label: {
                    HStack(spacing: 10) {
                        Image(systemName: "leaf.fill").foregroundStyle(Theme.green)
                            .frame(width: 30, height: 30)
                            .background(Theme.greenSoft, in: RoundedRectangle(cornerRadius: 8))
                        VStack(alignment: .leading, spacing: 1) {
                            Text(plant.name).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.ink)
                            if !plant.variety.isEmpty {
                                Text(plant.variety).font(.system(size: 12)).foregroundStyle(Theme.ink2)
                            }
                        }
                        Spacer()
                        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.ink3)
                    }
                    .padding(10)
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Theme.line))
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityHint("Opens the plant")
            }
        }
    }

    @ViewBuilder
    private func lightNote(_ id: String) -> some View {
        if let note = model.garden?.sunByTimeOfDay[id]?[model.month]?.lightNote {
            Label { Text(note).fixedSize(horizontal: false, vertical: true) } icon: { Image(systemName: "lightbulb").foregroundStyle(Color(hex: 0xE11D48)) }
                .font(.system(size: 13))
                .foregroundStyle(Theme.ink2)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(12)
                .background(Theme.field, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
    }

    private func copyHours(_ id: String) {
        guard let csv = model.garden?.sunHoursCSV() else { return }
        let lines = csv.split(separator: "\n")
        let text = ([lines.first] + [lines.first { $0.hasPrefix("\(id),") }]).compactMap { $0 }.joined(separator: "\n")
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text + "\n", forType: .string)
    }
}

// MARK: - Monthly bars

struct MonthlyBars: View {
    @Environment(GardenModel.self) private var model
    let bed: String

    private struct Entry: Identifiable {
        let index: Int, month: Int, hours: Double
        var id: Int { index }
        var name: String { Theme.shortMonth(month) }
    }

    var body: some View {
        let entries = (model.garden?.months ?? []).enumerated().map { i, m in
            Entry(index: i, month: m, hours: model.garden?.hours(bed, month: m) ?? 0)
        }
        Chart {
            ForEach(entries) { e in
                BarMark(x: .value("Month", e.name), y: .value("Hours", e.hours), width: .ratio(0.62))
                    .foregroundStyle(Theme.sunFill(e.hours))
                    .cornerRadius(2)
                    .accessibilityLabel("Bed \(bed), \(Theme.monthName(e.month))")
                    .accessibilityValue("\(SunFormat.hours(e.hours)) hours")
            }
            RuleMark(y: .value("Full sun", SunScale.fullSunHours))
                .foregroundStyle(Theme.green)
                .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 3]))
                .annotation(position: .top, alignment: .trailing, spacing: 1) {
                    Text("full sun").font(.system(size: 10, design: .monospaced)).foregroundStyle(Theme.green)
                }
        }
        .chartYScale(domain: 0...max(10, (entries.map(\.hours).max() ?? 0).rounded(.up)))
        .chartYAxis {
            AxisMarks(position: .leading, values: [0, 3, 6, 9]) { _ in
                AxisValueLabel().font(.system(size: 10, design: .monospaced))
            }
        }
        .chartXAxis {
            AxisMarks { _ in AxisValueLabel().font(.system(size: 10, design: .monospaced)) }
        }
        .chartOverlay { proxy in
            GeometryReader { geo in
                if let plot = proxy.plotFrame, let selected = entries.first(where: { $0.index == model.monthIndex }),
                   let x = proxy.position(forX: selected.name), let top = proxy.position(forY: selected.hours),
                   let bottom = proxy.position(forY: 0.0) {
                    let frame = geo[plot]
                    let width = frame.width / CGFloat(max(entries.count, 1)) * 0.62
                    RoundedRectangle(cornerRadius: 2)
                        .stroke(Theme.ink, lineWidth: 2)
                        .frame(width: width + 2, height: max(bottom - top, 2) + 2)
                        .position(x: frame.minX + x, y: frame.minY + (top + bottom) / 2)
                        .allowsHitTesting(false)
                }
                Rectangle().fill(.clear).contentShape(Rectangle())
                    .onTapGesture { location in
                        guard let plot = proxy.plotFrame else { return }
                        let x = location.x - geo[plot].minX
                        if let name: String = proxy.value(atX: x), let e = entries.first(where: { $0.name == name }) {
                            withAnimation(.easeInOut(duration: 0.35)) { model.monthIndex = e.index }
                        }
                    }
            }
        }
    }
}

// MARK: - When the sun hits

struct SunWindowStrip: View {
    @Environment(GardenModel.self) private var model
    let bed: String

    var body: some View {
        let window = model.sunMap.window(bed, model.date)
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("When the sun hits").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.ink)
                Spacer()
                Text(rangeText(window)).font(.system(size: 12, design: .monospaced)).foregroundStyle(Theme.ink2)
            }
            HStack(spacing: 2) {
                ForEach(0..<SunWindow.cellCount, id: \.self) { i in
                    let lit = window?.cells[safe: i] ?? false
                    RoundedRectangle(cornerRadius: 2)
                        .fill(lit ? Color(hex: 0xF97316) : Theme.line)
                        .frame(height: 22)
                }
            }
            .opacity(window == nil ? 0.4 : 1)
            .animation(.easeInOut(duration: 0.35), value: window)
            HStack {
                ForEach(["5a", "9a", "1p", "5p", "9p"], id: \.self) { t in
                    Text(t).font(.system(size: 10, design: .monospaced)).foregroundStyle(Theme.ink3)
                    if t != "9p" { Spacer() }
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText(window))
        .task(id: "\(bed)-\(model.date.hashValue)") { model.sunMap.requestWindow(bed, model.date) }
    }

    private func rangeText(_ w: SunWindow?) -> String {
        guard let w else { return "…" }
        guard let first = w.first, let last = w.last else { return "No direct sun" }
        return "\(SunFormat.clock(first)) – \(SunFormat.clock(last))"
    }

    private func accessibilityText(_ w: SunWindow?) -> String {
        guard let w else { return "Working out when the sun hits" }
        guard let first = w.first, let last = w.last else { return "No direct sun" }
        return "In sun from \(SunFormat.clock(first)) to \(SunFormat.clock(last))"
    }
}

// MARK: - What fits where

struct WhatFitsCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let fits = model.garden.map { $0.seedFits(hours: model.sunHoursByBed, needs: $0.sunNeeds) } ?? []
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text("What fits where").font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.ink)
                Text("From your seed library · \(Theme.monthName(model.month)) sun")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            if fits.isEmpty {
                Text("No sun needs in the data yet").font(.system(size: 13)).foregroundStyle(Theme.ink3)
            }
            ForEach(Array(fits.enumerated()), id: \.element.family) { i, fit in
                if i > 0 { Divider() }
                row(fit)
            }
        }
        .card()
    }

    private func row(_ fit: CropFit) -> some View {
        let top = Array(fit.beds.prefix(4))
        let selected = model.selectedBed.flatMap { id in fit.beds.first { $0.id == id } }
        let extra = selected.flatMap { s in top.contains { $0.id == s.id } ? nil : s }
        return HStack(alignment: .top, spacing: 12) {
            Image(systemName: "leaf.fill")
                .foregroundStyle(Color(hex: 0xF97316))
                .frame(width: 32, height: 32)
                .background(Color(hex: 0xF97316).opacity(0.14), in: RoundedRectangle(cornerRadius: 9))
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(Self.familyName(fit.family)).font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.ink)
                    Text("needs \(fit.need.rangeText) h").font(.system(size: 12, design: .monospaced)).foregroundStyle(Theme.ink2)
                    if fit.height == .tall { HeightBadge(height: .tall) }
                }
                if !fit.varieties.isEmpty {
                    Text(fit.varieties.joined(separator: ", ")).font(.system(size: 12)).foregroundStyle(Theme.ink2)
                } else {
                    Text("None on hand · wanted").font(.system(size: 12)).foregroundStyle(Theme.ink3)
                }
                if fit.beds.isEmpty {
                    Text(fit.height == .tall ? "No tall bed fits this month" : "No bed fits this month")
                        .font(.system(size: 12)).foregroundStyle(Theme.ink3)
                } else {
                    FlowChips(chips: top.map { ($0.id, $0.hours, $0.id == model.selectedBed) }
                              + (extra.map { [($0.id, $0.hours, true)] } ?? [])) { id in
                        withAnimation(.snappy) { model.selectedBed = id }
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
    }

    static func familyName(_ family: String) -> String {
        switch family {
        case "tomato": "Tomatoes"
        case "pepper": "Peppers"
        case "bean": "Beans"
        case "brassica": "Brassicas"
        case "lettuce": "Lettuce"
        default: family.prefix(1).uppercased() + family.dropFirst()
        }
    }
}

/// Bed chips "A6 9.8" that wrap; the selected bed is dark.
struct FlowChips: View {
    let chips: [(id: String, hours: Double, dark: Bool)]
    let onTap: (String) -> Void

    var body: some View {
        let rows = stride(from: 0, to: chips.count, by: 4).map { Array(chips[$0..<min($0 + 4, chips.count)]) }
        VStack(alignment: .leading, spacing: 6) {
            ForEach(rows.indices, id: \.self) { r in
                HStack(spacing: 6) {
                    ForEach(rows[r], id: \.id) { chip in
                        Button { onTap(chip.id) } label: {
                            Text("\(chip.id) \(SunFormat.hours(chip.hours))")
                                .font(.system(size: 12, weight: .medium, design: .monospaced))
                                .foregroundStyle(chip.dark ? Theme.background : Theme.ink)
                                .padding(.horizontal, 8).padding(.vertical, 4)
                                .background(chip.dark ? Theme.ink : Theme.field, in: RoundedRectangle(cornerRadius: 6))
                                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Theme.line, lineWidth: chip.dark ? 0 : 1))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Bed \(chip.id), \(SunFormat.hours(chip.hours)) hours")
                    }
                }
            }
        }
    }
}
