import Foundation

// Phase 5 presentation extras: the pure parts (tour stops, time presets, the season
// time-lapse, the year sweep, the crop-shade what-if and what stands in each bed per season).
// The Mac app's walkthrough drives the camera and the scene from these.

// MARK: - Time presets

public enum DayPresets {
    /// Sunrise, 9 AM, Noon, 3 PM, 6 PM and Sunset for a day, in local clock hours.
    public static func presets(_ day: SunEngine.Day) -> [(name: String, hours: Double)] {
        [("Sunrise", day.sunrise + 0.05), ("9 AM", 9), ("Noon", 12), ("3 PM", 15), ("6 PM", 18), ("Sunset", day.sunset - 0.05)]
    }

    /// The preset index `step` places from the clock: from between two presets, +1 goes to
    /// the next one and −1 to the previous one. Held at either end.
    public static func step(from hours: Double, by step: Int, in presets: [Double]) -> Int {
        guard !presets.isEmpty else { return 0 }
        if let on = presets.firstIndex(where: { abs($0 - hours) < 0.05 }) {
            return min(max(on + step, 0), presets.count - 1)
        }
        let next = presets.firstIndex { $0 > hours } ?? presets.count
        let i = step > 0 ? next + step - 1 : next + step
        return min(max(i, 0), presets.count - 1)
    }
}

// MARK: - What stands in a bed each season

extension Garden {
    /// The height class standing in each bed in a season; beds with nothing planned (or
    /// resting) are left out. The tallest placed plant for that bed and season decides;
    /// without placed plants the bed's own height class (its summer layout) is used.
    public func cropHeights(season: GardenSeason) -> [String: HeightClass] {
        var out: [String: HeightClass] = [:]
        for plan in planting.beds {
            let slot = plan[season]
            let crop = slot.crop?.trimmingCharacters(in: .whitespaces) ?? ""
            if slot.resting || crop.isEmpty || crop.lowercased() == "none" { continue }
            let placed = plants.filter { $0.bed == plan.id && $0.season == season }.compactMap(\.height)
            out[plan.id] = placed.max() ?? plan.height
        }
        return out
    }
}

// MARK: - Crop-shade what-if

/// What a 6 ft crop filling one bed does to the others, from cropshade.json.
///
/// cropshade.json is keyed by *month* (6 = June 15, 8 = August 15; see
/// scripts/sun/cropshade.js), not by crop height: every entry is a 6 ft crop (top 7.5 ft above
/// the ground) filling the whole bed.
public struct CropWhatIf: Sendable, Equatable {
    public struct Change: Sendable, Equatable {
        public let bed: String
        public let before: Double
        public let after: Double
        public var loss: Double { before - after }
    }

    public static let cropFeet = CropShade.cropFeet

    public let bed: String
    public let month: Int
    /// Beds that lose sun, largest loss first.
    public let changes: [Change]

    public var totalLoss: Double { changes.reduce(0) { $0 + $1.loss } }

    /// Hours for every bed with the crop in place.
    public func apply(to hours: [String: Double]) -> [String: Double] {
        var out = hours
        for c in changes { out[c.bed] = c.after }
        return out
    }
}

extension CropShade {
    /// Put a 6 ft crop in `bed`: each neighbour loses its cropshade.json hours for `month`,
    /// never going below zero. `hours` are the beds' stored hours for that month.
    public func whatIf(cropIn bed: String, month: Int = 6, hours: [String: Double]) -> CropWhatIf {
        let changes = losses(cropIn: bed, month: month).compactMap { loss -> CropWhatIf.Change? in
            guard loss.bed != bed, loss.hours > 0, let before = hours[loss.bed] else { return nil }
            return .init(bed: loss.bed, before: before, after: max(0, before - loss.hours))
        }
        return CropWhatIf(bed: bed, month: month, changes: changes.sorted { $0.loss > $1.loss })
    }
}

/// The Plants screen's shade note for a tall plant in `bed`, from cropshade.json's months.
public enum CropShadeNote {
    static let monthNames = [6: "June", 8: "August"]

    public static func text(bed: String, shade: CropShade) -> String? {
        let worst = shade.worst(cropIn: bed)
        guard !worst.isEmpty else { return nil }
        let name = { (m: Int) in monthNames[m] ?? Calendar(identifier: .gregorian).monthSymbols[m - 1] }
        let hit = worst.filter { $0.bed != nil }
        guard !hit.isEmpty else {
            return "As a \(CropShade.cropFeet) ft crop here it casts no shade worth noting on its neighbours."
        }
        let first = hit[0]
        var text = String(format: "As a %d ft crop here it costs bed %@ %.1f h of sun a day in %@",
                          CropShade.cropFeet, first.bed!, first.hours, name(first.month))
        for w in hit.dropFirst() {
            let who = w.bed == first.bed ? "" : "bed \(w.bed!) "
            text += String(format: " and %@%.1f h in %@", who, w.hours, name(w.month))
        }
        return text + "."
    }
}

// MARK: - Season time-lapse

/// March → October as one 0…1 progress: the stored months sit at even steps and bed hours
/// blend between neighbouring months.
public struct SeasonLapse: Sendable, Equatable {
    public let months: [Int]

    public init(months: [Int]) { self.months = months.isEmpty ? [6] : months }

    private var span: Double { Double(max(months.count - 1, 1)) }

    /// Index of the month at or before `progress`, and how far toward the next one.
    public func position(_ progress: Double) -> (index: Int, fraction: Double) {
        let x = min(max(progress, 0), 1) * span
        let i = min(Int(x.rounded(.down)), months.count - 1)
        return (i, x - Double(i))
    }

    /// The month shown at `progress` (the nearest stored month).
    public func month(at progress: Double) -> Int {
        let p = position(progress)
        return months[min(p.index + (p.fraction >= 0.5 ? 1 : 0), months.count - 1)]
    }

    public func season(at progress: Double) -> GardenSeason { GardenSeason(month: month(at: progress)) ?? .summer }

    public func progress(ofIndex i: Int) -> Double { Double(min(max(i, 0), months.count - 1)) / span }

    /// Progress of the month `step` stored months away from the one shown.
    public func stepped(from progress: Double, by step: Int) -> Double {
        let shown = months.firstIndex(of: month(at: progress)) ?? 0
        return self.progress(ofIndex: shown + step)
    }

    /// A bed's hours at `progress`, blended between the stored months either side.
    public func hours(_ garden: Garden, bed: String, at progress: Double) -> Double? {
        let p = position(progress)
        guard let a = garden.hours(bed, month: months[p.index]) else { return nil }
        guard p.index + 1 < months.count, let b = garden.hours(bed, month: months[p.index + 1]) else { return a }
        return a + (b - a) * p.fraction
    }
}

// MARK: - Year sweep

public enum YearSweep {
    /// The calendar day at `progress` (0 = January 1, 1 = December 31).
    public static func date(progress: Double, year: Int) -> (month: Int, day: Int) {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        let start = cal.date(from: DateComponents(year: year, month: 1, day: 1))!
        let days = cal.range(of: .day, in: .year, for: start)?.count ?? 365
        let offset = Int((min(max(progress, 0), 1) * Double(days - 1)).rounded())
        let date = cal.date(byAdding: .day, value: offset, to: start)!
        let c = cal.dateComponents([.month, .day], from: date)
        return (c.month ?? 1, c.day ?? 1)
    }

    /// Progress for a calendar day.
    public static func progress(year: Int, month: Int, day: Int) -> Double {
        let days = Double(SunEngine.dayOfYear(year: year, month: 12, day: 31))
        return Double(SunEngine.dayOfYear(year: year, month: month, day: day) - 1) / max(days - 1, 1)
    }
}

// MARK: - Guided tour

public enum GuidedTour {
    public enum Kind: String, Sendable, CaseIterable { case overview, sunniest, shadiest, tallNorthWest }

    public struct Stop: Sendable, Equatable {
        public let kind: Kind
        /// The bed the camera goes to (none for the overview).
        public let bed: String?
        /// Local clock hours the scene shows at this stop.
        public let clock: Double
        public let title: String
        public let caption: String
    }

    /// When shadows point away from a bed's south-east half: while the sun stands on the
    /// south-east side of the beds' long axis (`axisBearing`, the v direction), shadows fall
    /// north-west. Returns the share of daylight that holds and the clock time it ends.
    public static func northWestShadow(year: Int, month: Int, day: Int, latitude: Double, longitude: Double,
                                       axisBearing: Double) -> (share: Double, until: Double) {
        let d = SunEngine.day(year: year, month: month, day: day, latitude: latitude, longitude: longitude)
        var total = 0, away = 0
        var until = d.sunrise
        var t = d.sunrise
        while t < d.sunset {
            let sun = SunEngine.position(at: SunEngine.date(year: year, month: month, day: day, localHours: t),
                                         latitude: latitude, longitude: longitude)
            let rel = (sun.azimuth - axisBearing).truncatingRemainder(dividingBy: 360)
            let r = rel < 0 ? rel + 360 : rel
            total += 1
            if r > 0 && r < 180 { away += 1; until = t }
            t += 1.0 / 60
        }
        return (total == 0 ? 0 : Double(away) / Double(total), until)
    }

    /// The four stops for a month, picked from the data: overview, the sunniest and the
    /// shadiest bed by stored hours, and the sunniest bed holding tall crops that season.
    public static func stops(garden: Garden, month: Int, year: Int, day: Int = 21) -> [Stop] {
        let hours = garden.hours(month: month)
        let monthName = Self.monthName(month)
        var out: [Stop] = []

        let full = SunRanking.fullSunCount(hours)
        out.append(Stop(kind: .overview, bed: nil, clock: 12, title: "The garden in \(monthName)",
                        caption: "\(hours.count) beds under the real sun on \(monthName) \(day). \(full) of them get full sun, 6 hours or more a day."))

        func window(_ bed: String) -> String {
            guard let tod = garden.sunByTimeOfDay[bed]?[month] else { return "" }
            let best = tod.bins.indices.max { tod.bins[$0] < tod.bins[$1] } ?? 0
            return " Most of it comes \(SunByTimeOfDay.windows[best].lowercased().replacingOccurrences(of: "–", with: " to "))."
        }
        func names(_ ids: [String]) -> String { ids.count == 1 ? ids[0] : ids.dropLast().joined(separator: ", ") + " and " + ids.last! }

        let top = SunRanking.sunniest(hours), bottom = SunRanking.shadiest(hours)
        if let top {
            out.append(Stop(kind: .sunniest, bed: top.ids[0], clock: 12, title: "Sunniest: \(names(top.ids))",
                            caption: String(format: "%.1f hours of direct sun a day in %@, the most of any bed.", top.hours, monthName)
                                + window(top.ids[0])))
        }
        if let bottom {
            let gap = (top?.hours ?? bottom.hours) - bottom.hours
            out.append(Stop(kind: .shadiest, bed: bottom.ids[0], clock: 16, title: "Shadiest: \(names(bottom.ids))",
                            caption: String(format: "%.1f hours a day in %@, %.1f fewer than the sunniest bed.", bottom.hours, monthName, gap)
                                + window(bottom.ids[0])))
        }

        let season = GardenSeason(month: month) ?? .summer
        let tall = garden.cropHeights(season: season).filter { $0.value == .tall }.keys
        if let bed = tall.max(by: { (hours[$0] ?? 0, $1) < (hours[$1] ?? 0, $0) }) {
            let nw = northWestShadow(year: year, month: month, day: day, latitude: garden.site.latitude,
                                     longitude: garden.site.longitude, axisBearing: garden.site.bedFrame.vBearingDegrees)
            let crop = garden.planting.bed(bed)?[season].crop.map { " (\($0.split(whereSeparator: { $0 == ":" || $0 == "," }).first.map(String.init) ?? $0))" } ?? ""
            out.append(Stop(kind: .tallNorthWest, bed: bed, clock: 11, title: "Why tall crops sit on the north-west side",
                            caption: "Until about \(clock(nw.until)) the sun stands south-east of the beds' long side, so shadows fall north-west, off the bed. "
                                + "That is \(Int((nw.share * 100).rounded()))% of \(monthName)'s daylight. Caged crops on the north-west edge of \(bed)\(crop) shade the path, not the short plants beside them."))
        }
        return out
    }

    public static func clock(_ h: Double) -> String {
        let total = Int((h * 60).rounded())
        let hh = total / 60, mm = total % 60
        return String(format: "%d:%02d %@", (hh + 11) % 12 + 1, mm, hh < 12 ? "AM" : "PM")
    }

    static func monthName(_ month: Int) -> String {
        var cal = Calendar(identifier: .gregorian)
        cal.locale = Locale(identifier: "en_US_POSIX")
        return cal.monthSymbols[(month - 1 + 12) % 12]
    }
}
