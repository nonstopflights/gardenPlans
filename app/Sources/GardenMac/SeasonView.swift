import GardenKit
import SwiftUI

/// The season plan as an editable grid: one row per bed, its height class, and the crop
/// (or rest) for spring, summer and fall.
struct SeasonView: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header
                Grid(alignment: .leading, horizontalSpacing: 10, verticalSpacing: 6) {
                    GridRow {
                        Text("Bed")
                        Text("Height")
                        ForEach(GardenSeason.allCases) { Text($0.rawValue.capitalized) }
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Theme.ink3)
                    Divider()
                    ForEach(model.planting?.beds.sorted(by: natural) ?? []) { plan in
                        row(plan)
                    }
                }
                .padding(16)
                .background(Theme.sheet, in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Theme.line))
            }
            .padding(24)
        }
        .disabled(!model.canEdit)
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Season plan \(String(model.planting?.year ?? 0))")
                    .font(.system(size: 26, weight: .semibold))
                    .foregroundStyle(Theme.ink)
                Text("Type a crop, or press the moon to rest the bed. Changes save automatically and undo with ⌘Z.")
                    .font(.callout)
                    .foregroundStyle(Theme.ink2)
            }
            Spacer()
            let counts = Dictionary(grouping: model.planting?.beds ?? [], by: \.height).mapValues(\.count)
            HStack(spacing: 6) {
                ForEach(HeightClass.allCases.reversed(), id: \.self) { h in
                    HStack(spacing: 4) { HeightBadge(height: h); Text("\(counts[h] ?? 0)").monospacedDigit() }
                }
            }
            .font(.callout)
        }
    }

    private func natural(_ a: SeasonPlan.BedPlan, _ b: SeasonPlan.BedPlan) -> Bool {
        a.id.localizedStandardCompare(b.id) == .orderedAscending
    }

    @ViewBuilder
    private func row(_ plan: SeasonPlan.BedPlan) -> some View {
        let selected = model.selectedBed == plan.id
        GridRow(alignment: .firstTextBaseline) {
            Button(plan.id) { model.selectedBed = plan.id }
                .buttonStyle(.plain)
                .font(.body.monospaced().weight(.semibold))
                .foregroundStyle(selected ? Theme.sun : Theme.ink)
                .frame(width: 36, alignment: .leading)
            Picker("Height of \(plan.id)", selection: Binding(
                get: { model.planting?.bed(plan.id)?.height ?? plan.height },
                set: { h in model.updatePlan(plan.id, "Height") { $0.height = h } })) {
                ForEach(HeightClass.allCases, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
            }
            .labelsHidden()
            .frame(width: 96)
            ForEach(GardenSeason.allCases) { season in
                SlotCell(bed: plan.id, season: season)
            }
        }
    }
}

/// One bed × season: a text field for the crop (or the resting note) and a rest toggle.
struct SlotCell: View {
    @Environment(GardenModel.self) private var model
    let bed: String
    let season: GardenSeason

    var body: some View {
        let slot = model.planting?.bed(bed)?[season] ?? .rest
        let missing = !slot.resting && (slot.crop ?? "").trimmingCharacters(in: .whitespaces).isEmpty
        HStack(spacing: 4) {
            TextField(slot.resting ? "Rest note" : "Crop", text: Binding(
                get: { (slot.resting ? slot.note : slot.crop) ?? "" },
                set: { text in
                    model.updatePlan(bed, season.rawValue.capitalized) {
                        if $0[season].resting { $0[season].note = text.isEmpty ? nil : text }
                        else { $0[season].crop = text }
                    }
                }), axis: .vertical)
                .textFieldStyle(.plain)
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
                    .foregroundStyle(slot.resting ? Theme.sun : Theme.ink3)
            }
            .buttonStyle(.plain)
            .help(slot.resting ? "Plant this bed" : "Rest this bed")
        }
        .padding(.horizontal, 8).padding(.vertical, 5)
        .frame(minWidth: 180, maxWidth: .infinity, alignment: .leading)
        .background(missing ? Color.red.opacity(0.12) : Theme.paper.opacity(0.6), in: RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(missing ? Color.red.opacity(0.6) : .clear))
        .accessibilityLabel("Bed \(bed), \(season.rawValue)")
    }
}
