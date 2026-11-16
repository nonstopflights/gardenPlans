import AppKit
import GardenKit
import RealityKit
import simd

/// Trees, hedges and the shed tree as rounded crowns on trunks, merged into a few meshes per
/// 20 m tile so thousands of lobes cost a handful of draw calls. Palette from GardenStyle.cs.
@MainActor
enum WalkTrees {
    /// Material slots: foliage dark, mid, light, pine, fir (conifers, hedges), bark.
    enum Slot: Int, CaseIterable { case dark, mid, light, pine, fir, bark }
    static let colours: [UInt32] = [0x396244, 0x628753, 0x7D9D5A, 0x3F5E4B, 0x3E6A4A, 0x583E2C]

    static func entity(canopy: Canopy, hedges: [Terrain.Caster], shedTree: (east: Double, north: Double, ground: Double)?,
                       near: SIMD2<Double>) -> Entity {
        let root = Entity()
        root.name = "trees"
        var tiles: [SIMD2<Int32>: Batch] = [:]
        func batch(_ e: Double, _ n: Double) -> Batch {
            let k = SIMD2<Int32>(Int32((e / 20).rounded(.down)), Int32((n / 20).rounded(.down)))
            if let b = tiles[k] { return b }
            let b = Batch(); tiles[k] = b; return b
        }
        let hi = Templates(sphere: sphere(rings: 9, segments: 14), cone: cone(segments: 14), cylinder: cylinder(segments: 8))
        let lo = Templates(sphere: sphere(rings: 6, segments: 9), cone: cone(segments: 8), cylinder: cylinder(segments: 6))

        for (i, c) in canopy.crowns.enumerated() {
            var rng = Hash(UInt64(i) &* 0x9E37_79B9 &+ 17)
            let b = batch(c.east, c.north)
            let close = simd_distance(SIMD2(c.east, c.north), near) < 45
            let t = close && c.trunk ? hi : lo
            let at = SIMD3<Float>(Float(c.east), Float(c.center), Float(-c.north))
            let r = Float(c.radius), hh = Float(c.halfHeight)
            switch c.kind {
            case 3: // pine: stacked cones from the crown base to the top
                let bottom = Float(c.center - c.halfHeight), height = 2 * hh
                for k in 0..<3 {
                    let fk = Float(k)
                    let y0 = bottom + fk * height * 0.26, h = height * (0.55 - 0.08 * fk), w = r * (1 - 0.24 * fk)
                    b.add(t.cone, slot: .pine, at: [at.x, y0, at.z], scale: [w, h, w], yaw: rng.float(0, 6.28))
                }
            case 4: // arborvitae: a tall rounded column with a pointed top
                b.add(t.sphere, slot: .fir, at: at + [0, -0.12 * hh, 0], scale: [r, hh * 0.88, r])
                b.add(t.cone, slot: .fir, at: at + [0, 0.1 * hh, 0], scale: [r * 0.7, hh * 0.9, r * 0.7], yaw: rng.float(0, 6.28))
            default: // deciduous: a main crown with lobes round it, three leaf tones
                let main: Slot = c.kind == 1 ? .mid : .light
                b.add(t.sphere, slot: main, at: at, scale: [r * 0.9, hh * 0.9, r * 0.9])
                let lobes = c.trunk ? (close ? 5 + Int(rng.next() % 2) : 3) : (close ? 2 : 0)
                for k in 0..<lobes {
                    let a = 2 * Float.pi * Float(k) / Float(lobes) + rng.float(-0.4, 0.4)
                    let rr = rng.float(0.5, 0.62)
                    let off = SIMD3<Float>(cos(a) * r * 0.5, rng.float(-0.15, 0.4) * hh, sin(a) * r * 0.5)
                    let slot: Slot = [.dark, .mid, .light][Int(rng.next() % 3)]
                    b.add(t.sphere, slot: slot, at: at + off, scale: [r * rr, hh * rr, r * rr])
                }
            }
            if c.trunk {
                let g = Float(c.ground), top = Float(c.center) - (c.kind == 3 ? 0 : hh * 0.4)
                let tr = min(max(Float(c.top - c.ground) * 0.024, 0.1), 0.42)
                b.add(t.cylinder, slot: .bark, at: [at.x, (g - 0.3 + top) / 2, at.z], scale: [tr, max(top - g + 0.3, 0.3), tr])
            }
        }

        // Hedges along the back border: one rounded lobe per caster column.
        for (i, h) in hedges.enumerated() {
            var rng = Hash(UInt64(i) &* 0x51_7CC1 &+ 3)
            let b = batch(h.east, h.north)
            let hh = Float(h.height) / 2
            b.add(hi.sphere, slot: i % 4 == 0 ? .dark : .fir,
                  at: [Float(h.east), Float(h.ground) + hh, Float(-h.north)],
                  scale: [0.46 * rng.float(0.92, 1.1), hh * rng.float(0.96, 1.06), 0.46 * rng.float(0.92, 1.1)])
        }

        // The tree beside the shed: a trunk, two limbs and a lobed crown (GardenStyle.BuildShedTree).
        if let s = shedTree {
            var rng = Hash(11)
            let b = batch(s.east, s.north)
            let c = SIMD3<Float>(Float(s.east), Float(s.ground) + 9.6, Float(-s.north))
            let rad = SIMD3<Float>(5, 5.6, 5)
            b.add(hi.cylinder, slot: .bark, at: [c.x, (Float(s.ground) - 0.3 + c.y) / 2, c.z], scale: [0.34, c.y - Float(s.ground) + 0.3, 0.34])
            b.add(hi.sphere, slot: .mid, at: c, scale: rad * 0.78)
            for i in 0..<9 {
                let a = 2 * Float.pi * Float(i) / 9 + rng.float(-0.3, 0.3), e = rng.float(-0.35, 0.55)
                let dir = SIMD3<Float>(cos(a) * cos(e), sin(e), sin(a) * cos(e))
                b.add(hi.sphere, slot: [.dark, .mid, .light][i % 3], at: c + dir * rad * 0.58, scale: rad * rng.float(0.38, 0.5))
            }
        }

        let materials: [RealityKit.Material] = colours.enumerated().map { i, hex in
            SimpleMaterial(color: NSColor(hex: hex), roughness: .float(i == Slot.bark.rawValue ? 0.95 : 0.85), isMetallic: false)
        }
        let verts = tiles.values.reduce(0) { $0 + $1.positions.reduce(0) { $0 + $1.count } }
        let tris = tiles.values.reduce(0) { $0 + $1.indices.reduce(0) { $0 + $1.count } } / 3
        if ProcessInfo.processInfo.environment["GARDEN_FPS"] != nil || CommandLine.arguments.contains("--walk-snapshots") {
            print("trees: \(canopy.crowns.count) crowns, \(verts) vertices, \(tris) triangles in \(tiles.count) tiles")
        }
        for (_, b) in tiles.sorted(by: { ($0.key.x, $0.key.y) < ($1.key.x, $1.key.y) }) {
            guard let mesh = b.mesh() else { continue }
            let e = ModelEntity(mesh: mesh, materials: materials)
            root.addChild(e)
        }
        return root
    }

    // MARK: Mesh building

    struct Template {
        var positions: [SIMD3<Float>]
        var normals: [SIMD3<Float>]
        var indices: [UInt32]
    }

    struct Templates { let sphere: Template, cone: Template, cylinder: Template }

    /// Vertices and indices per material slot for one tile.
    final class Batch {
        var positions = Array(repeating: [SIMD3<Float>](), count: Slot.allCases.count)
        var normals = Array(repeating: [SIMD3<Float>](), count: Slot.allCases.count)
        var indices = Array(repeating: [UInt32](), count: Slot.allCases.count)

        func add(_ t: Template, slot: Slot, at p: SIMD3<Float>, scale s: SIMD3<Float>, yaw: Float = 0) {
            let i = slot.rawValue
            let base = UInt32(positions[i].count)
            let cy = cos(yaw), sy = sin(yaw)
            for (v, n) in zip(t.positions, t.normals) {
                let q = v * s
                positions[i].append(p + [q.x * cy - q.z * sy, q.y, q.x * sy + q.z * cy])
                let m = simd_normalize(n / s)
                normals[i].append([m.x * cy - m.z * sy, m.y, m.x * sy + m.z * cy])
            }
            indices[i] += t.indices.map { $0 + base }
        }

        func mesh() -> MeshResource? {
            var parts: [MeshDescriptor] = []
            for i in 0..<Slot.allCases.count where !indices[i].isEmpty {
                var d = MeshDescriptor(name: "trees\(i)")
                d.positions = MeshBuffers.Positions(positions[i])
                d.normals = MeshBuffers.Normals(normals[i])
                d.primitives = .triangles(indices[i])
                d.materials = .allFaces(UInt32(i))
                parts.append(d)
            }
            return parts.isEmpty ? nil : try? MeshResource.generate(from: parts)
        }
    }

    /// A unit sphere (radius 1) as latitude rings.
    static func sphere(rings: Int, segments: Int) -> Template {
        var t = Template(positions: [], normals: [], indices: [])
        for r in 0...rings {
            let phi = Float.pi * Float(r) / Float(rings)
            for s in 0...segments {
                let th = 2 * Float.pi * Float(s) / Float(segments)
                let n = SIMD3<Float>(sin(phi) * cos(th), cos(phi), sin(phi) * sin(th))
                t.positions.append(n); t.normals.append(n)
            }
        }
        let w = UInt32(segments + 1)
        for r in 0..<UInt32(rings) {
            for s in 0..<UInt32(segments) {
                let a = r * w + s, b = a + w
                t.indices += [a, a + 1, b, b, a + 1, b + 1]
            }
        }
        return t
    }

    /// A cone of radius 1 and height 1 standing on y = 0.
    static func cone(segments: Int) -> Template {
        var t = Template(positions: [], normals: [], indices: [])
        let slope: Float = 1 / sqrt(2)
        for s in 0...segments {
            let th = 2 * Float.pi * Float(s) / Float(segments)
            let n = simd_normalize(SIMD3<Float>(cos(th) * slope, slope, sin(th) * slope))
            t.positions.append([cos(th), 0, sin(th)]); t.normals.append(n)
            t.positions.append([0, 1, 0]); t.normals.append(n)
        }
        for s in 0..<UInt32(segments) {
            let a = 2 * s
            t.indices += [a, a + 1, a + 2]
        }
        // Base disc.
        let c = UInt32(t.positions.count)
        t.positions.append([0, 0, 0]); t.normals.append([0, -1, 0])
        for s in 0...segments {
            let th = 2 * Float.pi * Float(s) / Float(segments)
            t.positions.append([cos(th), 0, sin(th)]); t.normals.append([0, -1, 0])
        }
        for s in 0..<UInt32(segments) { t.indices += [c, c + 1 + s, c + 2 + s] }
        return t
    }

    /// An open cylinder of radius 1 and height 1 centred on the origin.
    static func cylinder(segments: Int) -> Template {
        var t = Template(positions: [], normals: [], indices: [])
        for s in 0...segments {
            let th = 2 * Float.pi * Float(s) / Float(segments)
            let n = SIMD3<Float>(cos(th), 0, sin(th))
            t.positions.append([n.x, -0.5, n.z]); t.normals.append(n)
            t.positions.append([n.x, 0.5, n.z]); t.normals.append(n)
        }
        for s in 0..<UInt32(segments) {
            let a = 2 * s
            t.indices += [a, a + 1, a + 2, a + 2, a + 1, a + 3]
        }
        return t
    }

    /// A tiny deterministic generator so the trees look the same every launch.
    struct Hash {
        var state: UInt64
        init(_ seed: UInt64) { state = seed | 1 }
        mutating func next() -> UInt64 {
            state ^= state << 13; state ^= state >> 7; state ^= state << 17
            return state
        }
        mutating func float(_ lo: Float, _ hi: Float) -> Float {
            lo + (hi - lo) * Float(next() % 10_000) / 10_000
        }
    }
}
