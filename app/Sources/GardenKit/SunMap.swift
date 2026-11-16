import Foundation

// The Sun map's numbers, kept UI-free so every client (and the tests) agree on them.

// MARK: - Sun needs (sun_needs.json, contract 1.3.0)

/// Hours of direct sun a day a crop family needs. `max` is nil when more sun never hurts.
public struct SunNeed: Codable, Sendable, Equatable {
    public let min: Double
    public let max: Double?

    public init(min: Double, max: Double? = nil) {
        self.min = min
        self.max = max
    }

    public func contains(_ hours: Double) -> Bool { hours >= min && (max.map { hours <= $0 } ?? true) }

    /// "8+" or "4–8.5".
    public var rangeText: String {
        func f(_ x: Double) -> String { x == x.rounded() ? String(Int(x)) : String(format: "%g", x) }
        return max.map { "\(f(min))–\(f($0))" } ?? "\(f(min))+"
    }
}

extension GardenStore {
    /// sun_needs.json, or no needs when this manifest predates the file (contract 1.2.x).
    public func sunNeeds() throws -> [String: SunNeed] {
        guard manifest.entry("sunNeeds") != nil else { return [:] }
        return try decode([String: SunNeed].self, id: "sunNeeds")
    }
}

// MARK: - Sun scale

/// The one sun scale used everywhere in the app: six steps of daily direct-sun hours.
public enum SunScale {
    public struct Step: Sendable, Equatable {
        /// Lowest hours in this step (inclusive).
        public let lower: Double
        /// Fill colour as 0xRRGGBB, and a darker fill for Increase Contrast when the
        /// standard fill is too light for its text.
        public let fill: UInt32
        public let highContrastFill: UInt32
        /// White text on the fill; otherwise ink.
        public let lightText: Bool
        public let name: String
        /// Legend label, "0–2" … "10+ h".
        public let label: String
    }

    /// Six or more hours is "full sun" everywhere in the app.
    public static let fullSunHours = 6.0

    public static let steps: [Step] = [
        Step(lower: 0, fill: 0x312E81, highContrastFill: 0x312E81, lightText: true, name: "Shade", label: "0–2"),
        Step(lower: 2, fill: 0x7C83F0, highContrastFill: 0x5158D0, lightText: true, name: "Part shade", label: "2–4"),
        Step(lower: 4, fill: 0xFDE68A, highContrastFill: 0xFDE68A, lightText: false, name: "Part sun", label: "4–6"),
        Step(lower: 6, fill: 0xFBBF24, highContrastFill: 0xFBBF24, lightText: false, name: "Full sun", label: "6–8"),
        Step(lower: 8, fill: 0xF97316, highContrastFill: 0xF97316, lightText: false, name: "Full sun", label: "8–10"),
        Step(lower: 10, fill: 0xE11D48, highContrastFill: 0xC8102E, lightText: true, name: "Full sun", label: "10+ h"),
    ]

    public static func index(_ hours: Double) -> Int { steps.lastIndex { hours >= $0.lower } ?? 0 }
    public static func step(_ hours: Double) -> Step { steps[index(hours)] }
    /// Raw RGB for RealityKit materials and other non-SwiftUI uses.
    public static func hex(_ hours: Double) -> UInt32 { step(hours).fill }

    /// "Shade <2 · part shade 2–4 · part sun 4–6 · full sun 6+"
    public static let caption = "Shade <2 · part shade 2–4 · part sun 4–6 · full sun 6+"
}

// MARK: - Ranking and tiles

public enum SunRanking {
    public struct Pick: Sendable, Equatable {
        /// Bed ids, more than one only when they tie at two decimals.
        public let ids: [String]
        public let hours: Double
    }

    public static func fullSunCount(_ hours: [String: Double]) -> Int {
        hours.values.filter { $0 >= SunScale.fullSunHours }.count
    }

    public static func sunniest(_ hours: [String: Double]) -> Pick? { pick(hours, highest: true) }
    public static func shadiest(_ hours: [String: Double]) -> Pick? { pick(hours, highest: false) }

    private static func pick(_ hours: [String: Double], highest: Bool) -> Pick? {
        func r(_ x: Double) -> Int { Int((x * 100).rounded()) }
        let values = hours.values.map(r)
        guard let best = highest ? values.max() : values.min() else { return nil }
        let ids = hours.filter { r($0.value) == best }.keys
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        return Pick(ids: ids, hours: hours[ids[0]]!)
    }
}

extension Garden {
    /// Stored hours (15th of the month) for every bed.
    public func hours(month: Int) -> [String: Double] {
        var out: [String: Double] = [:]
        for bed in beds { if let h = hours(bed.id, month: month) { out[bed.id] = h } }
        return out
    }

    /// Beds in plan order: rows by `v` (north-east row first), each row by `u` (west to east
    /// on screen). A1, R, A2 … A6, B1 … B6 for this garden.
    public static func planOrder(_ beds: [Bed], rowGap: Double = 1) -> [Bed] {
        var rows: [[Bed]] = []
        for bed in beds.sorted(by: { $0.v > $1.v }) {
            if let last = rows.last?.last, last.v - bed.v <= rowGap { rows[rows.count - 1].append(bed) } else { rows.append([bed]) }
        }
        return rows.flatMap { $0.sorted { $0.u < $1.u } }
    }

    public var bedsInPlanOrder: [Bed] { Self.planOrder(beds) }

    /// One row per bed in plan order, `bed,Mar,…,Oct`, stored two-decimal values.
    public func sunHoursCSV() -> String {
        let names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        var lines = [(["bed"] + months.map { names[($0 - 1 + 12) % 12] }).joined(separator: ",")]
        for bed in bedsInPlanOrder {
            let cells = months.map { m in hours(bed.id, month: m).map { String(format: "%.2f", $0) } ?? "" }
            lines.append(([bed.id] + cells).joined(separator: ","))
        }
        return lines.joined(separator: "\n") + "\n"
    }
}

// MARK: - Light note

extension SunByTimeOfDay {
    /// "morning", "midday" or "afternoon": morning when the two earliest windows hold the most
    /// hours, afternoon when the two latest do.
    public var partOfDay: String {
        guard bins.count == 5 else { return "midday" }
        let morning = bins[0] + bins[1], midday = bins[2], afternoon = bins[3] + bins[4]
        if morning >= afternoon && morning >= midday { return "morning" }
        if afternoon > morning && afternoon >= midday { return "afternoon" }
        return "midday"
    }

    /// Index of the window with the most sun.
    public var brightestWindow: Int { bins.indices.max { bins[$0] < bins[$1] } ?? 0 }

    /// "Light is mostly morning sun from the south-east."
    public var lightNote: String { "Light is mostly \(partOfDay) sun from the \(Self.compassPoint(azimuth))." }

    /// Eight-point compass name for an azimuth in degrees from north.
    public static func compassPoint(_ azimuth: Double) -> String {
        let names = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]
        let i = Int(((azimuth.truncatingRemainder(dividingBy: 360) + 360) / 45).rounded()) % 8
        return names[i]
    }
}

// MARK: - When the sun hits

/// When a bed is in sun over a day: a bed is in sun when at least half of its sample
/// points are sunlit.
public struct SunWindow: Sendable, Equatable {
    /// Half-hour cells from 5:00 to 21:00; true when the bed is in sun at the cell's midpoint.
    public let cells: [Bool]
    /// First and last minute in sun, local clock hours; nil when the bed never gets sun.
    public let first: Double?
    public let last: Double?

    public static let start = 5.0, end = 21.0
    public static let cellCount = 32
}

extension ShadowModel {
    /// Mean sunlit fraction of `points` at a local clock time.
    public func share(points: [SIMD3<Double>], year: Int, month: Int, day: Int, localHours: Double) -> Double {
        guard !points.isEmpty else { return 0 }
        let sun = SunEngine.position(utcMilliseconds: SunEngine.utcMilliseconds(year: year, month: month, day: day, localHours: localHours),
                                     latitude: latitude, longitude: longitude)
        if sun.altitude <= 1 { return 0 }
        let doy = SunEngine.dayOfYear(year: year, month: month, day: day)
        return points.reduce(0) { $0 + sunlit(east: $1.x, north: $1.y, z: $1.z, sun: sun, dayOfYear: doy) } / Double(points.count)
    }

    /// Scan a day at one-minute steps from 5:00 to 21:00.
    public func sunWindow(points: [SIMD3<Double>], year: Int, month: Int, day: Int) -> SunWindow {
        let minutes = Int((SunWindow.end - SunWindow.start) * 60)
        var lit = [Bool](repeating: false, count: minutes + 1)
        for m in 0...minutes {
            lit[m] = share(points: points, year: year, month: month, day: day,
                           localHours: SunWindow.start + Double(m) / 60) >= 0.5
        }
        let cells = (0..<SunWindow.cellCount).map { lit[15 + 30 * $0] }
        let first = lit.firstIndex(of: true).map { SunWindow.start + Double($0) / 60 }
        let last = lit.lastIndex(of: true).map { SunWindow.start + Double($0) / 60 }
        return SunWindow(cells: cells, first: first, last: last)
    }
}

// MARK: - What fits where

public struct CropFit: Sendable, Equatable {
    public let family: String
    public let need: SunNeed
    /// The tallest height any plant of the family grows to (short when unknown).
    public let height: HeightClass
    /// Varieties of this family in the library, in library order.
    public let varieties: [String]
    /// Beds that fit, best first: hours inside the need and a height class that allows the crop.
    public let beds: [(id: String, hours: Double)]

    public static func == (a: CropFit, b: CropFit) -> Bool {
        a.family == b.family && a.need == b.need && a.height == b.height && a.varieties == b.varieties
            && a.beds.map(\.id) == b.beds.map(\.id) && a.beds.map(\.hours) == b.beds.map(\.hours)
    }
}

extension Garden {
    /// Crop families from the plant library that have a sun need, with the beds that suit
    /// them for the given hours. A tall crop only fits beds planned as tall (a bed's height
    /// class must be at least the crop's).
    public func cropFits(hours: [String: Double], needs: [String: SunNeed]) -> [CropFit] {
        var families: [String] = []
        for plant in plants where !plant.family.isEmpty && !families.contains(plant.family) { families.append(plant.family) }
        let fits: [CropFit] = families.compactMap { family in
            guard let need = needs[family] else { return nil }
            let members = plants.filter { $0.family == family }
            let height = members.compactMap(\.height).max() ?? .short
            var varieties: [String] = []
            for p in members where !p.variety.isEmpty && !varieties.contains(p.variety) { varieties.append(p.variety) }
            let beds = hours.compactMap { id, h -> (id: String, hours: Double)? in
                guard need.contains(h), let bedHeight = planting.bed(id)?.height, bedHeight >= height else { return nil }
                return (id, h)
            }
            .sorted { $0.hours != $1.hours ? $0.hours > $1.hours : $0.id.localizedStandardCompare($1.id) == .orderedAscending }
            return CropFit(family: family, need: need, height: height, varieties: varieties, beds: beds)
        }
        return fits.sorted {
            if $0.need.min != $1.need.min { return $0.need.min > $1.need.min }
            return $0.family < $1.family
        }
    }
}

// MARK: - The plan's surroundings and heat field

extension HeightModel {
    /// One obstacle group (a tree line, the house, the shed) laid out in the bed frame.
    public struct Footprint: Sendable, Identifiable {
        public let id: Int
        public let group: Group
        /// Cell centres in the bed frame (u, v), metres.
        public let cells: [SIMD2<Double>]
        public let minU: Double, maxU: Double, minV: Double, maxV: Double
    }

    /// Every group's cells, converted from east/north into the bed frame (u at `uBearingDegrees`).
    public func footprints(uBearingDegrees: Double = 133) -> [Footprint] {
        guard let grid = Data(base64Encoded: grp), grid.count == W * H else { return [] }
        let th = uBearingDegrees * Double.pi / 180
        let ue = SIMD2(sin(th), cos(th)), ve = SIMD2(sin(th - Double.pi / 2), cos(th - Double.pi / 2))
        var cells: [Int: [SIMD2<Double>]] = [:]
        for (c, g) in grid.enumerated() where g != 0 {
            let i = c / W, j = c % W
            let en = SIMD2(E0 + (Double(j) + 0.5) * res, N1 - (Double(i) + 0.5) * res)
            cells[Int(g), default: []].append(SIMD2((en * ue).sum(), (en * ve).sum()))
        }
        return cells.keys.sorted().compactMap { id in
            guard let group = groups[String(id)], let pts = cells[id] else { return nil }
            let us = pts.map(\.x), vs = pts.map(\.y)
            return Footprint(id: id, group: group, cells: pts, minU: us.min()!, maxU: us.max()!, minV: vs.min()!, maxV: vs.max()!)
        }
    }
}

/// Sun on a regular grid over the plan, in the bed frame: daily hours, or the sunlit share
/// at one moment.
public struct SunField: Sendable, Equatable {
    public let minU: Double, maxV: Double, res: Double
    public let cols: Int, rows: Int
    /// Row-major from the top (largest v) row, west (smallest u) first.
    public let values: [Double]

    public func value(col: Int, row: Int) -> Double { values[row * cols + col] }
}

extension ShadowModel {
    /// Sun over the rectangle u ∈ [minU, maxU], v ∈ [minV, maxV] on a `res` grid at height `z`.
    /// With `localHours` nil each cell holds daily direct-sun hours (`dailyHours`, every
    /// `stepMinutes`); otherwise its sunlit fraction at that clock time. Rows run in parallel.
    public func field(minU: Double, maxU: Double, minV: Double, maxV: Double, res: Double = 0.5,
                      uBearingDegrees: Double = 133, z: Double = 0.5,
                      year: Int, month: Int, day: Int, localHours: Double? = nil,
                      stepMinutes: Double = 10) -> SunField {
        let cols = max(1, Int(((maxU - minU) / res).rounded(.up))), rows = max(1, Int(((maxV - minV) / res).rounded(.up)))
        let th = uBearingDegrees * Double.pi / 180
        let ue = (sin(th), cos(th)), ve = (sin(th - Double.pi / 2), cos(th - Double.pi / 2))
        let rowsOut = UnsafeMutableBufferPointer<[Double]>.allocate(capacity: rows)
        rowsOut.initialize(repeating: [])
        defer { rowsOut.deallocate() }
        DispatchQueue.concurrentPerform(iterations: rows) { r in
            let v = maxV - (Double(r) + 0.5) * res
            let points = (0..<cols).map { c -> SIMD3<Double> in
                let u = minU + (Double(c) + 0.5) * res
                return SIMD3(u * ue.0 + v * ve.0, u * ue.1 + v * ve.1, z)
            }
            if let t = localHours {
                let sun = SunEngine.position(utcMilliseconds: SunEngine.utcMilliseconds(year: year, month: month, day: day, localHours: t),
                                             latitude: latitude, longitude: longitude)
                let doy = SunEngine.dayOfYear(year: year, month: month, day: day)
                rowsOut[r] = points.map { sunlit(east: $0.x, north: $0.y, z: $0.z, sun: sun, dayOfYear: doy) }
            } else {
                rowsOut[r] = dailyHours(points: points, year: year, month: month, day: day, stepMinutes: stepMinutes).hours
            }
        }
        return SunField(minU: minU, maxV: maxV, res: res, cols: cols, rows: rows, values: rowsOut.flatMap { $0 })
    }
}
