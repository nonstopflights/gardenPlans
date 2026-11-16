import GardenKit
import SwiftUI

/// Seed library (S3): every packet on hand, wanted or used up, in a sortable table with
/// search and a status filter; the selected packet is edited on the right.
struct SeedLibraryView: View {
    @Environment(GardenModel.self) private var model
    @State private var search = ""
    @State private var status: SeedStatus?
    @State private var sortOrder = [KeyPathComparator(\SeedRow.name, comparator: .localizedStandard)]
    @State private var selection = Set<Seed.ID>()

    private var rows: [SeedRow] {
        let photoCounts = Dictionary(grouping: model.photos.compactMap(\.seed), by: { $0 }).mapValues(\.count)
        let text = search.trimmingCharacters(in: .whitespaces)
        return model.seeds
            .filter { status == nil || $0.status == status }
            .filter { s in
                text.isEmpty || [s.name, s.variety, s.family, s.notes ?? ""].contains { $0.localizedCaseInsensitiveContains(text) }
            }
            .map { SeedRow(seed: $0, photos: photoCounts[$0.id] ?? 0) }
            .sorted(using: sortOrder)
    }

    var body: some View {
        let rows = rows
        let counts = Dictionary(grouping: model.seeds, by: \.status).mapValues(\.count)
        VStack(alignment: .leading, spacing: 16) {
            ScreenHeader(subtitle: "\(counts[.current] ?? 0) on hand · \(counts[.want] ?? 0) wanted · \(counts[.past] ?? 0) used up",
                         title: "Seed library") {
                HStack(spacing: 10) {
                    Picker("Status", selection: $status) {
                        Text("All").tag(SeedStatus?.none)
                        ForEach(SeedStatus.allCases) { Text(Self.statusName($0)).tag(SeedStatus?.some($0)) }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .fixedSize()
                    Button {
                        if let id = model.addSeed(status: status ?? .current) { selection = [id]; search = "" }
                    } label: { Label("Add Seed", systemImage: "plus") }
                        .buttonStyle(GreenButtonStyle())
                        .disabled(!model.canEdit)
                        .help("Add a seed packet")
                }
            }
            HStack(alignment: .top, spacing: 20) {
                table(rows)
                    .card(padding: 0)
                ScrollView {
                    SeedInspector(ids: selection).frame(maxWidth: .infinity)
                }
                .scrollIndicators(.never)
                .frame(width: 340)
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 20)
        .padding(.bottom, 24)
        .searchable(text: $search, placement: .toolbar, prompt: "Search seeds")
        .onAppear { if let s = model.selectedSeed { selection = [s] } }
        .onChange(of: selection) { _, new in model.selectedSeed = new.count == 1 ? new.first : nil }
        .onChange(of: model.selectedSeed) { _, new in
            if let new, !selection.contains(new) { selection = [new] }
            if new == nil, selection.count == 1 { selection = [] }
        }
    }

    private func table(_ rows: [SeedRow]) -> some View {
        Table(rows, selection: $selection, sortOrder: $sortOrder) {
            TableColumn("Crop", value: \.name, comparator: .localizedStandard) { row in
                Text(row.seed.name).fontWeight(.semibold)
            }
            .width(min: 120, ideal: 170)
            TableColumn("Variety", value: \.variety, comparator: .localizedStandard) { row in
                Text(row.seed.variety.isEmpty ? "—" : row.seed.variety).foregroundStyle(row.seed.variety.isEmpty ? Theme.ink3 : Theme.ink)
            }
            .width(min: 120, ideal: 180)
            TableColumn("Family", value: \.family, comparator: .localizedStandard) { row in
                Text(row.seed.family).foregroundStyle(Theme.ink2)
            }
            .width(min: 70, ideal: 100)
            TableColumn("Height", value: \.heightRank) { row in
                HeightBadge(height: row.seed.height)
            }
            .width(80)
            TableColumn("Status", value: \.statusRank) { row in
                StatusBadge(status: row.seed.status)
            }
            .width(90)
            TableColumn("Photos", value: \.photos) { row in
                Text(row.photos == 0 ? "" : "\(row.photos)").monospacedDigit().foregroundStyle(Theme.ink2)
            }
            .width(56)
        }
        .tableStyle(.inset(alternatesRowBackgrounds: true))
        .scrollContentBackground(.hidden)
        .contextMenu(forSelectionType: Seed.ID.self) { ids in
            ForEach(SeedStatus.allCases) { s in
                Button("Mark as \(Self.statusName(s))") {
                    for id in ids { model.updateSeed(id, "Status") { $0.status = s } }
                }
            }
            Divider()
            Button(ids.count > 1 ? "Delete \(ids.count) Seeds" : "Delete Seed", role: .destructive) {
                model.deleteSeeds(ids); selection.subtract(ids)
            }
        }
        .onDeleteCommand { if model.canEdit { model.deleteSeeds(selection); selection = [] } }
        .disabled(model.garden == nil)
        .overlay {
            if rows.isEmpty {
                ContentUnavailableView(model.seeds.isEmpty ? "No seeds yet" : "No seeds match",
                                       systemImage: "leaf",
                                       description: Text(model.seeds.isEmpty ? "Add a packet with Add Seed." : "Try another search or status."))
            }
        }
    }

    static func statusName(_ s: SeedStatus) -> String {
        switch s {
        case .current: "On hand"
        case .want: "Wanted"
        case .past: "Used up"
        }
    }
}

/// A table row: the seed plus sortable values.
struct SeedRow: Identifiable {
    let seed: Seed
    let photos: Int
    var id: Seed.ID { seed.id }
    var name: String { seed.name }
    var variety: String { seed.variety }
    var family: String { seed.family }
    var heightRank: Int { seed.height.map { HeightClass.allCases.firstIndex(of: $0)! + 1 } ?? 0 }
    var statusRank: Int { SeedStatus.allCases.firstIndex(of: seed.status)! }
}

struct StatusBadge: View {
    let status: SeedStatus
    var body: some View {
        Text(SeedLibraryView.statusName(status))
            .font(.system(size: 12, weight: .semibold))
            .padding(.horizontal, 9).padding(.vertical, 3)
            .background(fill, in: Capsule())
            .foregroundStyle(text)
    }
    private var fill: Color {
        switch status {
        case .current: Theme.greenSoft
        case .want: Theme.warn.opacity(0.25)
        case .past: Theme.line
        }
    }
    private var text: Color {
        switch status {
        case .current: Theme.greenDeep
        case .want: Theme.warnInk
        case .past: Theme.ink2
        }
    }
}

/// The selected packet's form, its photos, and Delete.
struct SeedInspector: View {
    @Environment(GardenModel.self) private var model
    let ids: Set<Seed.ID>

    var body: some View {
        if ids.count == 1, let id = ids.first, let seed = model.seed(id) {
            form(seed)
        } else {
            VStack(spacing: 8) {
                Image(systemName: "leaf").font(.system(size: 26)).foregroundStyle(Theme.green)
                Text(ids.isEmpty ? "No seed selected" : "\(ids.count) seeds selected")
                    .font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.ink)
                Text(ids.isEmpty ? "Pick a packet to edit it." : "Delete removes them all; Undo brings them back.")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink2).multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 160)
            .card()
        }
    }

    private func text(_ id: Seed.ID, _ field: String, _ key: WritableKeyPath<Seed, String>) -> Binding<String> {
        Binding(get: { model.seed(id)?[keyPath: key] ?? "" },
                set: { v in model.updateSeed(id, field) { $0[keyPath: key] = v } })
    }

    private func form(_ seed: Seed) -> some View {
        let id = seed.id
        let notes = Binding<String>(get: { model.seed(id)?.notes ?? "" },
                                    set: { v in model.updateSeed(id, "Notes") { $0.notes = v.isEmpty ? nil : v } })
        let height = Binding<HeightClass?>(get: { model.seed(id)?.height }, set: { h in model.updateSeed(id, "Height") { $0.height = h } })
        let status = Binding<SeedStatus>(get: { model.seed(id)?.status ?? .current }, set: { s in model.updateSeed(id, "Status") { $0.status = s } })
        let families = Set(model.seeds.map(\.family) + model.plants.map(\.family) + Array((model.garden?.sunNeeds ?? [:]).keys))
            .filter { !$0.isEmpty }.sorted()
        let photos = model.photos(forSeed: id)
        return VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 14) {
                Text(seed.label).font(.system(size: 20, weight: .bold)).foregroundStyle(Theme.ink).lineLimit(2)
                LabeledField("Crop") { TextField("Crop", text: text(id, "Crop", \.name)) }
                LabeledField("Variety") { TextField("Variety", text: text(id, "Variety", \.variety)) }
                HStack(spacing: 10) {
                    LabeledField("Family") {
                        HStack(spacing: 4) {
                            TextField("Family", text: text(id, "Family", \.family))
                            Menu {
                                ForEach(families, id: \.self) { f in Button(f) { model.updateSeed(id, "Family") { $0.family = f } } }
                            } label: { Image(systemName: "chevron.down") }
                                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                        }
                    }
                    LabeledField("Height") {
                        Picker("Height", selection: height) {
                            Text("Unknown").tag(HeightClass?.none)
                            ForEach(HeightClass.allCases, id: \.self) { Text($0.rawValue.capitalized).tag(HeightClass?.some($0)) }
                        }
                        .labelsHidden()
                    }
                }
                VStack(alignment: .leading, spacing: 5) {
                    SectionLabel("Status")
                    Picker("Status", selection: status) {
                        ForEach(SeedStatus.allCases) { Text(SeedLibraryView.statusName($0)).tag($0) }
                    }
                    .pickerStyle(.segmented).labelsHidden()
                }
                LabeledField("Notes") { TextField("Where it came from, how it did", text: notes, axis: .vertical).lineLimit(3...8) }
                if (model.garden?.sunNeeds[seed.family]) == nil, !seed.family.isEmpty {
                    Text("No sun need for “\(seed.family)”, so it is left out of What fits where.")
                        .font(.system(size: 12)).foregroundStyle(Theme.warnInk)
                }
            }
            .disabled(!model.canEdit)
            .card()

            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    SectionLabel("Photos")
                    Spacer()
                    if !photos.isEmpty {
                        Button("Show in Photos") {
                            model.photosFilter = PhotosFilter(source: .all, seed: id)
                            model.section = .photos
                        }
                        .buttonStyle(.borderless).font(.system(size: 12, weight: .semibold))
                    }
                }
                if photos.isEmpty {
                    Text("No photos of this seed yet.").font(.system(size: 13)).foregroundStyle(Theme.ink2)
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 8)], spacing: 8) {
                        ForEach(photos) { photo in
                            PhotoThumbnail(url: model.photoURL(photo), size: 120)
                                .aspectRatio(1, contentMode: .fit)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .help(photo.caption ?? photo.file)
                        }
                    }
                }
            }
            .card()

            Button(role: .destructive) { model.deleteSeeds([id]) } label: { Label("Delete Seed", systemImage: "trash") }
                .buttonStyle(.borderless)
                .disabled(!model.canEdit)
                .help("Also clears it from plants, photos and journal entries; Undo brings it back")
        }
    }
}
