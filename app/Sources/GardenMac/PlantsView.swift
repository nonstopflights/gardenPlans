import AppKit
import GardenKit
import SwiftUI

/// Plants (MacPlants board): every placed plant in a sortable table; the right column edits
/// the selected plant and shows where it sits and the light it gets.
struct PlantsView: View {
    @Environment(GardenModel.self) private var model
    @State private var selection = Set<Plant.ID>()
    @State private var sort: SortKey = .bed
    @State private var ascending = true
    @State private var search = ""
    @FocusState private var tableFocused: Bool

    enum SortKey: String, CaseIterable { case plant = "Plant", family = "Family", tray = "Tray", height = "Height", seeds = "Seeds", bed = "Bed" }

    private var rows: [Plant] {
        let query = search.trimmingCharacters(in: .whitespaces)
        let filtered = query.isEmpty ? model.plants : model.plants.filter {
            "\($0.name) \($0.variety) \($0.family) \($0.bed) \($0.notes ?? "")".localizedCaseInsensitiveContains(query)
        }
        let sorted = filtered.sorted { a, b in
            switch sort {
            case .plant: Theme.natural(a.displayName, b.displayName)
            case .family: Theme.natural(a.family, b.family)
            case .tray: (a.tray ?? .max) < (b.tray ?? .max)
            case .height: a.heightOrder > b.heightOrder
            case .seeds: (a.seedsReady ? 0 : 1) < (b.seedsReady ? 0 : 1)
            case .bed: Theme.natural(a.bed, b.bed)
            }
        }
        return ascending ? sorted : sorted.reversed()
    }

    var body: some View {
        let rows = rows
        let plants = model.plants
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                ScreenHeader(subtitle: "\(plants.count) plants · \(plants.filter(\.seedsReady).count) with seeds on hand",
                             title: "Plants") {
                    HStack(spacing: 12) {
                        searchField
                        Button { model.addPlant(); sync() } label: { Label("Add plant", systemImage: "plus") }
                            .buttonStyle(GreenButtonStyle())
                            .keyboardShortcut("n", modifiers: [.command, .shift])
                            .disabled(!model.canEdit)
                    }
                }
                HStack(alignment: .top, spacing: 20) {
                    table(rows)
                    VStack(spacing: 20) {
                        PlantEditor(ids: selection)
                        PlacementCard()
                        BedPlacementCard()
                        PlantCounts()
                    }
                    .frame(width: 340)
                }
            }
            .padding(.horizontal, 24)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .focusable()
        .focused($tableFocused)
        .focusEffectDisabled()
        .onKeyPress(.upArrow) { move(-1, in: rows) }
        .onKeyPress(.downArrow) { move(1, in: rows) }
        .onDeleteCommand { if model.canEdit { model.deletePlants(selection) } }
        .onChange(of: selection) { _, new in
            model.selectedPlant = new.count == 1 ? new.first : nil
            if let id = model.selectedPlant, let bed = model.plant(id)?.bed { model.selectedBed = bed }
        }
        .onChange(of: model.selectedPlant) { _, _ in sync() }
        .onAppear { sync(); tableFocused = true }
    }

    private var searchField: some View {
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass").foregroundStyle(Theme.ink3)
            TextField("Search plants", text: $search)
                .textFieldStyle(.plain)
                .font(.system(size: 14))
        }
        .padding(.horizontal, 14)
        .frame(width: 220, height: 40)
        .background(.white, in: Capsule())
        .overlay(Capsule().stroke(Theme.line))
    }

    // MARK: Table

    private func table(_ rows: [Plant]) -> some View {
        VStack(spacing: 2) {
            HStack(spacing: 0) {
                Color.clear.frame(width: 14)
                header(.plant).frame(maxWidth: .infinity, alignment: .leading)
                header(.family).frame(width: 100, alignment: .leading)
                header(.tray).frame(width: 80, alignment: .leading)
                header(.height).frame(width: 90, alignment: .leading)
                header(.seeds).frame(width: 110, alignment: .leading)
                header(.bed).frame(width: 56, alignment: .leading)
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 8)
            if rows.isEmpty {
                Text(search.isEmpty ? "No plants yet. Add one with Add plant." : "No plants match “\(search)”.")
                    .font(.system(size: 14))
                    .foregroundStyle(Theme.ink2)
                    .frame(maxWidth: .infinity, minHeight: 120)
            }
            LazyVStack(spacing: 2) {
                ForEach(rows) { plant in
                    Button { click(plant.id) } label: {
                        PlantRow(plant: plant, selected: selection.contains(plant.id))
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(plant.accessibilityText)
                    .accessibilityAddTraits(selection.contains(plant.id) ? .isSelected : [])
                    .contextMenu { menu(for: plant.id) }
                }
            }
        }
        .card(padding: 14)
    }

    private func header(_ key: SortKey) -> some View {
        Button {
            if sort == key { ascending.toggle() } else { sort = key; ascending = true }
        } label: {
            HStack(spacing: 3) {
                Text(key.rawValue.uppercased())
                    .font(.system(size: 11, weight: .bold))
                    .tracking(0.5)
                if sort == key {
                    Image(systemName: ascending ? "chevron.up" : "chevron.down").font(.system(size: 9, weight: .bold))
                }
            }
            .foregroundStyle(sort == key ? Theme.ink : Theme.ink2)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder private func menu(for id: Plant.ID) -> some View {
        let ids = selection.contains(id) ? selection : [id]
        if ids.count == 1 {
            Button("Duplicate") { model.duplicatePlant(id); sync() }
        }
        Button(ids.count > 1 ? "Delete \(ids.count) Plants" : "Delete", role: .destructive) { model.deletePlants(ids) }
    }

    private func click(_ id: Plant.ID) {
        tableFocused = true
        if NSEvent.modifierFlags.contains(.command) {
            if selection.contains(id) { selection.remove(id) } else { selection.insert(id) }
        } else {
            selection = [id]
        }
    }

    private func move(_ step: Int, in rows: [Plant]) -> KeyPress.Result {
        guard !rows.isEmpty else { return .ignored }
        let current = rows.firstIndex { selection.contains($0.id) } ?? (step > 0 ? -1 : rows.count)
        let next = min(max(current + step, 0), rows.count - 1)
        selection = [rows[next].id]
        return .handled
    }

    /// Mirror the model's selected plant into the table selection.
    private func sync() {
        if let id = model.selectedPlant { if selection != [id] { selection = [id] } }
        else if selection.count == 1 { selection = [] }
    }
}

private extension Plant {
    var displayName: String { variety.isEmpty ? name : variety }
    var heightOrder: Int { height.map { HeightClass.allCases.firstIndex(of: $0)! } ?? -1 }
    var accessibilityText: String {
        [displayName, variety.isEmpty ? nil : name, "bed \(bed)", height.map { "\($0.rawValue) crop" },
         tray.map { "tray \($0)" }, seedsReady ? "seeds on hand" : "needs seeds"]
            .compactMap { $0 }.joined(separator: ", ")
    }
}

struct PlantRow: View {
    let plant: Plant
    let selected: Bool

    var body: some View {
        HStack(spacing: 0) {
            RoundedRectangle(cornerRadius: 2)
                .fill(Theme.heightFill(plant.height))
                .frame(width: 4, height: 30)
                .padding(.trailing, 10)
            VStack(alignment: .leading, spacing: 1) {
                Text(plant.displayName).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.ink)
                if !plant.variety.isEmpty {
                    Text(plant.name).font(.system(size: 12)).foregroundStyle(Theme.ink2)
                }
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(plant.family.capitalized)
                .font(.system(size: 13)).foregroundStyle(Theme.ink2).lineLimit(1)
                .frame(width: 100, alignment: .leading)
            Text(plant.tray.map { "#\($0)" } ?? "–")
                .font(.system(size: 13, weight: .medium, design: .rounded)).monospacedDigit()
                .foregroundStyle(plant.tray == nil ? Theme.ink3 : Theme.ink)
                .frame(width: 80, alignment: .leading)
            HeightBadge(height: plant.height)
                .frame(width: 90, alignment: .leading)
            HStack(spacing: 5) {
                Image(systemName: plant.seedsReady ? "checkmark.circle.fill" : "circle.dashed")
                    .foregroundStyle(plant.seedsReady ? Theme.green : Theme.ink3)
                Text(plant.seedsReady ? "On hand" : "Need seeds")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(plant.seedsReady ? Theme.ink : Theme.ink2)
            }
            .frame(width: 110, alignment: .leading)
            Text(plant.bed)
                .font(.system(size: 12, weight: .bold, design: .rounded))
                .foregroundStyle(Theme.greenDeep)
                .padding(.horizontal, 9).padding(.vertical, 4)
                .background(Theme.greenSoft, in: Capsule())
                .frame(width: 56, alignment: .leading)
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 50)
        .background(selected ? Theme.greenRow : .clear, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(selected ? Theme.green.opacity(0.3) : .clear))
    }
}

// MARK: - Editor

/// Edits one plant. Every change goes through the model (undo, validation, autosave).
struct PlantEditor: View {
    @Environment(GardenModel.self) private var model
    let ids: Set<Plant.ID>

    var body: some View {
        if ids.count == 1, let id = ids.first, let plant = model.plant(id) {
            form(plant).card()
        } else {
            VStack(spacing: 8) {
                Image(systemName: "leaf").font(.system(size: 26)).foregroundStyle(Theme.green)
                Text(ids.isEmpty ? "No plant selected" : "\(ids.count) plants selected")
                    .font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.ink)
                Text(ids.isEmpty ? "Pick a plant, or add one." : "Select one plant to edit it.")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            .frame(maxWidth: .infinity, minHeight: 160)
            .card()
        }
    }

    private func form(_ plant: Plant) -> some View {
        let id = plant.id
        func bind<V>(_ key: WritableKeyPath<Plant, V>, _ field: String) -> Binding<V> {
            Binding(get: { model.plant(id)?[keyPath: key] ?? plant[keyPath: key] },
                    set: { value in model.update(id, field) { $0[keyPath: key] = value } })
        }
        let tray = Binding<String>(
            get: { model.plant(id)?.tray.map(String.init) ?? "" },
            set: { text in
                let digits = text.filter(\.isNumber)
                model.update(id, "Tray") { $0.tray = Int(digits).flatMap { $0 > 0 ? $0 : nil } }
            })
        let notes = Binding<String>(
            get: { model.plant(id)?.notes ?? "" },
            set: { text in model.update(id, "Notes") { $0.notes = text.isEmpty ? nil : text } })

        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Theme.heightFill(plant.height))
                    .frame(width: 44, height: 44)
                    .overlay(Image(systemName: "leaf.fill").foregroundStyle(Theme.heightText(plant.height)))
                VStack(alignment: .leading, spacing: 1) {
                    Text(plant.displayName).font(.system(size: 18, weight: .bold)).foregroundStyle(Theme.ink).lineLimit(1)
                    Text("\(plant.family.capitalized) · bed \(plant.bed)")
                        .font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.ink2)
                }
            }
            HStack(spacing: 10) {
                field("Crop") { TextField("Crop", text: bind(\.name, "Crop")) }
                field("Variety") { TextField("Variety", text: bind(\.variety, "Variety")) }
            }
            HStack(spacing: 10) {
                field("Family") { TextField("Family", text: bind(\.family, "Family")) }
                field("Tray") { TextField("None", text: tray) }.frame(width: 80)
            }
            HStack(spacing: 10) {
                field("Bed") {
                    Picker("Bed", selection: bind(\.bed, "Bed")) {
                        ForEach(model.beds.sorted { Theme.natural($0.id, $1.id) }) { bed in Text(bedLabel(bed.id)).tag(bed.id) }
                    }
                    .labelsHidden()
                }
                field("Height") {
                    Picker("Height", selection: bind(\.height, "Height")) {
                        Text("Unknown").tag(HeightClass?.none)
                        ForEach(HeightClass.allCases, id: \.self) { Text($0.rawValue.capitalized).tag(HeightClass?.some($0)) }
                    }
                    .labelsHidden()
                }
            }
            VStack(alignment: .leading, spacing: 5) {
                SectionLabel("Season")
                PillSegments(options: GardenSeason.allCases, selection: bind(\.season, "Season"), width: 96, height: 34) {
                    $0.rawValue.capitalized
                }
            }
            Toggle("Seeds on hand", isOn: bind(\.seedsReady, "Seeds"))
                .toggleStyle(.switch)
                .font(.system(size: 13, weight: .medium))
            field("Notes") {
                TextField("Spacing, timing, reminders…", text: notes, axis: .vertical)
                    .lineLimit(2...6)
            }
            if let note = placementNote(plant) {
                Label(note, systemImage: "exclamationmark.triangle.fill")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(Theme.warnInk)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.warn, in: RoundedRectangle(cornerRadius: 12))
            }
            HStack {
                Button { model.duplicatePlant(id) } label: { Label("Duplicate", systemImage: "plus.square.on.square") }
                Spacer()
                Button(role: .destructive) { model.deletePlants([id]) } label: { Label("Delete", systemImage: "trash") }
            }
            .buttonStyle(.borderless)
            .font(.system(size: 13, weight: .medium))
        }
        .disabled(!model.canEdit)
    }

    private func field(_ label: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            SectionLabel(label)
            content()
                .textFieldStyle(.plain)
                .font(.system(size: 14))
                .padding(.horizontal, 10)
                .frame(minHeight: 34)
                .background(Theme.field, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func bedLabel(_ bed: String) -> String {
        guard let hours = model.garden?.hours(bed, month: model.month) else { return bed }
        return String(format: "%@ · %.1f h", bed, hours)
    }

    /// A tall plant in a bed planned for shorter crops shades its neighbours.
    private func placementNote(_ plant: Plant) -> String? {
        guard let height = plant.height, let planned = model.planting?.bed(plant.bed)?.height, height > planned else { return nil }
        return "\(plant.bed) is planned for \(planned.rawValue) crops; a \(height.rawValue) plant here shades its neighbours."
    }
}

// MARK: - Placement

/// Where the selected plant (or bed) sits in the garden.
struct PlacementCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let bed = model.selectedPlant.flatMap { model.plant($0)?.bed } ?? model.selectedBed
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel("Placement")
            GardenMap(beds: model.beds, selected: bed, inset: 4,
                      fill: { $0.id == bed ? Theme.green : Theme.line },
                      onTap: nil) { b, _ in
                Text(b.id)
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(b.id == bed ? .white : Theme.ink3)
            }
            .frame(height: 170)
        }
        .card()
    }
}

/// The selected plant's bed: what stands where, when the light arrives, and the shade it casts.
struct BedPlacementCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let plant = model.selectedPlant.flatMap { model.plant($0) }
        if let bedID = plant?.bed ?? model.selectedBed, let garden = model.garden {
            let season = plant?.season ?? model.season
            let crops = garden.plants(in: bedID).filter { $0.season == season }
                .sorted { ($0.height.map { HeightClass.allCases.firstIndex(of: $0)! } ?? -1) > ($1.height.map { HeightClass.allCases.firstIndex(of: $0)! } ?? -1) }
            VStack(alignment: .leading, spacing: 14) {
                SectionLabel("Bed \(bedID) · \(season.rawValue)")
                VStack(alignment: .leading, spacing: 6) {
                    Text("North-west edge").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.ink3)
                    VStack(spacing: 5) {
                        if crops.isEmpty {
                            Text("Nothing placed for \(season.rawValue)")
                                .font(.system(size: 12, weight: .medium)).foregroundStyle(.white.opacity(0.9))
                                .frame(maxWidth: .infinity, minHeight: 40)
                        }
                        ForEach(crops) { crop in
                            let on = crop.id == plant?.id
                            Text(crop.displayName)
                                .font(.system(size: 12, weight: on ? .bold : .semibold))
                                .foregroundStyle(Theme.heightText(crop.height))
                                .lineLimit(1)
                                .frame(maxWidth: .infinity, minHeight: 26)
                                .background(Theme.heightFill(crop.height), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 8).stroke(.white, lineWidth: on ? 2 : 0))
                        }
                    }
                    .padding(8)
                    .background(Theme.soil, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    Text("South-east, the sun side").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.ink3)
                }

                if let tod = garden.sunByTimeOfDay[bedID]?[model.month] {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(String(format: "Light through the day · %@, %.1f h", Theme.shortMonth(model.month), tod.total))
                            .font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.ink2)
                        HStack(alignment: .bottom, spacing: 6) {
                            let top = max(tod.bins.max() ?? 1, 0.5)
                            ForEach(tod.bins.indices, id: \.self) { i in
                                VStack(spacing: 4) {
                                    Text(String(format: "%.1f", tod.bins[i]))
                                        .font(.system(size: 11, weight: .bold, design: .rounded)).foregroundStyle(Theme.ink)
                                    RoundedRectangle(cornerRadius: 5, style: .continuous)
                                        .fill(Theme.sun.opacity(0.25 + 0.75 * tod.bins[i] / top))
                                        .frame(height: max(46 * tod.bins[i] / top, 3))
                                    Text(SunByTimeOfDay.windows[safe: i] ?? "")
                                        .font(.system(size: 10, weight: .medium)).foregroundStyle(Theme.ink2)
                                        .lineLimit(1).minimumScaleFactor(0.8)
                                }
                                .frame(maxWidth: .infinity)
                                .accessibilityElement(children: .combine)
                            }
                        }
                    }
                }

                if let note = shadeNote(plant: plant, bed: bedID, shade: garden.cropShade) {
                    Label(note, systemImage: "sun.haze")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Theme.warnInk)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.warn, in: RoundedRectangle(cornerRadius: 12))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .card()
        }
    }

    /// How much sun the selected plant's height takes from its worst-hit neighbour.
    private func shadeNote(plant: Plant?, bed: String, shade: CropShade) -> String? {
        guard let plant, let height = plant.height else { return nil }
        let feet = shade.heights
        guard !feet.isEmpty else { return nil }
        let ft = switch height {
        case .short: feet.first!
        case .medium: feet[feet.count / 2]
        case .tall: feet.last!
        }
        guard let worst = shade.losses(cropIn: bed, feet: ft).first, worst.hours >= 0.1 else {
            return "At about \(ft) ft, \(plant.displayName.lowercased()) casts no shade worth noting on its neighbours."
        }
        return String(format: "At about %d ft it costs bed %@ %.1f h of sun a day.", ft, worst.bed, worst.hours)
    }
}
