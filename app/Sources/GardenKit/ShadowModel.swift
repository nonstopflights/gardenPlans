import Foundation

/// dsm.json: a 0.5 m grid of obstacle heights (trees, house, shed) in true east/north metres,
/// with the same origin as the bed frame.
public struct HeightModel: Codable, Sendable {
    public struct Group: Codable, Sendable, Equatable {
        public enum Kind: String, Codable, Sendable { case deciduous, evergreen, solid, glass }
        public let name: String
        public let kind: Kind
        /// Top and bottom of the canopy or roof, metres above the bed reference.
        public let top: Double
        public let base: Double
    }

    public let E0: Double
    public let N1: Double
    public let res: Double
    public let W: Int
    public let H: Int
    public let groups: [String: Group]
    /// Base64: per cell, height as a fraction (0-255) of its group's top.
    public let norm: String
    /// Base64: per cell, group id (0 = open).
    public let grp: String
    public let lat: Double
    public let lon: Double
}

/// Ray-marched direct sun through the height model, ported from site/sun.js.
public struct ShadowModel: Sendable {
    public let heights: HeightModel
    private let norm: [UInt8]
    private let grp: [UInt8]
    /// Groups by id; index 0 unused.
    private let groups: [HeightModel.Group?]
    /// Groups switched off (for what-ifs such as "take the oaks away").
    public var disabled: Set<String> = [] {
        didSet { (active, activeMaxTop) = Self.enabled(groups, heights.groups, disabled: disabled) }
    }
    /// `groups` with the disabled ones removed, and the tallest top left; rebuilt when
    /// `disabled` changes so `sunlit` does no string work per ray step.
    private var active: [HeightModel.Group?]
    private var activeMaxTop: Double

    public init(_ heights: HeightModel) throws {
        guard let norm = Data(base64Encoded: heights.norm), let grp = Data(base64Encoded: heights.grp),
              norm.count == heights.W * heights.H, grp.count == norm.count else {
            throw GardenDataError.missing("dsm.json grid")
        }
        self.heights = heights
        self.norm = [UInt8](norm)
        self.grp = [UInt8](grp)
        var table = [HeightModel.Group?](repeating: nil, count: 256)
        for (key, group) in heights.groups { if let i = Int(key), i < 256 { table[i] = group } }
        groups = table
        (active, activeMaxTop) = Self.enabled(table, heights.groups, disabled: [])
    }

    private static func enabled(_ table: [HeightModel.Group?], _ byKey: [String: HeightModel.Group],
                                disabled: Set<String>) -> ([HeightModel.Group?], Double) {
        var active = table
        for key in disabled { if let i = Int(key), i > 0, i < 256 { active[i] = nil } }
        // Same keys as before: any group in the file that is not disabled counts toward the top.
        var maxTop = 0.0
        for (key, group) in byKey where !disabled.contains(key) { maxTop = max(maxTop, group.top) }
        return (active, maxTop)
    }

    public var latitude: Double { heights.lat }
    public var longitude: Double { heights.lon }

    /// Share of light deciduous canopy lets through on a day of the year
    /// (oaks leaf out about early May and drop by late November in Lancaster County).
    public static func leafTransmittance(dayOfYear doy: Int) -> Double {
        let off = 0.55, on = 0.08
        if doy < 105 || doy >= 335 { return off }
        if doy < 135 { return off + (on - off) * Double(doy - 105) / 30 }
        if doy < 288 { return on }
        return on + (off - on) * Double(doy - 288) / 47
    }

    private static func transmittance(_ kind: HeightModel.Group.Kind, leaf: Double) -> Double {
        switch kind {
        case .deciduous: leaf
        case .solid, .evergreen: 0
        case .glass: 0.6
        }
    }

    /// Fraction (0-1) of direct sun reaching a point (east, north, height in metres).
    public func sunlit(east E: Double, north N: Double, z: Double, sun: SunEngine.Position, dayOfYear doy: Int) -> Double {
        if sun.altitude <= 1 { return 0 }
        let rad = Double.pi / 180
        let ta = tan(sun.altitude * rad), sx = sin(sun.azimuth * rad), sy = cos(sun.azimuth * rad)
        let h = heights, step = 0.35
        var T = 1.0
        let leaf = Self.leafTransmittance(dayOfYear: doy)
        let dmax = min(160, (activeMaxTop - z) / ta)
        var d = step
        while d <= dmax {
            let x = E + sx * d, y = N + sy * d
            let i = Int(((h.N1 - y) / h.res).rounded(.down)), j = Int(((x - h.E0) / h.res).rounded(.down))
            if i < 0 || j < 0 || i >= h.H || j >= h.W { break }
            let c = i * h.W + j, g = Int(grp[c])
            if g != 0, let G = active[g] {
                let rz = z + d * ta, top = Double(norm[c]) / 255 * G.top
                if rz < top && rz >= G.base {
                    let t = Self.transmittance(G.kind, leaf: leaf)
                    if t == 0 { return 0 }
                    if t < T { T = t }
                }
            }
            d += step
        }
        return T
    }

    /// Direct-sun hours for each point on a local date, sampling every `stepMinutes`
    /// from 4:00 to 21:00 local time (same sampling as sun.js dailyHours).
    public func dailyHours(points: [SIMD3<Double>], year y: Int, month m: Int, day d: Int,
                           stepMinutes: Double = 10) -> (hours: [Double], daylight: Double) {
        let doy = SunEngine.dayOfYear(year: y, month: m, day: d)
        // Float accumulators mirror the JS Float32Array so results round the same way.
        var acc = [Float](repeating: 0, count: points.count)
        var daylight = 0.0
        let dt = stepMinutes / 60
        var t = 4.0
        while t < 21 {
            let sun = SunEngine.position(
                utcMilliseconds: SunEngine.utcMilliseconds(year: y, month: m, day: d, localHours: t + stepMinutes / 120),
                latitude: latitude, longitude: longitude)
            if sun.altitude > 1 {
                daylight += dt
                for (p, point) in points.enumerated() {
                    acc[p] += Float(sunlit(east: point.x, north: point.y, z: point.z, sun: sun, dayOfYear: doy) * dt)
                }
            }
            t += dt
        }
        return (acc.map(Double.init), daylight)
    }

    /// Sample points used for a bed's sun hours (as in scripts/sun/compute.js): a 3 × 5
    /// grid on a rectangular bed, a cross of five on the round bed, 0.5 m up.
    public static func samplePoints(for bed: Bed, uBearingDegrees: Double = 133, z: Double = 0.5) -> [SIMD3<Double>] {
        let th = uBearingDegrees * Double.pi / 180
        let ue = (sin(th), cos(th)), ve = (sin(th - Double.pi / 2), cos(th - Double.pi / 2))
        func point(_ u: Double, _ v: Double) -> SIMD3<Double> {
            SIMD3(u * ue.0 + v * ve.0, u * ue.1 + v * ve.1, z)
        }
        switch bed.shape {
        case .circle:
            return [(0, 0), (0.3, 0), (-0.3, 0), (0, 0.3), (0, -0.3)].map { point(bed.u + $0.0, bed.v + $0.1) }
        case let .rectangle(length, width):
            var points: [SIMD3<Double>] = []
            for i in 0..<3 {
                for j in 0..<5 {
                    points.append(point(bed.u + Double(i - 1) * width * 0.32, bed.v + Double(j - 2) * length * 0.2))
                }
            }
            return points
        }
    }
}

extension GardenStore {
    public func heightModel() throws -> HeightModel { try decode(HeightModel.self, id: "heightModel") }
    public func shadowModel() throws -> ShadowModel { try ShadowModel(heightModel()) }
}
