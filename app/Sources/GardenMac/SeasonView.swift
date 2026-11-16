import GardenKit
import SwiftUI

/// Season (MacSeason board): the editable plan table, a map coloured by height class for
/// the chosen season, and a summary of how much is planted.
struct SeasonView: View {
    @Environment(GardenModel.self) private var model
    @State private var focus: GardenSeason = .summer

    private var plans: [SeasonPlan.BedPlan] {
        (model.planting?.beds ?? []).sorted { Theme.natural($0.id, $1.id) }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                ScreenHeader(subtitle: "Season plan \(String(model.planting?.year ?? 0)) · type a crop, or rest a bed",
                             title: "Season calendar") {
                    PillSegments(options: GardenSeason.allCases, selection: $focus, width: 110) { $0.rawValue.capitalized }
                }
                HStack(alignment: .top, spacing: 20) {
                    table
                    VStack(spacing: 20) {
                        mapCard
                        summaryCard
                        FrostCard()
                    }
                    .frame(width: 380)
                }
            }
            .padding(.horizontal, 24)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .disabled(!model.canEdit)
        .onAppear { focus = model.season }
    }

    // MARK: Table

    private var table: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Color.clear.frame(width: 52, height: 1)
                ForEach(GardenSeason.allCases) { season in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(season.rawValue.capitalized)
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(Theme.ink)
                        Text(subline(season))
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(Theme.ink2)
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                    .onTapGesture { withAnimation(.snappy) { focus = season } }
                }
            }
            .padding(.bottom, 10)
            ForEach(plans) { plan in
                Divider().overlay(Theme.line)
                row(plan)
            }
        }
        .card(padding: 16)
    }

    private func subline(_ season: GardenSeason) -> String {
        let frost = model.site?.frost
        switch season {
        case .spring: return "Mar to May" + (frost.map { " · last frost \(Theme.frostDate($0.lastSpring))" } ?? "")
        case .summer: return "Jun to Aug"
        case .fall: return "Sep to Oct" + (frost.map { " · first frost \(Theme.frostDate($0.firstFall))" } ?? "")
        }
    }

    private func row(_ plan: SeasonPlan.BedPlan) -> some View {
        let selected = model.selectedBed == plan.id
        return HStack(alignment: .center, spacing: 8) {
            Menu {
                Picker("Height", selection: Binding(
                    get: { model.planting?.bed(plan.id)?.height ?? plan.height },
                    set: { h in model.updatePlan(plan.id, "Height") { $0.height = h } })) {
                    ForEach(HeightClass.allCases.reversed(), id: \.self) { Text($0.rawValue.capitalized).tag($0) }
                }
                .pickerStyle(.inline)
            } label: {
                BedChip(id: plan.id, fill: Theme.heightFill(plan.height), text: Theme.heightText(plan.height), size: 42)
            }
            .menuStyle(.button)
            .buttonStyle(.plain)
            .menuIndicator(.hidden)
            .frame(width: 52)
            .help("\(plan.height.rawValue.capitalized) crops · click to change")
            .accessibilityLabel("Bed \(plan.id), \(plan.height.rawValue) crops")
            ForEach(GardenSeason.allCases) { season in
                SlotCell(bed: plan.id, season: season, focused: season == focus)
            }
        }
        .padding(.vertical, 6)
        .frame(minHeight: 54)
        .background(selected ? Theme.greenRow.opacity(0.6) : .clear, in: RoundedRectangle(cornerRadius: 12))
        .contentShape(Rectangle())
        .simultaneousGesture(TapGesture().onEnded { model.selectedBed = plan.id })
    }

    // MARK: Map

    private var mapCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel("\(focus.rawValue.capitalized) · by crop height")
            GardenMap(beds: model.beds, selected: model.selectedBed, inset: 6,
                      fill: { bed in
                          let plan = model.planting?.bed(bed.id)
                          return plan.map { $0[focus].resting ? Theme.restFill : Theme.heightFill($0.height) } ?? Theme.restFill
                      },
                      onTap: { model.selectedBed = $0 }) { bed, _ in
                let plan = model.planting?.bed(bed.id)
                let resting = plan?[focus].resting ?? true
                Text(bed.id)
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(resting ? Theme.restText : Theme.heightText(plan?.height))
                    .accessibilityLabel("Bed \(bed.id), " + (resting ? "resting" : "\(plan?.height.rawValue ?? "") crops"))
            }
            .frame(height: 200)
            .animation(.easeInOut(duration: 0.35), value: focus)
            HStack(spacing: 12) {
                ForEach([HeightClass.tall, .medium, .short], id: \.self) { swatch(Theme.heightFill($0), $0.rawValue.capitalized) }
                swatch(Theme.restFill, "Resting")
            }
        }
        .card()
    }

    private func swatch(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 3).fill(color).frame(width: 12, height: 12)
            Text(label).font(.system(size: 11, weight: .medium)).foregroundStyle(Theme.ink2)
        }
    }

    // MARK: Summary

    private var summaryCard: some View {
        let planted = plans.filter { !$0[focus].resting }
        let total = max(plans.count, 1)
        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text("\(planted.count)")
                    .font(Theme.number(52))
                    .foregroundStyle(Theme.ink)
                    .contentTransition(.numericText(value: Double(planted.count)))
                Text("of \(plans.count) beds planted in \(focus.rawValue)")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Theme.ink2)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.line)
                    Capsule().fill(Theme.green)
                        .frame(width: geo.size.width * CGFloat(planted.count) / CGFloat(total))
                }
            }
            .frame(height: 8)
            HStack(spacing: 8) {
                ForEach([HeightClass.tall, .medium, .short], id: \.self) { h in
                    let n = planted.filter { $0.height == h }.count
                    Text("\(h.rawValue.capitalized) · \(n)")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Theme.heightText(h))
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Theme.heightFill(h), in: Capsule())
                }
                let resting = plans.count - planted.count
                if resting > 0 {
                    Text("Resting · \(resting)")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Theme.restText)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Theme.restFill, in: Capsule())
                }
            }
            Text(note(focus))
                .font(.system(size: 13))
                .foregroundStyle(Theme.ink2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .card()
        .animation(.snappy(duration: 0.3), value: focus)
    }

    private func note(_ season: GardenSeason) -> String {
        let frost = model.site?.frost
        switch season {
        case .spring:
            return "Cool crops and transplants go out after the last frost on \(frost.map { Theme.frostDate($0.lastSpring) } ?? "the frost date"). Tall crops stay on the north-west side."
        case .summer:
            return "The sunniest months. Tall crops sit where their shade falls on paths, not on neighbours."
        case .fall:
            return "Plant fall crops by late summer; everything left comes out by the first frost on \(frost.map { Theme.frostDate($0.firstFall) } ?? "the frost date")."
        }
    }
}

/// One bed × season: a text field for the crop (or the resting note) and a rest toggle.
struct SlotCell: View {
    @Environment(GardenModel.self) private var model
    let bed: String
    let season: GardenSeason
    var focused = false

    var body: some View {
        let slot = model.planting?.bed(bed)?[season] ?? .rest
        let missing = !slot.resting && (slot.crop ?? "").trimmingCharacters(in: .whitespaces).isEmpty
        HStack(alignment: .center, spacing: 6) {
            TextField(slot.resting ? "Rest note" : "Crop", text: Binding(
                get: { (slot.resting ? slot.note : slot.crop) ?? "" },
                set: { text in
                    model.updatePlan(bed, season.rawValue.capitalized) {
                        if $0[season].resting { $0[season].note = text.isEmpty ? nil : text }
                        else { $0[season].crop = text }
                    }
                }), axis: .vertical)
                .textFieldStyle(.plain)
                .font(.system(size: 13, weight: slot.resting ? .regular : .medium))
                .lineLimit(1...3)
                .foregroundStyle(slot.resting ? Theme.ink3 : Theme.ink)
                .italic(slot.resting)
            Button {
                model.updatePlan(bed, "\(season.rawValue.capitalized) rest") {
                    let s = $0[season]
                    // Keep the text: a crop becomes the rest note and back.
                    $0[season] = s.resting ? SeasonPlan.Slot(crop: s.note ?? "")
                                           : SeasonPlan.Slot(resting: true, note: s.crop)
                }
            } label: {
                Image(systemName: slot.resting ? "moon.zzz.fill" : "moon.zzz")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(slot.resting ? Theme.ink2 : Theme.ink3.opacity(0.7))
            }
            .buttonStyle(.plain)
            .help(slot.resting ? "Plant this bed" : "Rest this bed")
        }
        .padding(.horizontal, 10).padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 42, alignment: .leading)
        .background(background(slot: slot, missing: missing), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous)
            .stroke(missing ? Color.red.opacity(0.6) : focused ? Theme.green.opacity(0.35) : .clear, lineWidth: 1.5))
        .animation(.snappy(duration: 0.25), value: focused)
        .accessibilityLabel("Bed \(bed), \(season.rawValue)")
    }

    private func background(slot: SeasonPlan.Slot, missing: Bool) -> Color {
        if missing { return Color.red.opacity(0.08) }
        if slot.resting { return Theme.restFill.opacity(0.6) }
        return focused ? Theme.greenRow : Theme.field
    }
}
