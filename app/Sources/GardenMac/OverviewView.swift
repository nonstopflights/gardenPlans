import AppKit
import GardenKit
import ImageIO
import SwiftUI

/// Overview: a summary of the garden from the data already loaded. Every card opens its
/// section; cards with nothing to show say so rather than showing made-up numbers.
struct OverviewView: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                header
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 300, maximum: 520), spacing: 16, alignment: .top)],
                          alignment: .leading, spacing: 16) {
                    DaylightCard()
                    FullSunCard()
                    PlannedCard()
                    PlantsSummaryCard()
                    LatestJournalCard()
                    LatestPhotosCard()
                    if !model.problems.isEmpty { ProblemsCard() }
                }
            }
            .padding(24)
            .frame(maxWidth: 1400)
            .frame(maxWidth: .infinity)
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(model.site?.name ?? "Garden").font(.system(size: 26, weight: .bold)).foregroundStyle(Theme.ink)
            Text("\(Date.now.formatted(date: .complete, time: .omitted)) · \(model.site?.place ?? "")")
                .font(.system(size: 13))
                .foregroundStyle(Theme.ink2)
        }
    }
}

/// A card that opens a section when clicked.
private struct OverviewCard<Content: View>: View {
    @Environment(GardenModel.self) private var model
    let title: String
    let symbol: String
    let opens: GardenSection
    @ViewBuilder let content: Content
    @State private var hover = false

    var body: some View {
        Button {
            withAnimation(.snappy) { model.section = opens }
        } label: {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                    Image(systemName: symbol).foregroundStyle(Theme.green).frame(width: 18)
                    Text(title.uppercased())
                        .font(.system(size: 11, weight: .semibold))
                        .tracking(0.6)
                        .foregroundStyle(Theme.ink3)
                    Spacer()
                    Text(opens.title)
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(hover ? Theme.green : Theme.ink3)
                    Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(hover ? Theme.green : Theme.ink3)
                }
                content
            }
            .frame(maxWidth: .infinity, minHeight: 150, alignment: .topLeading)
            .contentShape(Rectangle())
            .card()
            .overlay(RoundedRectangle(cornerRadius: 24, style: .continuous)
                .stroke(hover ? Theme.green.opacity(0.5) : .clear, lineWidth: 1.5))
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
        .animation(.snappy(duration: 0.15), value: hover)
        .help("Open \(opens.title)")
        .accessibilityHint("Opens \(opens.title)")
    }
}

private struct BigNumber: View {
    let value: String
    var unit = ""
    var caption = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value).font(Theme.number(34)).foregroundStyle(Theme.ink)
                if !unit.isEmpty { Text(unit).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.ink2) }
            }
            if !caption.isEmpty {
                Text(caption).font(.system(size: 12)).foregroundStyle(Theme.ink2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

private struct EmptyNote: View {
    let text: String
    var body: some View {
        Text(text).font(.system(size: 13)).foregroundStyle(Theme.ink3)
            .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: - Cards

/// Today's sunrise, sunset and day length at the site (SunEngine, local clock).
private struct DaylightCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        OverviewCard(title: "Daylight today", symbol: "sun.horizon", opens: .sunMap) {
            if let site = model.site {
                let c = Calendar.current.dateComponents([.year, .month, .day], from: .now)
                let day = SunEngine.day(year: c.year ?? 2026, month: c.month ?? 1, day: c.day ?? 1,
                                        latitude: site.latitude, longitude: site.longitude)
                BigNumber(value: SunFormat.hours(day.length), unit: "hours of daylight")
                HStack(spacing: 18) {
                    label("sunrise", SunFormat.clock(day.sunrise))
                    label("sun.max", SunFormat.clock(day.noon))
                    label("sunset", SunFormat.clock(day.sunset))
                }
            } else {
                EmptyNote(text: "No site location loaded.")
            }
        }
    }

    private func label(_ symbol: String, _ text: String) -> some View {
        Label(text, systemImage: symbol)
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(Theme.ink2)
            .monospacedDigit()
    }
}

/// How many beds get six hours or more this month (stored results; the plan's months only).
private struct FullSunCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let (month, inSeason) = shownMonth
        let hours = model.garden.map { g in
            Dictionary(uniqueKeysWithValues: g.beds.compactMap { b in g.hours(b.id, month: month).map { (b.id, $0) } })
        } ?? [:]
        let full = hours.filter { $0.value >= SunScale.fullSunHours }.keys.sorted()
        OverviewCard(title: "Beds in full sun", symbol: "sun.max", opens: .sunMap) {
            if hours.isEmpty {
                EmptyNote(text: "No sun hours stored yet.")
            } else {
                BigNumber(value: "\(full.count)", unit: "of \(hours.count) beds",
                          caption: "\(Int(SunScale.fullSunHours)) hours or more on \(Theme.monthName(month)) 15"
                              + (inSeason ? "" : " (the season's last month; no results for \(Theme.monthName(Self.thisMonth)))"))
                if !full.isEmpty {
                    Text(full.joined(separator: " · "))
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .foregroundStyle(Theme.greenDeep)
                        .lineLimit(2)
                }
            }
        }
    }

    static var thisMonth: Int { Calendar.current.component(.month, from: .now) }

    /// This calendar month when the plan stores it, else the nearest stored month before it.
    private var shownMonth: (Int, Bool) {
        let months = model.garden?.months ?? []
        let m = Self.thisMonth
        if months.contains(m) { return (m, true) }
        return (months.last(where: { $0 < m }) ?? months.last ?? model.month, false)
    }
}

/// The plan for the season of the shown month: crops by bed, and beds resting.
private struct PlannedCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let season = model.season
        let slots = model.planting?.beds.map { ($0.id, $0[season]) } ?? []
        let growing = slots.filter { $0.1.crop != nil }
        OverviewCard(title: "Planned for \(season.rawValue)", symbol: "calendar", opens: .season) {
            if slots.isEmpty {
                EmptyNote(text: "No season plan yet.")
            } else {
                BigNumber(value: "\(growing.count)", unit: "of \(slots.count) beds planted",
                          caption: "\(slots.count - growing.count) resting or open · \(String(model.planting?.year ?? model.date.year)) plan")
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(growing.prefix(4), id: \.0) { id, slot in
                        HStack(spacing: 8) {
                            Text(id).font(.system(size: 12, weight: .bold, design: .rounded)).frame(width: 26, alignment: .leading)
                            Text(slot.label).font(.system(size: 12)).lineLimit(1)
                        }
                        .foregroundStyle(Theme.ink)
                    }
                    if growing.count > 4 {
                        Text("and \(growing.count - 4) more").font(.system(size: 12)).foregroundStyle(Theme.ink3)
                    }
                }
            }
        }
    }
}

/// Plant count by height, and how many still need seeds.
private struct PlantsSummaryCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let plants = model.plants
        OverviewCard(title: "Plants", symbol: "leaf", opens: .plants) {
            if plants.isEmpty {
                EmptyNote(text: "No plants yet.")
            } else {
                let missing = plants.filter { !$0.seedsReady }.count
                BigNumber(value: "\(plants.count)", unit: "plants",
                          caption: missing == 0 ? "All seeds on hand" : "\(missing) still need seeds")
                HStack(spacing: 14) {
                    ForEach([HeightClass.tall, .medium, .short], id: \.self) { h in
                        HStack(spacing: 5) {
                            RoundedRectangle(cornerRadius: 3).fill(Theme.heightFill(h)).frame(width: 11, height: 11)
                            Text("\(plants.filter { $0.height == h }.count) \(h.rawValue)")
                                .font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.ink2)
                        }
                    }
                }
            }
        }
    }
}

/// The three newest journal entries.
private struct LatestJournalCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let entries = Array((model.garden?.journal(bed: nil) ?? []).prefix(3))
        OverviewCard(title: "Latest journal", symbol: "book", opens: .journal) {
            if entries.isEmpty {
                EmptyNote(text: "No journal entries yet.")
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(entries) { e in
                        VStack(alignment: .leading, spacing: 2) {
                            Text([OverviewDay.text(e.date), e.bed.map { "Bed \($0)" }].compactMap { $0 }.joined(separator: " · "))
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(Theme.ink3)
                            Text(e.text).font(.system(size: 13)).foregroundStyle(Theme.ink).lineLimit(2)
                        }
                    }
                }
            }
        }
    }
}

/// Thumbnails of the newest photos.
private struct LatestPhotosCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let all = model.garden?.photos ?? []
        let photos = Array(all.sorted { ($0.takenOn, $0.id) > ($1.takenOn, $1.id) }.prefix(4))
        OverviewCard(title: "Latest photos", symbol: "photo.on.rectangle", opens: .photos) {
            if photos.isEmpty {
                EmptyNote(text: "No photos yet.")
            } else {
                let folder = OverviewPhotos.folder(model.repository)
                HStack(spacing: 8) {
                    ForEach(photos) { p in
                        OverviewThumb(url: folder.map { p.url(in: $0) })
                            .accessibilityLabel(p.caption ?? "Photo from \(OverviewDay.text(p.takenOn))")
                    }
                }
                Text("\(all.count) photos · newest \(OverviewDay.text(photos[0].takenOn))")
                    .font(.system(size: 12)).foregroundStyle(Theme.ink2)
            }
        }
    }
}

/// Data problems the loader or validator found.
private struct ProblemsCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let problems = model.problems
        OverviewCard(title: "Data problems", symbol: "exclamationmark.triangle", opens: .plants) {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(Array(problems.prefix(4).enumerated()), id: \.offset) { _, p in
                    Text(p).font(.system(size: 12)).foregroundStyle(Theme.warnInk).lineLimit(2)
                }
                if problems.count > 4 {
                    Text("and \(problems.count - 4) more").font(.system(size: 12)).foregroundStyle(Theme.ink3)
                }
            }
        }
    }
}

// MARK: - Helpers

private enum OverviewDay {
    /// "Oct 3" from "2026-10-03" (with the year when it is not this year).
    static func text(_ day: String) -> String {
        let p = day.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3, let date = Calendar.current.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) else { return day }
        let thisYear = Calendar.current.component(.year, from: .now) == p[0]
        return date.formatted(thisYear ? .dateTime.month(.abbreviated).day() : .dateTime.month(.abbreviated).day().year())
    }
}

enum OverviewPhotos {
    /// The photos folder for the file store; for other stores, the checkout's media/photos.
    static func folder(_ repository: any GardenRepository) -> URL? {
        if let files = repository as? FileRepository { return files.photosFolder }
        let checkout = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let folder = checkout.appending(path: "media/photos")
        return FileManager.default.fileExists(atPath: folder.path) ? folder : nil
    }

    /// A small thumbnail, decoded off the main thread.
    static func thumbnail(_ url: URL, size: Int) async -> NSImage? {
        await Task.detached(priority: .utility) {
            guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
            let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                            kCGImageSourceCreateThumbnailWithTransform: true,
                                            kCGImageSourceThumbnailMaxPixelSize: size]
            guard let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, options as CFDictionary) else { return nil }
            return NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
        }.value
    }
}

private struct OverviewThumb: View {
    let url: URL?
    @State private var image: NSImage?

    var body: some View {
        RoundedRectangle(cornerRadius: 10, style: .continuous)
            .fill(Theme.line)
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let image {
                    Image(nsImage: image).resizable().scaledToFill()
                } else {
                    Image(systemName: "photo").foregroundStyle(Theme.ink3)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .frame(maxWidth: 110)
            .task(id: url) {
                guard let url else { return }
                image = await OverviewPhotos.thumbnail(url, size: 240)
            }
    }
}
