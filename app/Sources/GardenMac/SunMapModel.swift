import Foundation
import GardenKit
import Observation

/// A local calendar day.
struct SunDate: Hashable, Sendable {
    var year: Int, month: Int, day: Int

    /// The stored sun hours are for the 15th of each month.
    var isStoredDay: Bool { day == 15 }

    init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    init(_ date: Date, calendar: Calendar = .current) {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        self.init(year: c.year ?? 2026, month: c.month ?? 6, day: c.day ?? 15)
    }

    var date: Date {
        Calendar.current.date(from: DateComponents(year: year, month: month, day: day, hour: 12)) ?? .now
    }
}

enum SunMode: String, CaseIterable, Hashable {
    case daily = "Daily total"
    case atTime = "At a time"
}

/// Live sun for the Sun map, computed off the main actor from the ShadowModel and cached:
/// a day (heat field plus each bed's hours), a moment (sunlit field plus each bed's share
/// in sun), and each bed's "when the sun hits" window.
@MainActor @Observable
final class SunMapModel {
    struct Day: Sendable {
        let field: SunField
        let bedHours: [String: Double]
    }

    struct Moment: Sendable {
        let field: SunField
        let bedShare: [String: Double]
    }

    struct MomentKey: Hashable { let date: SunDate; let minutes: Int }

    /// The plan card's area in the bed frame: the beds plus the shed, greenhouse, back
    /// border and the tree beside the shed.
    static let planBounds = PlanBounds(minU: -21, maxU: 12, minV: -20, maxV: 2)
    static let fieldResolution = 0.5

    @ObservationIgnored private(set) var shadow: ShadowModel?
    @ObservationIgnored private var points: [String: [SIMD3<Double>]] = [:]
    @ObservationIgnored private var uBearing = 133.0
    private(set) var footprints: [HeightModel.Footprint] = []

    private(set) var days: [SunDate: Day] = [:]
    private(set) var moment: (key: MomentKey, value: Moment)?
    private(set) var windows: [String: SunWindow] = [:]

    @ObservationIgnored private var dayTasks: Set<SunDate> = []
    @ObservationIgnored private var momentTask: Task<Void, Never>?
    @ObservationIgnored private var pendingMoment: MomentKey?
    @ObservationIgnored private var windowTasks: Set<String> = []

    var isAvailable: Bool { shadow != nil }

    func load(store: GardenStore, garden: Garden) {
        guard let shadow = try? store.shadowModel() else { return }
        self.shadow = shadow
        uBearing = garden.site.bedFrame.uBearingDegrees
        for bed in garden.beds { points[bed.id] = ShadowModel.samplePoints(for: bed, uBearingDegrees: uBearing) }
        let b = Self.planBounds
        footprints = shadow.heights.footprints(uBearingDegrees: uBearing).filter {
            $0.maxU > b.minU - 4 && $0.minU < b.maxU + 4 && $0.maxV > b.minV - 4 && $0.minV < b.maxV + 4
        }
    }

    // MARK: Day

    func day(_ date: SunDate) -> Day? { days[date] }

    func requestDay(_ date: SunDate) {
        guard days[date] == nil, !dayTasks.contains(date), let shadow else { return }
        dayTasks.insert(date)
        let points = points, u = uBearing, b = Self.planBounds
        Task {
            let day = await Task.detached(priority: .userInitiated) {
                let field = shadow.field(minU: b.minU, maxU: b.maxU, minV: b.minV, maxV: b.maxV, res: 0.5,
                                         uBearingDegrees: u, year: date.year, month: date.month, day: date.day,
                                         stepMinutes: 15)
                var hours: [String: Double] = [:]
                for (id, p) in points {
                    let h = shadow.dailyHours(points: p, year: date.year, month: date.month, day: date.day).hours
                    hours[id] = h.reduce(0, +) / Double(max(h.count, 1))
                }
                return Day(field: field, bedHours: hours)
            }.value
            days[date] = day
            dayTasks.remove(date)
        }
    }

    // MARK: Moment (latest request wins)

    func moment(_ date: SunDate, clock: Double) -> Moment? {
        guard let moment else { return nil }
        // Keep showing the last moment of the same day while the next one computes.
        return moment.key.date == date ? moment.value : nil
    }

    func requestMoment(_ date: SunDate, clock: Double) {
        let key = MomentKey(date: date, minutes: Int((clock * 60).rounded()))
        guard moment?.key != key, shadow != nil else { return }
        pendingMoment = key
        guard momentTask == nil else { return }
        momentTask = Task { await runMoments() }
    }

    private func runMoments() async {
        while let key = pendingMoment, let shadow {
            pendingMoment = nil
            let points = points, u = uBearing, b = Self.planBounds
            let value = await Task.detached(priority: .userInitiated) {
                let t = Double(key.minutes) / 60, d = key.date
                let field = shadow.field(minU: b.minU, maxU: b.maxU, minV: b.minV, maxV: b.maxV, res: 0.5,
                                         uBearingDegrees: u, year: d.year, month: d.month, day: d.day, localHours: t)
                var share: [String: Double] = [:]
                for (id, p) in points { share[id] = shadow.share(points: p, year: d.year, month: d.month, day: d.day, localHours: t) }
                return Moment(field: field, bedShare: share)
            }.value
            moment = (key, value)
        }
        momentTask = nil
    }

    // MARK: When the sun hits

    private static func windowKey(_ bed: String, _ date: SunDate) -> String { "\(bed)|\(date.year)-\(date.month)-\(date.day)" }

    func window(_ bed: String, _ date: SunDate) -> SunWindow? { windows[Self.windowKey(bed, date)] }

    func requestWindow(_ bed: String, _ date: SunDate) {
        let key = Self.windowKey(bed, date)
        guard windows[key] == nil, !windowTasks.contains(key), let shadow, let p = points[bed] else { return }
        windowTasks.insert(key)
        Task {
            let w = await Task.detached(priority: .userInitiated) {
                shadow.sunWindow(points: p, year: date.year, month: date.month, day: date.day)
            }.value
            windows[key] = w
            windowTasks.remove(key)
        }
    }
}

extension GardenModel {
    /// Pick a day; the month follows it.
    func setDate(_ new: SunDate) {
        if let i = garden?.months.firstIndex(of: new.month) {
            date = new
            if monthIndex != i { monthIndex = i }
        }
    }

    /// Sun hours for a bed on `date`: stored for the 15th, live otherwise (stored until ready).
    func sunHours(_ bed: String) -> Double? {
        if !date.isStoredDay, let live = sunMap.day(date)?.bedHours[bed] { return live }
        return garden?.hours(bed, month: month)
    }

    /// Every bed's hours on `date`.
    var sunHoursByBed: [String: Double] {
        var out: [String: Double] = [:]
        for bed in beds { if let h = sunHours(bed.id) { out[bed.id] = h } }
        return out
    }

    var sunDay: SunEngine.Day? {
        guard let site else { return nil }
        return SunEngine.day(year: date.year, month: date.month, day: date.day, latitude: site.latitude, longitude: site.longitude)
    }
}
