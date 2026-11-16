import GardenKit
import SwiftUI

/// Journal (S4): entries newest first, filtered by bed, with an editor on the right.
/// A new entry is a draft until Save entry adds it to journal.json.
struct JournalView: View {
    @Environment(GardenModel.self) private var model

    private var subtitle: String {
        let beds = Set(model.journal.compactMap(\.bed)).count
        return "\(model.journal.count) \(model.journal.count == 1 ? "entry" : "entries") · \(beds) \(beds == 1 ? "bed" : "beds") mentioned"
    }

    private var entries: [JournalEntry] { model.garden?.journal(bed: model.journalBed) ?? [] }

    var body: some View {
        @Bindable var model = model
        let entries = entries
        VStack(alignment: .leading, spacing: 16) {
            ScreenHeader(subtitle: subtitle, title: "Journal") {
                HStack(spacing: 10) {
                    Picker("Bed", selection: $model.journalBed) {
                        Text("All beds").tag(String?.none)
                        ForEach(model.beds) { Text("Bed \($0.id)").tag(String?.some($0.id)) }
                    }
                    .labelsHidden()
                    .fixedSize()
                    Button { model.newJournalEntry(bed: model.journalBed) } label: { Label("New Entry", systemImage: "square.and.pencil") }
                        .buttonStyle(GreenButtonStyle())
                        .keyboardShortcut("n", modifiers: [.command, .shift])
                        .disabled(!model.canEdit)
                        .help("Write a new entry (⇧⌘N)")
                }
            }
            HStack(alignment: .top, spacing: 20) {
                list(entries)
                    .frame(width: 360)
                    .frame(maxHeight: .infinity)
                    .card(padding: 0)
                ScrollView {
                    JournalEditor().frame(maxWidth: .infinity)
                }
                .scrollIndicators(.never)
                .frame(maxWidth: .infinity)
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 20)
        .padding(.bottom, 24)
        .onAppear {
            if model.journalDraft == nil, model.selectedEntry == nil { model.selectedEntry = entries.first?.id }
        }
    }

    private func list(_ entries: [JournalEntry]) -> some View {
        @Bindable var model = model
        return List(selection: Binding(get: { model.journalDraft != nil ? "draft" : model.selectedEntry },
                                       set: { id in
                                           guard let id, id != "draft" else { return }
                                           model.selectedEntry = id
                                       })) {
            if let draft = model.journalDraft {
                row(draft, draft: true).tag("draft")
            }
            ForEach(entries) { entry in
                row(entry, draft: false).tag(entry.id)
                    .contextMenu {
                        Button("Delete Entry", role: .destructive) { model.deleteEntries([entry.id]) }
                            .disabled(!model.canEdit)
                    }
            }
        }
        .listStyle(.inset)
        .scrollContentBackground(.hidden)
        .onDeleteCommand {
            if let id = model.selectedEntry, model.journalDraft == nil, model.canEdit { model.deleteEntries([id]) }
        }
        .overlay {
            if entries.isEmpty && model.journalDraft == nil {
                ContentUnavailableView(model.journal.isEmpty ? "No entries yet" : "Nothing for this bed",
                                       systemImage: "book.closed",
                                       description: Text("Use New Entry to write one."))
            }
        }
    }

    private func row(_ entry: JournalEntry, draft: Bool) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Text(PhotosView.dayTitle(entry.date))
                    .font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.ink2)
                if let bed = entry.bed {
                    Text("Bed \(bed)").font(.system(size: 11, weight: .bold))
                        .padding(.horizontal, 6).padding(.vertical, 1)
                        .background(Theme.greenSoft, in: Capsule()).foregroundStyle(Theme.greenDeep)
                }
                if let n = entry.photos?.count, n > 0 {
                    Label("\(n)", systemImage: "photo").font(.system(size: 11)).foregroundStyle(Theme.ink3)
                }
                Spacer()
                if draft {
                    Text("Draft").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.warnInk)
                }
            }
            Text(entry.text.isEmpty ? "New entry" : entry.text)
                .font(.system(size: 13)).foregroundStyle(entry.text.isEmpty ? Theme.ink3 : Theme.ink)
                .lineLimit(2)
        }
        .padding(.vertical, 4)
    }
}

/// The draft or the selected entry: date, bed, seed, text and photos. Saved entries
/// save as you type (with undo); a draft waits for Save entry.
struct JournalEditor: View {
    @Environment(GardenModel.self) private var model
    @State private var importing = false
    @State private var choosing = false
    @FocusState private var textFocused: Bool

    /// Reads and writes the draft, or the selected entry through `updateEntry`.
    private func field<T>(_ name: String, _ key: WritableKeyPath<JournalEntry, T>, _ fallback: T) -> Binding<T> {
        Binding(get: {
            if let draft = model.journalDraft { return draft[keyPath: key] }
            return model.selectedEntry.flatMap { model.entry($0) }?[keyPath: key] ?? fallback
        }, set: { value in
            if model.journalDraft != nil { model.journalDraft?[keyPath: key] = value; return }
            if let id = model.selectedEntry { model.updateEntry(id, name) { $0[keyPath: key] = value } }
        })
    }

    private var current: JournalEntry? { model.journalDraft ?? model.selectedEntry.flatMap { model.entry($0) } }

    var body: some View {
        if let entry = current {
            editor(entry, draft: model.journalDraft != nil)
        } else {
            VStack(spacing: 8) {
                Image(systemName: "book").font(.system(size: 26)).foregroundStyle(Theme.green)
                Text("No entry selected").font(.system(size: 15, weight: .semibold)).foregroundStyle(Theme.ink)
                Text("Pick an entry, or start a new one.").font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            .frame(maxWidth: .infinity, minHeight: 200)
            .card()
        }
    }

    private func editor(_ entry: JournalEntry, draft: Bool) -> some View {
        let date = field("Date", \.date, "")
        let dateBinding = Binding<Date>(get: { GardenModel.date(date.wrappedValue) ?? .now }, set: { date.wrappedValue = GardenModel.day($0) })
        let photos = (entry.photos ?? []).compactMap { model.photo($0) }
        return VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text(draft ? "New entry" : PhotosView.dayTitle(entry.date))
                        .font(.system(size: 20, weight: .bold)).foregroundStyle(Theme.ink)
                    Spacer()
                    if draft {
                        Button("Discard") { model.journalDraft = nil }
                            .buttonStyle(.borderless)
                        Button("Save entry") { model.saveDraft() }
                            .buttonStyle(GreenButtonStyle())
                            .keyboardShortcut("s", modifiers: [.command])
                            .disabled(entry.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !model.canEdit)
                    }
                }
                HStack(spacing: 10) {
                    LabeledField("Date") { DatePicker("Date", selection: dateBinding, displayedComponents: .date).labelsHidden() }
                    LabeledField("Bed") { BedPicker(selection: field("Bed", \.bed, nil)) }
                    LabeledField("Seed") { SeedPicker(selection: field("Seed", \.seed, nil)) }
                }
                LabeledField("Entry") {
                    TextEditor(text: field("Text", \.text, ""))
                        .scrollContentBackground(.hidden)
                        .font(.system(size: 14))
                        .frame(minHeight: 180)
                        .focused($textFocused)
                }
                if draft {
                    Text("This entry is a draft until you save it.")
                        .font(.system(size: 12)).foregroundStyle(Theme.ink2)
                }
            }
            .card()

            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    SectionLabel("Photos")
                    Spacer()
                    Menu {
                        Button("Import Files…") { importing = true }
                        Button("Choose from Photos…") { choosing = true }
                    } label: { Label("Attach", systemImage: "paperclip") }
                        .fixedSize()
                        .disabled(!model.canEdit)
                }
                if photos.isEmpty {
                    Text("No photos attached.").font(.system(size: 13)).foregroundStyle(Theme.ink2)
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 8)], spacing: 8) {
                        ForEach(photos) { photo in
                            PhotoThumbnail(url: model.photoURL(photo), size: 160)
                                .aspectRatio(1, contentMode: .fit)
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                .contextMenu {
                                    Button("Detach") { detach(photo.id) }.disabled(!model.canEdit)
                                }
                                .help(photo.caption ?? photo.file)
                        }
                    }
                }
            }
            .card()

            if !draft {
                Button(role: .destructive) { if let id = model.selectedEntry { model.deleteEntries([id]) } } label: {
                    Label("Delete Entry", systemImage: "trash")
                }
                .buttonStyle(.borderless)
                .disabled(!model.canEdit)
            }
        }
        .onAppear { if draft { textFocused = true } }
        .fileImporter(isPresented: $importing, allowedContentTypes: GardenModel.imageTypes, allowsMultipleSelection: true) { result in
            guard case let .success(urls) = result else { return }
            attachNew(urls)
        }
        .sheet(isPresented: $choosing) {
            PhotoChooser(already: Set(entry.photos ?? []), bed: entry.bed) { ids in attach(ids) }
        }
    }

    private func attachNew(_ urls: [URL]) {
        let entry = current
        if model.journalDraft != nil {
            let ids = model.importPhotos(urls, bed: entry?.bed, seed: entry?.seed)
            model.journalDraft?.photos = (model.journalDraft?.photos ?? []) + ids
        } else if let id = model.selectedEntry {
            model.importPhotos(urls, bed: entry?.bed, seed: entry?.seed, attachTo: id)
        }
    }

    private func attach(_ ids: [Photo.ID]) {
        guard !ids.isEmpty else { return }
        if model.journalDraft != nil {
            model.journalDraft?.photos = (model.journalDraft?.photos ?? []) + ids
        } else if let id = model.selectedEntry {
            model.updateEntry(id, "Photos") { $0.photos = ($0.photos ?? []) + ids }
        }
    }

    private func detach(_ photo: Photo.ID) {
        if model.journalDraft != nil {
            model.journalDraft?.photos?.removeAll { $0 == photo }
        } else if let id = model.selectedEntry {
            model.updateEntry(id, "Photos") { e in
                e.photos?.removeAll { $0 == photo }
                if e.photos?.isEmpty == true { e.photos = nil }
            }
        }
    }
}

/// Pick existing photos to attach to an entry (the entry's bed first).
struct PhotoChooser: View {
    @Environment(GardenModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let already: Set<Photo.ID>
    let bed: String?
    let done: ([Photo.ID]) -> Void
    @State private var picked = Set<Photo.ID>()

    var body: some View {
        let photos = model.photos.filter { !already.contains($0.id) }
            .sorted { ($0.bed == bed && bed != nil ? 0 : 1, $1.takenOn, $0.id) < ($1.bed == bed && bed != nil ? 0 : 1, $0.takenOn, $1.id) }
        VStack(alignment: .leading, spacing: 12) {
            Text("Attach photos").font(.system(size: 18, weight: .bold))
            ScrollView {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 110), spacing: 8)], spacing: 8) {
                    ForEach(photos) { photo in
                        let on = picked.contains(photo.id)
                        PhotoThumbnail(url: model.photoURL(photo), size: 160)
                            .aspectRatio(1, contentMode: .fit)
                            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).stroke(on ? Theme.green : .clear, lineWidth: 3))
                            .onTapGesture { if on { picked.remove(photo.id) } else { picked.insert(photo.id) } }
                            .help(photo.caption ?? photo.file)
                    }
                }
            }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Attach \(picked.count)") {
                    done(photos.map(\.id).filter(picked.contains)); dismiss()
                }
                .keyboardShortcut(.defaultAction)
                .disabled(picked.isEmpty)
            }
        }
        .padding(20)
        .frame(width: 640, height: 520)
    }
}
