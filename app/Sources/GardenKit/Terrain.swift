import Foundation

/// The 3D walkthrough's ground: a height grid in true east/north metres (same origin as the
/// bed frame), a surface class per cell, extra shadow casters, and each bed's ground height.
/// Decodes terrain.json (see schema/terrain.schema.json).
public struct Terrain: Decodable, Sendable {
    /// A bed as in beds.json plus the ground height under it.
    public struct BedBase: Decodable, Sendable, Equatable {
        public let id: String
        public let u: Double
        public let v: Double
        public let L: Double?
        public let W: Double?
        public let d: Double?
        /// Ground height, metres.
        public let g: Double
    }

    /// An extra shadow caster: one res × res column standing on the ground.
    public struct Caster: Sendable, Equatable {
        public let east: Double
        public let north: Double
        public let ground: Double
        public let height: Double
    }

    public let columns: Int
    public let rows: Int
    /// Cell size, metres.
    public let res: Double
    /// West edge of the first column.
    public let west: Double
    /// North edge of the first row.
    public let north: Double
    /// Height per cell in centimetres, row-major from the north edge.
    public let heightsCm: [Int16]
    /// Surface class per cell (0 lawn, 1 tree, 2 shrub, 3 tall tree, 4 low canopy, 5 building).
    public let classes: [UInt8]
    public let casters: [Caster]
    public let beds: [BedBase]
    /// Ground height under the tree beside the shed, metres.
    public let shedTreeGround: Double?

    enum CodingKeys: String, CodingKey { case W, H, res, E0, N1, y, c, casters, beds, t11g }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        columns = try c.decode(Int.self, forKey: .W)
        rows = try c.decode(Int.self, forKey: .H)
        res = try c.decode(Double.self, forKey: .res)
        west = try c.decode(Double.self, forKey: .E0)
        north = try c.decode(Double.self, forKey: .N1)
        let count = columns * rows
        guard let y = Data(base64Encoded: try c.decode(String.self, forKey: .y)), y.count == count * 2 else {
            throw DecodingError.dataCorruptedError(forKey: .y, in: c, debugDescription: "Expected \(count) int16 heights")
        }
        heightsCm = y.withUnsafeBytes { raw in
            (0..<count).map { Int16(littleEndian: raw.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self)) }
        }
        guard let cls = Data(base64Encoded: try c.decode(String.self, forKey: .c)), cls.count == count else {
            throw DecodingError.dataCorruptedError(forKey: .c, in: c, debugDescription: "Expected \(count) class codes")
        }
        classes = [UInt8](cls)
        casters = try c.decode([[Double]].self, forKey: .casters).compactMap { a in
            a.count == 4 ? Caster(east: a[0], north: a[1], ground: a[2], height: a[3]) : nil
        }
        beds = try c.decode([BedBase].self, forKey: .beds)
        shedTreeGround = try c.decodeIfPresent(Double.self, forKey: .t11g)
    }

    /// Height of cell (row, column) in metres.
    public func height(row: Int, column: Int) -> Double { Double(heightsCm[row * columns + column]) / 100 }
    public func surface(row: Int, column: Int) -> UInt8 { classes[row * columns + column] }
    /// East coordinate of a column's centre.
    public func east(column: Int) -> Double { west + (Double(column) + 0.5) * res }
    /// North coordinate of a row's centre.
    public func north(row: Int) -> Double { north - (Double(row) + 0.5) * res }

    /// Whether a point sees the sun past the height grid and the casters (the same blockers the
    /// 3D scene draws). Marches toward the sun in half-cell steps to the edge of the grid.
    public func isSunlit(east e: Double, north n: Double, height y: Double, altitude: Double, azimuth: Double) -> Bool {
        guard altitude > 0 else { return false }
        let az = azimuth * .pi / 180, rise = tan(altitude * .pi / 180)
        let de = sin(az), dn = cos(az), step = res / 2
        var tall: [Int: Double] = [:]
        for c in casters {
            if let cell = cell(east: c.east, north: c.north) {
                tall[cell.row * columns + cell.column] = max(tall[cell.row * columns + cell.column] ?? -.infinity, c.ground + c.height)
            }
        }
        var d = step
        while d < 200 {
            guard let cell = cell(east: e + de * d, north: n + dn * d) else { return true }
            let ray = y + d * rise
            let k = cell.row * columns + cell.column
            if height(row: cell.row, column: cell.column) > ray || (tall[k] ?? -.infinity) > ray { return false }
            d += step
        }
        return true
    }

    /// Nearest cell to a point, if it is on the grid.
    public func cell(east e: Double, north n: Double) -> (row: Int, column: Int)? {
        let col = Int(((e - west) / res).rounded(.down)), row = Int(((north - n) / res).rounded(.down))
        guard (0..<columns).contains(col), (0..<rows).contains(row) else { return nil }
        return (row, col)
    }
}

public extension GardenStore {
    func terrain() throws -> Terrain { try decode(Terrain.self, id: "terrain") }
}

// MARK: - Canopy

/// The trees as the 3D scene draws them: bare ground under the canopy plus rounded crowns on
/// trunks. Built once from the height grid, whose canopy cells (classes 1–4) hold the tree tops.
public struct Canopy: Sendable {
    /// One crown: an upright ellipsoid over a trunk (or a filler lobe with no trunk).
    public struct Crown: Sendable, Equatable {
        public let east: Double
        public let north: Double
        /// Ground under the trunk, metres.
        public let ground: Double
        /// Crown centre height, metres.
        public let center: Double
        /// Horizontal radius, metres.
        public let radius: Double
        /// Vertical radius, metres.
        public let halfHeight: Double
        /// Surface class: 1 tree, 2 shrub, 3 tall tree (pine), 4 low canopy (arborvitae).
        public let kind: UInt8
        /// Whether this crown is a placed tree with a trunk (false for filler lobes).
        public let trunk: Bool

        public var top: Double { center + halfHeight }

        /// Whether a point lies inside the crown.
        public func contains(east e: Double, north n: Double, height y: Double) -> Bool {
            let de = (e - east) / radius, dn = (n - north) / radius, dy = (y - center) / halfHeight
            return de * de + dn * dn + dy * dy < 1
        }
    }

    /// Bare-ground height per cell (canopy cells filled in from open ground; buildings kept).
    public let ground: [Double]
    public let crowns: [Crown]
    let columns: Int, rows: Int
    /// Crown indices per 4 m bucket, for point queries.
    private let buckets: [Int: [Int]]
    static let bucketSize = 4.0

    static func isCanopy(_ c: UInt8) -> Bool { (1...4).contains(c) }

    public init(_ t: Terrain) {
        columns = t.columns; rows = t.rows
        let W = t.columns, H = t.rows, count = W * H
        // 1. Bare ground: grow open-ground heights into the canopy, one ring per pass.
        var g = (0..<count).map { t.height(row: $0 / W, column: $0 % W) }
        var known = t.classes.map { $0 == 0 || $0 == 5 }
        var source = t.classes.map { $0 == 0 }
        var pending = (0..<count).filter { !known[$0] }
        while !pending.isEmpty {
            var next: [Int] = [], fills: [(Int, Double)] = []
            for k in pending {
                let i = k / W, j = k % W
                var sum = 0.0, n = 0
                for di in -1...1 { for dj in -1...1 where di != 0 || dj != 0 {
                    let a = i + di, b = j + dj
                    guard a >= 0, a < H, b >= 0, b < W, source[a * W + b] else { continue }
                    sum += g[a * W + b]; n += 1
                } }
                if n > 0 { fills.append((k, sum / Double(n))) } else { next.append(k) }
            }
            if fills.isEmpty { // no open ground anywhere near: keep the lowest height seen
                let low = g.min() ?? 0
                for k in next { g[k] = low; known[k] = true }
                break
            }
            for (k, v) in fills { g[k] = min(v, g[k]); known[k] = true; source[k] = true }
            pending = next
        }
        ground = g

        // 2. Trees: tallest first, spaced by kind (as GardenStyle.BuildTrees does), then filler
        //    lobes wherever a canopy cell is still uncovered, so the crowns cast the grid's shade.
        let spacing: [Double] = [0, 5.0, 3.5, 4.5, 2.5]
        struct Cand { let k: Int; let h: Double; let cls: UInt8 }
        var cands: [Cand] = []
        for k in 0..<count where Self.isCanopy(t.classes[k]) {
            let h = t.height(row: k / W, column: k % W) - g[k]
            if h >= 1.0 { cands.append(Cand(k: k, h: h, cls: t.classes[k])) }
        }
        cands.sort { $0.h > $1.h || ($0.h == $1.h && $0.k < $1.k) }
        // Distance from each canopy cell to the canopy's edge (two-pass chamfer), so a crown
        // never hangs far past the scanned tree tops and its shadow starts where theirs does.
        var edge = [Double](repeating: 0, count: count)
        for c in cands { edge[c.k] = .infinity }
        let diag = t.res * 2.squareRoot()
        for i in 0..<H { for j in 0..<W where edge[i * W + j] > 0 {
            var v = edge[i * W + j]
            if j > 0 { v = min(v, edge[i * W + j - 1] + t.res) } else { v = min(v, t.res) }
            if i > 0 { v = min(v, edge[(i - 1) * W + j] + t.res) } else { v = min(v, t.res) }
            if i > 0, j > 0 { v = min(v, edge[(i - 1) * W + j - 1] + diag) }
            if i > 0, j < W - 1 { v = min(v, edge[(i - 1) * W + j + 1] + diag) }
            edge[i * W + j] = v
        } }
        for i in stride(from: H - 1, through: 0, by: -1) { for j in stride(from: W - 1, through: 0, by: -1) where edge[i * W + j] > 0 {
            var v = edge[i * W + j]
            if j < W - 1 { v = min(v, edge[i * W + j + 1] + t.res) }
            if i < H - 1 { v = min(v, edge[(i + 1) * W + j] + t.res) }
            if i < H - 1, j < W - 1 { v = min(v, edge[(i + 1) * W + j + 1] + diag) }
            if i < H - 1, j > 0 { v = min(v, edge[(i + 1) * W + j - 1] + diag) }
            edge[i * W + j] = v
        } }
        var crowns: [Crown] = []
        var buckets: [Int: [Int]] = [:]
        func key(_ e: Double, _ n: Double) -> (Int, Int) {
            (Int((e / Self.bucketSize).rounded(.down)), Int((n / Self.bucketSize).rounded(.down)))
        }
        func add(_ c: Crown) {
            let (a, b) = key(c.east, c.north)
            buckets[a &* 4096 &+ b, default: []].append(crowns.count)
            crowns.append(c)
        }
        func near(_ e: Double, _ n: Double, reach: Int) -> [Int] {
            let (a, b) = key(e, n)
            var out: [Int] = []
            for x in (a - reach)...(a + reach) { for y in (b - reach)...(b + reach) {
                if let list = buckets[x &* 4096 &+ y] { out += list }
            } }
            return out
        }
        for c in cands {
            let e = t.east(column: c.k % W), n = t.north(row: c.k / W)
            let s = spacing[Int(c.cls)]
            let crowded = near(e, n, reach: 2).contains { q in
                let o = crowns[q], m = (s + spacing[Int(o.kind)]) / 2
                let de = o.east - e, dn = o.north - n
                return de * de + dn * dn < m * m
            }
            if crowded || c.h < 2 { continue }
            var r: Double, base: Double
            switch c.cls {
            case 3: r = min(max(0.24 * c.h, 1.2), 3.6); base = 0.22 * c.h
            case 4: r = min(max(0.22 * c.h, 0.9), 2.0); base = 0.08 * c.h
            case 2: r = min(max(0.42 * c.h, 1.0), 2.4); base = 0.12 * c.h
            default: r = min(max(0.3 * c.h, 1.4), 4.6); base = 0.3 * c.h
            }
            r = min(r, edge[c.k] + 0.25)
            if r < 0.7 { continue }
            let top = g[c.k] + c.h, bottom = g[c.k] + base
            add(Crown(east: e, north: n, ground: g[c.k], center: (top + bottom) / 2, radius: r,
                      halfHeight: (top - bottom) / 2, kind: c.cls, trunk: true))
        }
        // Filler lobes: a canopy cell whose top is not inside any crown gets a small one.
        for c in cands.reversed() {
            let e = t.east(column: c.k % W), n = t.north(row: c.k / W), top = g[c.k] + c.h
            let covered = near(e, n, reach: 2).contains { crowns[$0].contains(east: e, north: n, height: top - 0.6) }
            if covered { continue }
            let r = min(min(max(0.28 * c.h, 0.8), 1.8), edge[c.k] + 0.25), bottom = g[c.k] + (c.h < 3 ? 0.1 * c.h : 0.35 * c.h)
            add(Crown(east: e, north: n, ground: g[c.k], center: (top + bottom) / 2, radius: r,
                      halfHeight: max((top - bottom) / 2, 0.4), kind: c.cls, trunk: false))
        }
        self.crowns = crowns
        self.buckets = buckets
    }

    /// Bare-ground height of cell (row, column), metres.
    public func ground(row: Int, column: Int) -> Double { ground[row * columns + column] }

    /// Whether a point is inside any crown.
    public func inCrown(east e: Double, north n: Double, height y: Double) -> Bool {
        let a = Int((e / Self.bucketSize).rounded(.down)), b = Int((n / Self.bucketSize).rounded(.down))
        for x in (a - 2)...(a + 2) { for z in (b - 2)...(b + 2) {
            if let list = buckets[x &* 4096 &+ z], list.contains(where: { crowns[$0].contains(east: e, north: n, height: y) }) {
                return true
            }
        } }
        return false
    }
}

public extension Terrain {
    /// The same sun test as `isSunlit`, but against what the 3D scene draws: bare ground,
    /// buildings, the casters and the canopy's crowns instead of the canopy columns.
    func isSunlit(east e: Double, north n: Double, height y: Double, altitude: Double, azimuth: Double,
                  canopy: Canopy) -> Bool {
        guard altitude > 0 else { return false }
        let az = azimuth * .pi / 180, rise = tan(altitude * .pi / 180)
        let de = sin(az), dn = cos(az), step = res / 4
        var tall: [Int: Double] = [:]
        for c in casters {
            if let cell = cell(east: c.east, north: c.north) {
                tall[cell.row * columns + cell.column] = max(tall[cell.row * columns + cell.column] ?? -.infinity, c.ground + c.height)
            }
        }
        var d = step
        while d < 200 {
            let pe = e + de * d, pn = n + dn * d
            guard let cell = cell(east: pe, north: pn) else { return true }
            let ray = y + d * rise
            let k = cell.row * columns + cell.column
            if canopy.ground[k] > ray || (tall[k] ?? -.infinity) > ray { return false }
            if canopy.inCrown(east: pe, north: pn, height: ray) { return false }
            d += step
        }
        return true
    }
}
