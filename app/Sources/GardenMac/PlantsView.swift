import GardenKit
import SwiftUI

/// Every placed plant in a sortable table; the inspector edits the selected one.
struct PlantsView: View {
    @Environment(GardenModel.self) private var model
    @State private var selection = Set<Plant.ID>()
    @State private var sortOrder = [KeyPathComparator(\Plant.bed, comparator: .localizedStandard)]
    @State private var search = ""
    @State private var showInspector = true

    private var rows: [Plant] {
        let query = search.trimmingCharacters(in: .whitespaces)
        let filtered = query.isEmpty ? model.plants : model.plants.filter {
            "\($0.name) \($0.variety) \($0.family) \($0.bed) \($0.notes ?? "")".localizedCaseInsensitiveContains(query)
        }
        return filtered.sorted(using: sortOrder)
    }

    var body: some View {
        Table(rows, selection: $selection, sortOrder: $sortOrder) {
            TableColumn("Plant", value: \.name) { plant in
                VStack(alignment: .leading, spacing: 1) {
                    Text(plant.variety.isEmpty ? plant.name : plant.variety).fontWeight(.medium)
                    if !plant.variety.isEmpty { Text(plant.name).font(.caption).foregroundStyle(Theme.ink2) }
                }
            }
            .width(min: 160, ideal: 220)
            TableColumn("Family", value: \.family) { Text($0.family.capitalized).foregroundStyle(Theme.ink2) }
                .width(min: 70, ideal: 90)
            TableColumn("Tray", value: \.trayOrder) { plant in
                Text(plant.tray.map(String.init) ?? "–").monospacedDigit().foregroundStyle(plant.tray == nil ? Theme.ink3 : Theme.ink)
            }
            .width(48)
            TableColumn("Height", value: \.heightOrder) { plant in
                HeightBadge(height: plant.height)
            }
            .width(min: 70, ideal: 80)
            TableColumn("Bed", value: \.bed, comparator: .localizedStandard) { plant in
                Text(plant.bed).font(.body.monospaced().weight(.medium))
            }
            .width(48)
            TableColumn("Season", value: \.season.rawValue) { Text($0.season.rawValue.capitalized) }
                .width(min: 60, ideal: 70)
            TableColumn("Seeds", value: \.seedsOrder) { plant in
                Image(systemName: plant.seedsReady ? "checkmark.circle.fill" : "circle.dashed")
                    .foregroundStyle(plant.seedsReady ? Theme.leaf : Theme.ink3)
                    .accessibilityLabel(plant.seedsReady ? "Seeds ready" : "No seeds yet")
            }
            .width(48)
        }
        .contextMenu(forSelectionType: Plant.ID.self) { ids in
            if ids.count == 1, let id = ids.first {
                Button("Duplicate") { model.duplicatePlant(id); sync() }
            }
            Button(ids.count > 1 ? "Delete \(ids.count) Plants" : "Delete", role: .destructive) { model.deletePlants(ids) }
                .disabled(ids.isEmpty)
        }
        .onDeleteCommand { model.deletePlants(selection) }
        .searchable(text: $search, placement: .toolbar, prompt: "Search plants")
        .disabled(model.garden == nil)
        .onChange(of: selection) { _, new in
            model.selectedPlant = new.count == 1 ? new.first : nil
            if let id = model.selectedPlant, let bed = model.plant(id)?.bed { model.selectedBed = bed }
        }
        .onChange(of: model.selectedPlant) { _, id in sync() }
        .onAppear { sync() }
        .inspector(isPresented: $showInspector) {
            PlantInspector(ids: selection)
                .inspectorColumnWidth(min: 260, ideal: 300, max: 380)
        }
        .toolbar {
            ToolbarItemGroup {
                Button("Add Plant", systemImage: "plus") { model.addPlant(); sync() }
                    .keyboardShortcut("n", modifiers: [.command, .shift])
                Button("Duplicate", systemImage: "plus.square.on.square") {
                    if let id = model.selectedPlant { model.duplicatePlant(id); sync() }
                }
                .disabled(model.selectedPlant == nil)
                Button("Delete", systemImage: "trash") { model.deletePlants(selection) }
                    .disabled(selection.isEmpty)
            }
            ToolbarItem { Button("Inspector", systemImage: "sidebar.trailing") { showInspector.toggle() } }
        }
    }

    /// Mirror the model's selected plant into the table selection.
    private func sync() {
        if let id = model.selectedPlant { if selection != [id] { selection = [id] } }
        else if selection.count == 1 { selection = [] }
    }
}

private extension Plant {
    var trayOrder: Int { tray ?? .max }
    var heightOrder: Int { height.map { HeightClass.allCases.firstIndex(of: $0)! } ?? -1 }
    var seedsOrder: Int { seedsReady ? 0 : 1 }
}

struct HeightBadge: View {
    let height: HeightClass?
    var body: some View {
        if let height {
            Text(height.rawValue.capitalized)
                .font(.caption.weight(.semibold))
                .padding(.horizontal, 7).padding(.vertical, 2)
                .background(Theme.height(height).opacity(0.18), in: Capsule())
                .foregroundStyle(Theme.height(height))
        } else {
            Text("–").foregroundStyle(Theme.ink3)
        }
    }
}

/// Form for one plant. Every change goes through the model (undo, validation, autosave).
struct PlantInspector: View {
    @Environment(GardenModel.self) private var model
    let ids: Set<Plant.ID>

    var body: some View {
        if ids.count == 1, let id = ids.first, let plant = model.plant(id) {
            form(plant)
        } else {
            ContentUnavailableView(ids.isEmpty ? "No plant selected" : "\(ids.count) plants selected",
                                   systemImage: "leaf",
                                   description: Text(ids.isEmpty ? "Pick a plant, or add one with +." : "Select one plant to edit it."))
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

        return Form {
            SwiftUI.Section {
                TextField("Crop", text: bind(\.name, "Crop"))
                TextField("Variety", text: bind(\.variety, "Variety"))
                TextField("Family", text: bind(\.family, "Family"))
            } header: {
                Text(plant.variety.isEmpty ? plant.name : plant.variety).font(.title3.weight(.semibold))
            }
            SwiftUI.Section("Placement") {
                Picker("Bed", selection: bind(\.bed, "Bed")) {
                    ForEach(model.beds) { bed in
                        Text(bedLabel(bed.id)).tag(bed.id)
                    }
                }
                Picker("Season", selection: bind(\.season, "Season")) {
                    ForEach(GardenSeason.allCases) { Text($0.rawValue.capitalized).tag($0) }
                }
                .pickerStyle(.segmented)
                Picker("Height", selection: bind(\.height, "Height")) {
                    Text("Unknown").tag(HeightClass?.none)
                    ForEach(HeightClass.allCases, id: \.self) { Text($0.rawValue.capitalized).tag(HeightClass?.some($0)) }
                }
                if let note = placementNote(plant) {
                    Label(note, systemImage: "exclamationmark.triangle")
                        .font(.callout).foregroundStyle(Theme.sun)
                }
            }
            SwiftUI.Section("Seed starting") {
                TextField("Tray", text: tray, prompt: Text("None"))
                Toggle("Seeds on hand", isOn: bind(\.seedsReady, "Seeds"))
            }
            SwiftUI.Section("Notes") {
                TextField("Notes", text: notes, prompt: Text("Spacing, timing, reminders…"), axis: .vertical)
                    .lineLimit(3...8)
                    .labelsHidden()
            }
            SwiftUI.Section {
                LabeledContent("Id", value: plant.id).font(.caption.monospaced()).foregroundStyle(Theme.ink3)
                Button("Delete Plant", role: .destructive) { model.deletePlants([id]) }
            }
        }
        .formStyle(.grouped)
        .disabled(!model.canEdit)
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
