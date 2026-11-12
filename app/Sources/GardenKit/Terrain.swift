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
