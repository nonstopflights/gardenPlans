import AppKit
import GardenKit
import ImageIO
import UniformTypeIdentifiers

/// Seed library, journal and photo editing (S3 to S5). Every change goes through
/// `commit`, so it gets undo, validation and autosave like plants.
extension GardenModel {
    // MARK: Seeds

    func seed(_ id: Seed.ID) -> Seed? { seeds.first { $0.id == id } }

    func updateSeed(_ id: Seed.ID, _ field: String, _ change: (inout Seed) -> Void) {
        var seeds = self.seeds
        guard let i = seeds.firstIndex(where: { $0.id == id }) else { return }
        var seed = seeds[i]
        change(&seed)
        guard seed != seeds[i] else { return }
        seeds[i] = seed
        commit(seeds: seeds, action: "Edit \(field)", coalesceKey: "seed.\(id).\(field)")
    }

    @discardableResult
    func addSeed(status: SeedStatus = .current) -> Seed.ID? {
        guard garden != nil else { return nil }
        var seeds = self.seeds
        let id = Seed.makeID(name: "New seed", variety: "", taken: Set(seeds.map(\.id)))
        seeds.append(Seed(id: id, name: "New seed", status: status))
        commit(seeds: seeds, action: "Add Seed")
        selectedSeed = id
        return id
    }

    /// Delete seeds, and clear the plants, photos and journal entries that pointed to them
    /// (one undo step).
    func deleteSeeds(_ ids: Set<Seed.ID>) {
        guard garden != nil, !ids.isEmpty else { return }
        let plants = self.plants.map { p in var p = p; if let s = p.seed, ids.contains(s) { p.seed = nil }; return p }
        let photos = self.photos.map { p in var p = p; if let s = p.seed, ids.contains(s) { p.seed = nil }; return p }
        let journal = self.journal.map { e in var e = e; if let s = e.seed, ids.contains(s) { e.seed = nil }; return e }
        commit(plants: plants, seeds: self.seeds.filter { !ids.contains($0.id) }, journal: journal, photos: photos,
               action: ids.count == 1 ? "Delete Seed" : "Delete Seeds")
        if let s = selectedSeed, ids.contains(s) { selectedSeed = nil }
    }

    func photos(forSeed id: Seed.ID) -> [Photo] { photos.filter { $0.seed == id } }

    // MARK: Journal

    func entry(_ id: JournalEntry.ID) -> JournalEntry? { journal.first { $0.id == id } }

    /// Start a new entry for a bed (today's date) and show it in the Journal.
    func newJournalEntry(bed: String?) {
        journalDraft = JournalEntry(id: "", date: Self.today(), bed: bed, text: "")
        selectedEntry = nil
        section = .journal
    }

    /// Add the draft to the journal. It stays in the editor (now as a saved entry).
    func saveDraft() {
        guard var draft = journalDraft, !draft.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        var journal = self.journal
        let words = draft.text.split { !$0.isLetter && !$0.isNumber }.prefix(4).joined(separator: " ")
        draft = JournalEntry(id: Plant.makeID(name: draft.date, variety: String(words), taken: Set(journal.map(\.id))),
                             date: draft.date, bed: draft.bed, plant: draft.plant, seed: draft.seed,
                             text: draft.text, photos: draft.photos)
        journal.append(draft)
        commit(journal: journal, action: "Add Journal Entry")
        journalDraft = nil
        selectedEntry = draft.id
    }

    func updateEntry(_ id: JournalEntry.ID, _ field: String, _ change: (inout JournalEntry) -> Void) {
        var journal = self.journal
        guard let i = journal.firstIndex(where: { $0.id == id }) else { return }
        var entry = journal[i]
        change(&entry)
        guard entry != journal[i] else { return }
        journal[i] = entry
        commit(journal: journal, action: "Edit \(field)", coalesceKey: "entry.\(id).\(field)")
    }

    func deleteEntries(_ ids: Set<JournalEntry.ID>) {
        guard garden != nil, !ids.isEmpty else { return }
        commit(journal: self.journal.filter { !ids.contains($0.id) }, action: ids.count == 1 ? "Delete Entry" : "Delete Entries")
        if let s = selectedEntry, ids.contains(s) { selectedEntry = nil }
    }

    static func today() -> String { day(Date()) }

    static func day(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 2026, c.month ?? 1, c.day ?? 1)
    }

    static func date(_ day: String) -> Date? {
        let p = day.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        return Calendar.current.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
    }

    // MARK: Photos

    /// Where photo files live: `media/photos/` beside the data folder. With server storage
    /// the files stay on this Mac, in the checkout's media/photos.
    var photosFolder: URL {
        if let files = repository as? FileRepository { return files.photosFolder }
        // #filePath is app/Sources/GardenMac/LibraryModel.swift; the repo root is four levels up.
        return URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().appending(path: "media/photos", directoryHint: .isDirectory)
    }

    func photo(_ id: Photo.ID) -> Photo? { photos.first { $0.id == id } }

    func photoURL(_ photo: Photo) -> URL { photo.url(in: photosFolder) }

    func updatePhoto(_ id: Photo.ID, _ field: String, _ change: (inout Photo) -> Void) {
        var photos = self.photos
        guard let i = photos.firstIndex(where: { $0.id == id }) else { return }
        var photo = photos[i]
        change(&photo)
        guard photo != photos[i] else { return }
        photos[i] = photo
        commit(photos: photos, action: "Edit \(field)", coalesceKey: "photo.\(id).\(field)")
    }

    /// Remove photos from the index (and from the entries that show them). The files stay
    /// in media/photos/ so Undo can bring them back.
    func deletePhotos(_ ids: Set<Photo.ID>) {
        guard garden != nil, !ids.isEmpty else { return }
        let journal = self.journal.map { e in
            var e = e
            if let p = e.photos, p.contains(where: ids.contains) { e.photos = p.filter { !ids.contains($0) }; if e.photos!.isEmpty { e.photos = nil } }
            return e
        }
        commit(journal: journal, photos: self.photos.filter { !ids.contains($0.id) },
               action: ids.count == 1 ? "Delete Photo" : "Delete Photos")
    }

    static let imageTypes: [UTType] = [.jpeg, .png, .heic, .tiff, .gif, .webP]

    /// Copy image files into media/photos/ and add them to photos.json (one undo step).
    /// The date comes from the picture's EXIF data, else the file's creation date.
    /// Returns the new photo ids; `attachTo` also adds them to that journal entry.
    @discardableResult
    func importPhotos(_ urls: [URL], bed: String? = nil, seed: String? = nil, attachTo entry: JournalEntry.ID? = nil) -> [Photo.ID] {
        guard canEdit else { return [] }
        let folder = photosFolder
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var photos = self.photos
        var taken = Set(photos.map(\.id))
        var files = Set(photos.map(\.file))
        if let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) { files.formUnion(names) }
        var added: [Photo.ID] = []
        for url in urls {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            guard let type = UTType(filenameExtension: url.pathExtension), type.conforms(to: .image) else { continue }
            let day = Self.day(Self.takenDate(url) ?? .now)
            let base = url.deletingPathExtension().lastPathComponent
            let id = Plant.makeID(name: day, variety: base, taken: taken)
            let ext = url.pathExtension.lowercased()
            var file = "\(id).\(ext)", n = 2
            while files.contains(file) { file = "\(id)-\(n).\(ext)"; n += 1 }
            do {
                try FileManager.default.copyItem(at: url, to: folder.appending(path: file))
            } catch {
                continue
            }
            taken.insert(id)
            files.insert(file)
            photos.append(Photo(id: id, file: file, takenOn: day, bed: bed, seed: seed))
            added.append(id)
        }
        guard !added.isEmpty else { return [] }
        var journal: [JournalEntry]?
        if let entry, var all = garden?.journal, let i = all.firstIndex(where: { $0.id == entry }) {
            all[i].photos = (all[i].photos ?? []) + added
            journal = all
        }
        commit(journal: journal, photos: photos, action: added.count == 1 ? "Import Photo" : "Import Photos")
        return added
    }

    private static func takenDate(_ url: URL) -> Date? {
        if let source = CGImageSourceCreateWithURL(url as CFURL, nil),
           let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
           let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any],
           let text = exif[kCGImagePropertyExifDateTimeOriginal] as? String {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.dateFormat = "yyyy:MM:dd HH:mm:ss"
            if let d = f.date(from: text) { return d }
        }
        return (try? url.resourceValues(forKeys: [.creationDateKey]))?.creationDate
    }
}
