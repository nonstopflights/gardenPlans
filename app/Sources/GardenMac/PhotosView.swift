import AppKit
import GardenKit
import QuickLook
import SwiftUI
import UniformTypeIdentifiers

/// Which photos the Photos grid shows. Lives on the model so other screens (a seed's
/// photos, a bed) can open Photos already filtered.
struct PhotosFilter: Equatable {
    enum Source: String, CaseIterable, Identifiable {
        case own = "Your photos", catalog = "Catalog", all = "All"
        var id: String { rawValue }
    }
    var source: Source = .own
    var bed: String?
    var seed: Seed.ID?

    func matches(_ photo: Photo) -> Bool {
        switch source {
        case .own: if photo.isCatalog { return false }
        case .catalog: if !photo.isCatalog { return false }
        case .all: break
        }
        if let bed, photo.bed != bed { return false }
        if let seed, photo.seed != seed { return false }
        return true
    }
}

extension Photo {
    /// A picture taken from a seed catalog web page rather than in the garden.
    var isCatalog: Bool { !(source ?? "").isEmpty }
}

/// Photos (S5): a grid by date, filtered by source, bed and seed; drag in or import;
/// Space opens Quick Look.
struct PhotosView: View {
    @Environment(GardenModel.self) private var model
    @State private var selection = Set<Photo.ID>()
    @State private var preview: URL?
    @State private var importing = false
    @State private var dropTargeted = false
    @FocusState private var gridFocused: Bool

    private var rows: [Photo] {
        model.photos.filter(model.photosFilter.matches)
            .sorted { ($0.takenOn, $0.id) > ($1.takenOn, $1.id) }
    }

    /// Photos grouped by day, newest first.
    private func groups(_ rows: [Photo]) -> [(day: String, photos: [Photo])] {
        var out: [(day: String, photos: [Photo])] = []
        for photo in rows {
            if out.last?.day == photo.takenOn { out[out.count - 1].photos.append(photo) } else { out.append((photo.takenOn, [photo])) }
        }
        return out
    }

    var body: some View {
        @Bindable var model = model
        let rows = rows
        let own = model.photos.filter { !$0.isCatalog }.count
        VStack(alignment: .leading, spacing: 16) {
            ScreenHeader(subtitle: "\(own) of your own · \(model.photos.count - own) from seed catalogs", title: "Photos") {
                Button { importing = true } label: { Label("Import…", systemImage: "square.and.arrow.down") }
                    .buttonStyle(GreenButtonStyle())
                    .fixedSize()
                    .keyboardShortcut("i", modifiers: [.command, .shift])
                    .disabled(!model.canEdit)
                    .help("Import photos into media/photos (⇧⌘I), or drag them onto the grid")
            }
            HStack(spacing: 10) {
                Picker("Show", selection: $model.photosFilter.source) {
                    ForEach(PhotosFilter.Source.allCases) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
                bedMenu
                seedMenu
                Spacer()
                Text("\(rows.count) shown").font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            HStack(alignment: .top, spacing: 20) {
                grid(rows)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .card(padding: 0)
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .stroke(Theme.green, style: StrokeStyle(lineWidth: 2, dash: [6, 4]))
                        .opacity(dropTargeted ? 1 : 0))
                    .dropDestination(for: URL.self) { urls, _ in
                        guard model.canEdit else { return false }
                        let ids = model.importPhotos(urls, bed: model.photosFilter.bed, seed: model.photosFilter.seed)
                        if !ids.isEmpty {
                            if model.photosFilter.source == .catalog { model.photosFilter.source = .own }
                            selection = Set(ids)
                        }
                        return !ids.isEmpty
                    } isTargeted: { dropTargeted = $0 }
                ScrollView {
                    PhotoInspector(ids: selection).frame(maxWidth: .infinity)
                }
                .scrollIndicators(.never)
                .frame(width: 320)
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 20)
        .padding(.bottom, 24)
        .fileImporter(isPresented: $importing, allowedContentTypes: GardenModel.imageTypes, allowsMultipleSelection: true) { result in
            guard case let .success(urls) = result else { return }
            let ids = model.importPhotos(urls, bed: model.photosFilter.bed, seed: model.photosFilter.seed)
            if !ids.isEmpty {
                if model.photosFilter.source == .catalog { model.photosFilter.source = .own }
                selection = Set(ids)
            }
        }
        .quickLookPreview($preview, in: rows.map(model.photoURL))
        .onAppear { gridFocused = true }
    }

    // MARK: Filters

    private var bedMenu: some View {
        Menu {
            Button("All beds") { model.photosFilter.bed = nil }
            Divider()
            ForEach(model.beds) { bed in
                Button("Bed \(bed.id)") { model.photosFilter.bed = bed.id }
            }
        } label: {
            Text(model.photosFilter.bed.map { "Bed \($0)" } ?? "All beds")
        }
        .fixedSize()
        .help("Filter by bed")
    }

    private var seedMenu: some View {
        let used = Set(model.photos.compactMap(\.seed))
        let seeds = model.seeds.filter { used.contains($0.id) }.sorted { Theme.natural($0.label, $1.label) }
        return Menu {
            Button("All seeds") { model.photosFilter.seed = nil }
            Divider()
            ForEach(seeds) { seed in
                Button(seed.label) { model.photosFilter.seed = seed.id }
            }
        } label: {
            Text(model.photosFilter.seed.flatMap { model.seed($0)?.label } ?? "All seeds")
                .lineLimit(1)
        }
        .frame(maxWidth: 180)
        .fixedSize()
        .help("Filter by seed")
    }

    // MARK: Grid

    @ViewBuilder
    private func grid(_ rows: [Photo]) -> some View {
        if rows.isEmpty {
            ContentUnavailableView {
                Label(model.photos.isEmpty ? "No photos yet" : "No photos match", systemImage: "photo.on.rectangle")
            } description: {
                Text(emptyText)
            } actions: {
                if model.photosFilter != PhotosFilter() && model.photosFilter != PhotosFilter(source: .all) {
                    Button("Show all photos") { model.photosFilter = PhotosFilter(source: .all) }
                }
            }
        } else {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 18, pinnedViews: []) {
                    ForEach(groups(rows), id: \.day) { group in
                        VStack(alignment: .leading, spacing: 10) {
                            Text(Self.dayTitle(group.day))
                                .font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.ink2)
                            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150, maximum: 220), spacing: 12)], spacing: 12) {
                                ForEach(group.photos) { photo in
                                    tile(photo, rows: rows)
                                }
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(18)
            }
            .focusable()
            .focused($gridFocused)
            .focusEffectDisabled()
            .onKeyPress(.space) {
                guard let id = rows.first(where: { selection.contains($0.id) })?.id ?? rows.first?.id,
                      let photo = model.photo(id) else { return .ignored }
                preview = preview == nil ? model.photoURL(photo) : nil
                return .handled
            }
            .onKeyPress(.leftArrow) { move(-1, in: rows) }
            .onKeyPress(.rightArrow) { move(1, in: rows) }
            .onDeleteCommand { if model.canEdit { model.deletePhotos(selection); selection = [] } }
        }
    }

    private var emptyText: String {
        if model.photos.isEmpty { return "Drag photos here, or use Import." }
        switch model.photosFilter.source {
        case .own: return "Drag garden photos here, or use Import. Catalog pictures are under Catalog."
        case .catalog: return "No catalog pictures for this filter."
        case .all: return "Nothing for this bed or seed yet."
        }
    }

    private func tile(_ photo: Photo, rows: [Photo]) -> some View {
        let selected = selection.contains(photo.id)
        return VStack(alignment: .leading, spacing: 6) {
            PhotoThumbnail(url: model.photoURL(photo))
                .aspectRatio(1, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(selected ? Theme.green : Theme.line, lineWidth: selected ? 3 : 1))
                .overlay(alignment: .topLeading) {
                    HStack(spacing: 4) {
                        if let bed = photo.bed { tag(bed) }
                        if photo.isCatalog { tag("Catalog") }
                    }
                    .padding(6)
                }
            Text(photo.caption ?? photo.seed.flatMap { model.seed($0)?.label } ?? photo.file)
                .font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.ink2)
                .lineLimit(1)
        }
        .contentShape(Rectangle())
        .onTapGesture(count: 2) { selection = [photo.id]; preview = model.photoURL(photo) }
        .onTapGesture { click(photo.id) }
        .contextMenu {
            Button("Quick Look") { preview = model.photoURL(photo) }
            Button("Show in Finder") { NSWorkspace.shared.activateFileViewerSelecting([model.photoURL(photo)]) }
            Divider()
            let ids = selection.contains(photo.id) ? selection : [photo.id]
            Button(ids.count > 1 ? "Remove \(ids.count) Photos" : "Remove from Photos", role: .destructive) {
                model.deletePhotos(ids); selection.subtract(ids)
            }
            .disabled(!model.canEdit)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText(photo))
        .accessibilityAddTraits(selected ? [.isSelected, .isButton] : .isButton)
    }

    private func tag(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 10, weight: .bold))
            .foregroundStyle(.white)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(.black.opacity(0.55), in: Capsule())
    }

    private func accessibilityText(_ photo: Photo) -> String {
        [photo.caption, photo.seed.flatMap { model.seed($0)?.label }, photo.bed.map { "bed \($0)" },
         Self.dayTitle(photo.takenOn), photo.isCatalog ? "catalog picture" : nil]
            .compactMap { $0 }.joined(separator: ", ")
    }

    private func click(_ id: Photo.ID) {
        gridFocused = true
        if NSEvent.modifierFlags.contains(.command) {
            if selection.contains(id) { selection.remove(id) } else { selection.insert(id) }
        } else {
            selection = [id]
        }
        if preview != nil, let photo = model.photo(id) { preview = model.photoURL(photo) }
    }

    private func move(_ step: Int, in rows: [Photo]) -> KeyPress.Result {
        guard !rows.isEmpty else { return .ignored }
        let current = rows.firstIndex { selection.contains($0.id) } ?? (step > 0 ? -1 : rows.count)
        let next = min(max(current + step, 0), rows.count - 1)
        selection = [rows[next].id]
        if preview != nil { preview = model.photoURL(rows[next]) }
        return .handled
    }

    static func dayTitle(_ day: String) -> String {
        GardenModel.date(day)?.formatted(date: .long, time: .omitted) ?? day
    }
}

extension Seed {
    /// "Genovese basil": the variety, then the crop when it adds something.
    var label: String {
        if variety.isEmpty { return name }
        if name.localizedCaseInsensitiveContains(variety) { return name }
        return "\(variety) \(name.lowercased())"
    }
}

// MARK: - Inspector

/// The selected photo, large, with its date, bed, seed and caption.
struct PhotoInspector: View {
    @Environment(GardenModel.self) private var model
    let ids: Set<Photo.ID>

    var body: some View {
        if ids.count == 1, let id = ids.first, let photo = model.photo(id) {
            form(photo).card()
        } else {
            VStack(spacing: 8) {
                Image(systemName: "photo").font(.system(size: 26)).foregroundStyle(Theme.green)
                Text(ids.isEmpty ? "No photo selected" : "\(ids.count) photos selected")
                    .font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.ink)
                Text(ids.isEmpty ? "Pick a photo. Space opens Quick Look." : "Select one photo to edit it.")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink2)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity, minHeight: 160)
            .card()
        }
    }

    private func form(_ photo: Photo) -> some View {
        let id = photo.id
        let caption = Binding<String>(get: { model.photo(id)?.caption ?? "" },
                                      set: { t in model.updatePhoto(id, "Caption") { $0.caption = t.isEmpty ? nil : t } })
        let date = Binding<Date>(get: { GardenModel.date(model.photo(id)?.takenOn ?? "") ?? .now },
                                 set: { d in model.updatePhoto(id, "Date") { $0.takenOn = GardenModel.day(d) } })
        let bed = Binding<String?>(get: { model.photo(id)?.bed }, set: { b in model.updatePhoto(id, "Bed") { $0.bed = b } })
        let seed = Binding<String?>(get: { model.photo(id)?.seed }, set: { s in model.updatePhoto(id, "Seed") { $0.seed = s } })
        return VStack(alignment: .leading, spacing: 14) {
            PhotoThumbnail(url: model.photoURL(photo), size: 640, fill: false)
                .frame(maxWidth: .infinity, minHeight: 180, maxHeight: 240)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            LabeledField("Caption") { TextField("What's in the picture", text: caption, axis: .vertical).lineLimit(1...4) }
            HStack(spacing: 10) {
                LabeledField("Taken") { DatePicker("Taken", selection: date, displayedComponents: .date).labelsHidden() }
                LabeledField("Bed") { BedPicker(selection: bed) }
            }
            LabeledField("Seed") { SeedPicker(selection: seed) }
            if let source = photo.source, let url = URL(string: source) {
                VStack(alignment: .leading, spacing: 4) {
                    SectionLabel("Catalog picture")
                    Link(url.host() ?? source, destination: url)
                        .font(.system(size: 12)).lineLimit(1).truncationMode(.middle)
                }
            }
            HStack {
                Button { NSWorkspace.shared.activateFileViewerSelecting([model.photoURL(photo)]) } label: {
                    Label("Show in Finder", systemImage: "folder")
                }
                Spacer()
                Button(role: .destructive) { model.deletePhotos([id]) } label: { Label("Remove", systemImage: "trash") }
                    .disabled(!model.canEdit)
                    .help("Remove from photos.json; the file stays in media/photos")
            }
            .buttonStyle(.borderless)
            .font(.system(size: 13, weight: .medium))
        }
        .disabled(!model.canEdit && false)
    }
}

// MARK: - Shared pieces

/// A form field with a small caps label and the app's field background.
struct LabeledField<Content: View>: View {
    let label: String
    @ViewBuilder var content: Content

    init(_ label: String, @ViewBuilder content: () -> Content) {
        self.label = label
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            SectionLabel(label)
            content
                .textFieldStyle(.plain)
                .font(.system(size: 14))
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .frame(minHeight: 34)
                .background(Theme.field, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// None or one of the beds.
struct BedPicker: View {
    @Environment(GardenModel.self) private var model
    @Binding var selection: String?

    var body: some View {
        Picker("Bed", selection: $selection) {
            Text("None").tag(String?.none)
            ForEach(model.beds) { bed in Text(bed.id).tag(String?.some(bed.id)) }
        }
        .labelsHidden()
    }
}

/// None or one of the seed library's packets.
struct SeedPicker: View {
    @Environment(GardenModel.self) private var model
    @Binding var selection: String?

    var body: some View {
        Picker("Seed", selection: $selection) {
            Text("None").tag(String?.none)
            ForEach(model.seeds.sorted { Theme.natural($0.label, $1.label) }) { seed in
                Text(seed.label).tag(String?.some(seed.id))
            }
        }
        .labelsHidden()
    }
}

/// A photo file drawn as a thumbnail, decoded off the main thread and cached.
struct PhotoThumbnail: View {
    let url: URL
    var size: CGFloat = 320
    var fill = true
    @State private var image: NSImage?

    var body: some View {
        ZStack {
            Rectangle().fill(Theme.field)
            if let image {
                if fill {
                    Color.clear.overlay(Image(nsImage: image).resizable().scaledToFill()).clipped()
                } else {
                    Image(nsImage: image).resizable().scaledToFit()
                }
            } else {
                Image(systemName: "photo").font(.system(size: 22)).foregroundStyle(Theme.ink3)
            }
        }
        .task(id: url) { image = await ThumbnailCache.image(url, size: size) }
    }
}

enum ThumbnailCache {
    nonisolated(unsafe) private static let cache = NSCache<NSString, NSImage>()

    static func image(_ url: URL, size: CGFloat) async -> NSImage? {
        let key = "\(url.path)#\(Int(size))" as NSString
        if let hit = cache.object(forKey: key) { return hit }
        let image = await Task.detached(priority: .userInitiated) { () -> NSImage? in
            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
            let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                            kCGImageSourceCreateThumbnailWithTransform: true,
                                            kCGImageSourceThumbnailMaxPixelSize: size * 2]
            guard let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
            return NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
        }.value
        if let image { cache.setObject(image, forKey: key) }
        return image
    }
}
