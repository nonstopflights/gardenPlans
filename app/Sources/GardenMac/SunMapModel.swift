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

/// A sun grid over the plan as drawn: GardenKit's `SunField`, or one stitched from strips.
struct HeatField: Sendable, Equatable {
    let minU: Double, maxV: Double, res: Double
    let cols: Int, rows: Int
    let values: [Double]

    init(minU: Double, maxV: Double, res: Double, cols: Int, rows: Int, values: [Double]) {
        self.minU = minU; self.maxV = maxV; self.res = res; self.cols = cols; self.rows = rows; self.values = values
    }

    init(_ f: SunField) { self.init(minU: f.minU, maxV: f.maxV, res: f.res, cols: f.cols, rows: f.rows, values: f.values) }

    func value(col: Int, row: Int) -> Double { values[row * cols + col] }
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
    struct Moment: Sendable {
        let field: SunField
        let bedShare: [String: Double]
    }

    struct MomentKey: Hashable { let date: SunDate; let minutes: Int }

    /// The plan card's area in the bed frame: the beds plus the shed, greenhouse, back
    /// border and the tree beside the shed.
    nonisolated static let planBounds = PlanBounds(minU: -21, maxU: 12, minV: -20, maxV: 2)
    nonisolated static let fieldResolution = 0.5

    @ObservationIgnored private(set) var shadow: ShadowModel?
    @ObservationIgnored private var points: [String: [SIMD3<Double>]] = [:]
    @ObservationIgnored private var uBearing = 133.0
    private(set) var footprints: [HeightModel.Footprint] = []

    /// Daily heat fields by day: a coarse one first (1 m cells, 30-minute steps), replaced
    /// by the full one (0.5 m, 15 minutes) for the day on screen.
    private(set) var fields: [SunDate: HeatField] = [:]
    /// Live hours per bed for days other than the stored 15ths (10-minute steps, as stored).
    private(set) var liveBedHours: [SunDate: [String: Double]] = [:]
    private(set) var moment: (key: MomentKey, value: Moment)?
    private(set) var windows: [String: SunWindow] = [:]

    @ObservationIgnored private var fine: Set<SunDate> = []
    /// Fine field rows done so far for `wanted`, built strip by strip.
    @ObservationIgnored private var partial: (date: SunDate, strips: [[Double]])?
    @ObservationIgnored private var wanted: SunDate?
    @ObservationIgnored private var storedDays: [SunDate] = []
    @ObservationIgnored private var worker: Task<Void, Never>?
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
        let year = garden.planting.year
        storedDays = garden.months.map { SunDate(year: year, month: $0, day: 15) }
    }

    // MARK: Day

    nonisolated static let coarseResolution = 1.0
    nonisolated static let coarseStep = 30.0
    nonisolated static let fineStep = 15.0
    /// The fine field is built in strips of rows so a newer request waits at most one strip.
    nonisolated static let stripHeight = 5.5

    func field(_ date: SunDate) -> HeatField? { fields[date] }
    func bedHours(_ date: SunDate) -> [String: Double]? { liveBedHours[date] }

    /// Show `date`: its coarse field first, then its live bed hours (other than the 15th),
    /// then the fine field; once idle, coarse fields for every stored month. A newer request
    /// takes over between steps, so stale work stops within one step.
    func requestDay(_ date: SunDate) {
        guard shadow != nil else { return }
        wanted = date
        if worker == nil { worker = Task { await runDays() } }
    }

    private enum Job { case coarse(SunDate), beds(SunDate), fineStrip(SunDate, Int), idle }

    private func nextJob() -> Job {
        if let d = wanted {
            if fields[d] == nil { return .coarse(d) }
            if !d.isStoredDay, liveBedHours[d] == nil { return .beds(d) }
            if !fine.contains(d) { return .fineStrip(d, partial?.date == d ? partial!.strips.count : 0) }
        }
        if let d = storedDays.first(where: { fields[$0] == nil }) { return .coarse(d) }
        return .idle
    }

    private func runDays() async {
        while let shadow {
            let job = nextJob()
            let points = points, u = uBearing, b = Self.planBounds
            let timing = ProcessInfo.processInfo.environment["GARDEN_TIMING"] != nil
            let start = ContinuousClock.now
            switch job {
            case .idle:
                worker = nil
                return
            case let .coarse(d):
                let priority: TaskPriority = d == wanted ? .userInitiated : .utility
                let f = await Task.detached(priority: priority) {
                    shadow.field(minU: b.minU, maxU: b.maxU, minV: b.minV, maxV: b.maxV, res: Self.coarseResolution,
                                 uBearingDegrees: u, year: d.year, month: d.month, day: d.day, stepMinutes: Self.coarseStep)
                }.value
                if fields[d] == nil { fields[d] = HeatField(f) }
                if timing { Self.log("coarse \(d) \(ContinuousClock.now - start)") }
            case let .beds(d):
                let ids = Array(points.keys)
                let hours = await Task.detached(priority: .userInitiated) {
                    let out = UnsafeMutableBufferPointer<Double>.allocate(capacity: ids.count)
                    out.initialize(repeating: 0)
                    defer { out.deallocate() }
                    nonisolated(unsafe) let o = out
                    DispatchQueue.concurrentPerform(iterations: ids.count) { i in
                        let h = shadow.dailyHours(points: points[ids[i]] ?? [], year: d.year, month: d.month, day: d.day).hours
                        o[i] = h.reduce(0, +) / Double(max(h.count, 1))
                    }
                    return Dictionary(uniqueKeysWithValues: zip(ids, out))
                }.value
                liveBedHours[d] = hours
                if timing { Self.log("beds \(d) \(ContinuousClock.now - start)") }
            case let .fineStrip(d, i):
                let res = SunMapModel.fieldResolution
                let top = b.maxV - Double(i) * Self.stripHeight
                let bottom = max(b.minV, top - Self.stripHeight)
                let strip = await Task.detached(priority: .utility) {
                    shadow.field(minU: b.minU, maxU: b.maxU, minV: bottom, maxV: top, res: res,
                                 uBearingDegrees: u, year: d.year, month: d.month, day: d.day, stepMinutes: Self.fineStep)
                }.value
                var strips = partial?.date == d ? partial!.strips : []
                strips.append(strip.values)
                if bottom <= b.minV + 1e-9 {
                    let cols = strip.cols, values = strips.flatMap { $0 }
                    fields[d] = HeatField(minU: b.minU, maxV: b.maxV, res: res, cols: cols, rows: values.count / cols, values: values)
                    fine.insert(d)
                    partial = nil
                    if timing { Self.log("fine \(d) done") }
                } else {
                    partial = (d, strips)
                }
            }
        }
        worker = nil
    }

    private static func log(_ text: String) {
        FileHandle.standardError.write(Data("[timing] \(text)\n".utf8))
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
        if !date.isStoredDay, let live = sunMap.bedHours(date)?[bed] { return live }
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
