import AppKit
import GardenKit
import RealityKit
import simd

// MARK: - Geometry

/// Bed frame (u, v) ↔ true east/north metres ↔ RealityKit world (x east, y up, z south).
struct WalkFrame: Sendable {
    let ue: (Double, Double)
    let ve: (Double, Double)
    /// Rotation of a bed about y, so local x runs along u and local −z along v.
    let bedYaw: Float

    init(uBearingDegrees: Double = 133) {
        let th = uBearingDegrees * .pi / 180
        ue = (sin(th), cos(th))
        ve = (sin(th - .pi / 2), cos(th - .pi / 2))
        bedYaw = Float(-(uBearingDegrees - 90) * .pi / 180)
    }

    func en(u: Double, v: Double) -> (east: Double, north: Double) {
        (u * ue.0 + v * ve.0, u * ue.1 + v * ve.1)
    }

    static func world(east: Double, north: Double, y: Double) -> SIMD3<Float> {
        [Float(east), Float(y), Float(-north)]
    }

    func world(u: Double, v: Double, y: Double) -> SIMD3<Float> {
        let p = en(u: u, v: v)
        return Self.world(east: p.east, north: p.north, y: y)
    }
}

/// An orbit camera: a target, a heading, a tilt and a distance.
struct Orbit: Equatable {
    var target: SIMD3<Float>
    var yaw: Float
    var pitch: Float
    var distance: Float

    init(target: SIMD3<Float>, yaw: Float, pitch: Float, distance: Float) {
        self.target = target; self.yaw = yaw; self.pitch = pitch; self.distance = distance
    }

    init(position: SIMD3<Float>, target: SIMD3<Float>) {
        let d = position - target
        distance = max(simd_length(d), 0.5)
        pitch = asin(d.y / distance)
        yaw = atan2(d.x, d.z)
        self.target = target
    }

    var position: SIMD3<Float> {
        target + distance * SIMD3(cos(pitch) * sin(yaw), sin(pitch), cos(pitch) * cos(yaw))
    }

    /// Ease toward another orbit by a fraction, turning the short way round.
    func moved(toward goal: Orbit, by f: Float) -> Orbit {
        var dy = goal.yaw - yaw
        while dy > .pi { dy -= 2 * .pi }
        while dy < -.pi { dy += 2 * .pi }
        return Orbit(target: simd_mix(target, goal.target, SIMD3(repeating: f)),
                     yaw: yaw + dy * f, pitch: pitch + (goal.pitch - pitch) * f,
                     distance: distance + (goal.distance - distance) * f)
    }

    func isClose(to o: Orbit) -> Bool {
        simd_distance(target, o.target) < 0.01 && abs(pitch - o.pitch) < 0.001
            && abs(distance - o.distance) < 0.01 && abs(remainder(yaw - o.yaw, 2 * .pi)) < 0.001
    }

    /// Screen point for a world point, or nil when it is behind the camera.
    func project(_ p: SIMD3<Float>, size: CGSize, fovDegrees: Float) -> CGPoint? {
        let eye = position
        let f = simd_normalize(target - eye)
        let r = simd_normalize(simd_cross(f, [0, 1, 0]))
        let u = simd_cross(r, f)
        let d = p - eye
        let z = simd_dot(d, f)
        guard z > 0.2 else { return nil }
        let s = Float(size.height) / 2 / tan(fovDegrees * .pi / 360)
        return CGPoint(x: Double(Float(size.width) / 2 + simd_dot(d, r) / z * s),
                       y: Double(Float(size.height) / 2 - simd_dot(d, u) / z * s))
    }
}

/// Saved camera shots.
enum Shot: String, CaseIterable, Identifiable {
    case overview, rowA, rowB, house
    var id: String { rawValue }

    var title: String {
        switch self {
        case .overview: "Overview"
        case .rowA: "Row A"
        case .rowB: "Row B"
        case .house: "From the house"
        }
    }

    var caption: String {
        switch self {
        case .overview: "looking west over the beds"
        case .rowA: "along row A from the south-east end"
        case .rowB: "along row B from the south-east end"
        case .house: "looking south-west from the house side"
        }
    }

    func orbit(_ frame: WalkFrame) -> Orbit {
        let (pos, tgt): ((Double, Double, Double), (Double, Double, Double)) = switch self {
        case .overview: ((9, -1, 27), (-3, -13, -1))
        case .rowA: ((7.5, -8.4, 1.4), (-7, -11.3, -1.1))
        case .rowB: ((7.5, -18.2, 1.4), (-7, -14.8, -1.1))
        case .house: ((-4, 0, 6), (-3, -14, -1.2))
        }
        return Orbit(position: frame.world(u: pos.0, v: pos.1, y: pos.2),
                     target: frame.world(u: tgt.0, v: tgt.1, y: tgt.2))
    }
}

// MARK: - Scene

/// The garden built in code from terrain.json and the beds: ground, cedar beds, plants,
/// the shed tree, the extra casters, a sun light and a camera. The view drives it each frame.
@MainActor
final class WalkScene {
    static let fov: Float = 48
    static let frameHeight: Float = 0.3

    let root = Entity()
    let camera = PerspectiveCamera()
    let sun = DirectionalLight()
    let fill = DirectionalLight()
    let frame: WalkFrame
    let center: SIMD3<Float>
    /// The modelled surroundings (ground, sheds, trees, house), hidden while the real scan shows.
    let stylized = Entity()
    /// The LiDAR scan, once loaded (`WalkScan`).
    private(set) var scan: Entity?

    struct BedNode {
        let base: Terrain.BedBase
        let group: Entity
        let soil: ModelEntity
        let plants: Entity
        let outline: Entity
        /// Where the label sits, in world space.
        var labelPoint: SIMD3<Float>
    }

    private(set) var beds: [String: BedNode] = [:]
    var subscription: EventSubscription?

    // What has been applied, so a frame only touches what changed.
    private var appliedSoil: [String: UInt32] = [:]
    private var appliedSelection: String??
    private var appliedShadows: Bool?
    private var appliedPlants: String?
    private var appliedRealScan: Bool?

    /// `canopy` is the slow part (about a second in a debug build); pass one built off the main actor.
    init(terrain: Terrain, canopy: Canopy? = nil, uBearing: Double) {
        frame = WalkFrame(uBearingDegrees: uBearing)
        center = frame.world(u: -4, v: -13, y: -1)
        camera.camera.fieldOfViewInDegrees = Self.fov
        camera.camera.near = 0.1
        camera.camera.far = 900
        root.addChild(camera)

        sun.light.intensity = 3000
        sun.shadow = DirectionalLightComponent.Shadow(maximumDistance: 110, depthBias: 2)
        root.addChild(sun)
        fill.light = DirectionalLightComponent(color: NSColor(hex: 0xDCE8FF), intensity: 700)
        fill.look(at: center, from: center + SIMD3(-10, 40, 15), relativeTo: nil)
        root.addChild(fill)

        let canopy = canopy ?? Canopy(terrain)
        root.addChild(stylized)
        if let ground = Self.terrainEntity(terrain, ground: canopy.ground) { stylized.addChild(ground) }
        let (sheds, hedges) = Self.splitCasters(terrain)
        stylized.addChild(shedColumns(sheds, res: terrain.res))
        let mid = frame.en(u: -4, v: -13)
        stylized.addChild(WalkTrees.entity(canopy: canopy, hedges: hedges,
                                       shedTree: terrain.shedTreeGround.map { (-19, 3.5, $0) },
                                       near: [mid.east, mid.north]))
        for base in terrain.beds { addBed(base) }
    }

    // MARK: Ground

    /// Surface colours by class (lawn, tree, shrub, tall tree, low canopy, building). Canopy
    /// classes are the leaf-litter floor under the crowns.
    static let palette: [UInt32] = [0x7D9566, 0x66784A, 0x6E8549, 0x5E6E48, 0x66784A, 0x8F9497]

    /// The ground mesh: bare ground under the canopy (the crowns stand on it), buildings as scanned.
    static func terrainEntity(_ t: Terrain, ground: [Double]) -> ModelEntity? {
        let W = t.columns, H = t.rows
        var positions = [SIMD3<Float>](), normals = [SIMD3<Float>](), uvs = [SIMD2<Float>]()
        positions.reserveCapacity(W * H); normals.reserveCapacity(W * H); uvs.reserveCapacity(W * H)
        let r = Float(t.res)
        func h(_ i: Int, _ j: Int) -> Float { Float(ground[min(max(i, 0), H - 1) * W + min(max(j, 0), W - 1)]) }
        for i in 0..<H {
            for j in 0..<W {
                positions.append(WalkFrame.world(east: t.east(column: j), north: t.north(row: i), y: Double(h(i, j))))
                let dx = (h(i, j + 1) - h(i, j - 1)) / (2 * r)
                let dz = (h(i + 1, j) - h(i - 1, j)) / (2 * r)
                normals.append(simd_normalize(SIMD3(-dx, 1, -dz)))
                uvs.append([(Float(j) + 0.5) / Float(W), 1 - (Float(i) + 0.5) / Float(H)])
            }
        }
        var indices = [UInt32]()
        indices.reserveCapacity((W - 1) * (H - 1) * 6)
        for i in 0..<(H - 1) {
            for j in 0..<(W - 1) {
                let a = UInt32(i * W + j), b = a + 1, c = a + UInt32(W), d = c + 1
                indices += [a, c, b, b, c, d]
            }
        }
        var desc = MeshDescriptor(name: "terrain")
        desc.positions = MeshBuffers.Positions(positions)
        desc.normals = MeshBuffers.Normals(normals)
        desc.textureCoordinates = MeshBuffers.TextureCoordinates(uvs)
        desc.primitives = .triangles(indices)
        guard let mesh = try? MeshResource.generate(from: [desc]) else { return nil }

        var material = PhysicallyBasedMaterial()
        material.roughness = 0.95
        material.metallic = .init(floatLiteral: 0)
        if let image = groundImage(t), let texture = try? TextureResource(image: image, options: .init(semantic: .color)) {
            material.baseColor = .init(texture: .init(texture))
        } else {
            material.baseColor = .init(tint: NSColor(hex: palette[0]))
        }
        let entity = ModelEntity(mesh: mesh, materials: [material])
        entity.name = "terrain"
        return entity
    }

    /// The class map at 4× with a little speckle so the lawn reads as grass, not paint.
    static func groundImage(_ t: Terrain) -> CGImage? {
        let k = 4, w = t.columns * k, h = t.rows * k
        var px = [UInt8](repeating: 255, count: w * h * 4)
        for y in 0..<h {
            for x in 0..<w {
                let c = palette[Int(t.surface(row: y / k, column: x / k)) % palette.count]
                var hash = UInt32(truncatingIfNeeded: x &* 73_856_093 ^ y &* 19_349_663)
                hash = (hash ^ (hash >> 13)) &* 0x5BD1_E995
                let n = Int(hash >> 24) % 23 - 11
                let o = (y * w + x) * 4
                px[o] = UInt8(clamping: Int((c >> 16) & 0xFF) + n)
                px[o + 1] = UInt8(clamping: Int((c >> 8) & 0xFF) + n)
                px[o + 2] = UInt8(clamping: Int(c & 0xFF) + n / 2)
            }
        }
        guard let provider = CGDataProvider(data: Data(px) as CFData) else { return nil }
        return CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4,
                       space: CGColorSpace(name: CGColorSpace.sRGB)!,
                       bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                       provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
    }

    /// Casters standing on the shed's roof cells, and the rest (the back-border hedge).
    static func splitCasters(_ t: Terrain) -> (sheds: [Terrain.Caster], hedges: [Terrain.Caster]) {
        var sheds: [Terrain.Caster] = [], hedges: [Terrain.Caster] = []
        for c in t.casters {
            let onBuilding = t.cell(east: c.east, north: c.north).map { t.surface(row: $0.row, column: $0.column) == 5 } ?? false
            if onBuilding { sheds.append(c) } else { hedges.append(c) }
        }
        return (sheds, hedges)
    }

    /// The shed stands taller than the scan caught: one column per caster on its roof.
    private func shedColumns(_ sheds: [Terrain.Caster], res: Double) -> Entity {
        let group = Entity()
        let column = MeshResource.generateBox(width: Float(res), height: 1, depth: Float(res))
        let shed = material(0x8A8F91)
        for c in sheds {
            let e = ModelEntity(mesh: column, materials: [shed])
            e.position = WalkFrame.world(east: c.east, north: c.north, y: c.ground + c.height / 2)
            e.scale = [1, Float(c.height), 1]
            group.addChild(e)
        }
        return group
    }

    // MARK: Beds

    private func addBed(_ b: Terrain.BedBase) {
        let fh = Self.frameHeight
        let p = frame.en(u: b.u, v: b.v)
        let group = Entity()
        group.name = "bed:\(b.id)"
        group.position = WalkFrame.world(east: p.east, north: p.north, y: b.g)
        group.orientation = simd_quatf(angle: frame.bedYaw, axis: [0, 1, 0])

        let cedar = material(0xB0814F, roughness: 0.8)
        let soil: ModelEntity
        let outline = Entity()
        let ring = UnlitMaterial(color: NSColor(hex: 0xFFFFFF))
        let size: SIMD3<Float>
        if let d = b.d {
            let r = Float(d) / 2
            let frameMesh = ModelEntity(mesh: .generateCylinder(height: fh + 0.3, radius: r), materials: [cedar])
            frameMesh.position.y = (fh - 0.3) / 2
            group.addChild(frameMesh)
            soil = ModelEntity(mesh: .generateCylinder(height: fh + 0.31, radius: r - 0.05), materials: [material(0x5A4230)])
            soil.position.y = (fh - 0.3) / 2 + 0.005
            let halo = ModelEntity(mesh: .generateCylinder(height: 0.025, radius: r + 0.06), materials: [ring])
            halo.position.y = fh + 0.005
            outline.addChild(halo)
            size = [Float(d), fh + 0.3, Float(d)]
        } else {
            let w = Float(b.W ?? 1), l = Float(b.L ?? 1)
            let frameMesh = ModelEntity(mesh: .generateBox(width: w, height: fh + 0.3, depth: l, cornerRadius: 0.02),
                                        materials: [cedar])
            frameMesh.position.y = (fh - 0.3) / 2
            group.addChild(frameMesh)
            soil = ModelEntity(mesh: .generateBox(width: w - 0.1, height: fh + 0.31, depth: l - 0.1), materials: [material(0x5A4230)])
            soil.position.y = (fh - 0.3) / 2 + 0.005
            // A white rim around the top edge, shown when the bed is selected.
            let t: Float = 0.06, y = fh + 0.012
            for (pos, dim) in [(SIMD3<Float>(0, y, l / 2 + t / 2), SIMD3<Float>(w + 2 * t, 0.025, t)),
                               (SIMD3<Float>(0, y, -l / 2 - t / 2), SIMD3<Float>(w + 2 * t, 0.025, t)),
                               (SIMD3<Float>(w / 2 + t / 2, y, 0), SIMD3<Float>(t, 0.025, l)),
                               (SIMD3<Float>(-w / 2 - t / 2, y, 0), SIMD3<Float>(t, 0.025, l))] {
                let edge = ModelEntity(mesh: .generateBox(size: dim), materials: [ring])
                edge.position = pos
                outline.addChild(edge)
            }
            size = [w, fh + 0.3, l]
        }
        group.addChild(soil)
        outline.isEnabled = false
        group.addChild(outline)
        let plants = Entity()
        plants.position.y = fh
        group.addChild(plants)

        group.components.set(CollisionComponent(shapes: [ShapeResource.generateBox(size: size + [0, 0.6, 0])
                .offsetBy(translation: [0, (fh - 0.3) / 2 + 0.3, 0])]))
        group.components.set(InputTargetComponent())
        root.addChild(group)
        beds[b.id] = BedNode(base: b, group: group, soil: soil, plants: plants, outline: outline,
                             labelPoint: group.position + [0, fh + 0.9, 0])
    }

    /// Plants standing in each bed (from `Garden.cropHeights(season:)`): caged tomatoes on
    /// tall beds, bushes on medium, low rows on short; beds left out are bare.
    func showPlants(heights: [String: HeightClass]) {
        let key = heights.sorted { $0.key < $1.key }.map { "\($0.key)\($0.value)" }.joined(separator: ",")
        guard key != appliedPlants else { return }
        appliedPlants = key
        let leaf = [material(0x3F6B3A), material(0x47763F), material(0x5E8C46)]
        let wire = material(0x9AA3A8, roughness: 0.35)
        let rod = MeshResource.generateCylinder(height: 1, radius: 0.009)
        let blob = MeshResource.generateSphere(radius: 1)
        for (id, node) in beds {
            node.plants.children.removeAll()
            beds[id]?.labelPoint = node.group.position + [0, Self.frameHeight + 0.9, 0]
            guard let height = heights[id] else { continue }
            let w = Float(node.base.W ?? node.base.d ?? 1), l = Float(node.base.L ?? node.base.d ?? 1)
            var label: Float = 0.9
            switch height {
            case .tall:
                // Three caged plants along the north-west side (local −x), so shade falls on the path.
                let x = -(w / 2 - 0.32)
                for k in 0..<3 {
                    let z = (Float(k) - 1) * (l / 3.2)
                    let foliage = ModelEntity(mesh: blob, materials: [leaf[k % 3]])
                    foliage.scale = [0.3, 0.72, 0.3]
                    foliage.position = [x, 0.72, z]
                    node.plants.addChild(foliage)
                    for (cx, cz) in [(-0.2, -0.2), (0.2, -0.2), (-0.2, 0.2), (0.2, 0.2)] as [(Float, Float)] {
                        let post = ModelEntity(mesh: rod, materials: [wire])
                        post.scale = [1, 1.5, 1]
                        post.position = [x + cx, 0.75, z + cz]
                        node.plants.addChild(post)
                    }
                    for y in [0.5, 1.0, 1.45] as [Float] {
                        for (dx, dz, along) in [(0, -0.2, true), (0, 0.2, true), (-0.2, 0, false), (0.2, 0, false)] as [(Float, Float, Bool)] {
                            let bar = ModelEntity(mesh: rod, materials: [wire])
                            bar.scale = [1, 0.4, 1]
                            bar.orientation = simd_quatf(angle: .pi / 2, axis: along ? [0, 0, 1] : [1, 0, 0])
                            bar.position = [x + dx, y, z + dz]
                            node.plants.addChild(bar)
                        }
                    }
                }
                label = 1.9
            case .medium:
                for k in 0..<3 {
                    let bush = ModelEntity(mesh: blob, materials: [leaf[(k + 1) % 3]])
                    bush.scale = [min(w / 4, 0.32), 0.3, min(l / 6, 0.32)]
                    bush.position = [0, 0.18, (Float(k) - 1) * (l / 3.2)]
                    node.plants.addChild(bush)
                }
                label = 1.2
            case .short:
                let cols = node.base.d == nil ? 3 : 2, rows = node.base.d == nil ? 6 : 2
                let fc = Float(cols), fr = Float(rows)
                let dx: Float = w / (fc + 0.4), dz: Float = l / (fr + 0.4)
                for a in 0..<cols {
                    for c in 0..<rows {
                        let tuft = ModelEntity(mesh: blob, materials: [leaf[(a + c) % 3]])
                        tuft.scale = [0.13, 0.09, 0.13]
                        let x: Float = (Float(a) - (fc - 1) / 2) * dx
                        let z: Float = (Float(c) - (fr - 1) / 2) * dz
                        tuft.position = SIMD3<Float>(x, 0.05, z)
                        node.plants.addChild(tuft)
                    }
                }
            }
            beds[id]?.labelPoint = node.group.position + [0, Self.frameHeight + label, 0]
        }
    }

    // MARK: What-if crop

    private var appliedWhatIf: String??
    private var whatIfCrop: Entity?

    /// A 6 ft crop filling one bed (Phase 5 what-if), or none. Hides that bed's own plants.
    func applyWhatIf(bed id: String?) {
        guard appliedWhatIf != .some(id) else { return }
        if case .some(.some(let old)) = appliedWhatIf { beds[old]?.plants.isEnabled = true }
        appliedWhatIf = .some(id)
        whatIfCrop?.removeFromParent()
        whatIfCrop = nil
        guard let id, let node = beds[id] else { return }
        let h: Float = 1.83
        let crop: ModelEntity
        if let d = node.base.d {
            crop = ModelEntity(mesh: .generateCylinder(height: h, radius: Float(d) / 2 - 0.08), materials: [material(0x4F8A3C)])
        } else {
            let w = Float(node.base.W ?? 1) - 0.16, l = Float(node.base.L ?? 1) - 0.16
            crop = ModelEntity(mesh: .generateBox(width: w, height: h, depth: l, cornerRadius: 0.12), materials: [material(0x4F8A3C)])
        }
        crop.position.y = Self.frameHeight + h / 2
        node.group.addChild(crop)
        node.plants.isEnabled = false
        whatIfCrop = crop
    }

    // MARK: Camera for a bed

    /// Looking at a bed from its south-east side (+u), a little above, so north-west shadows show.
    func orbit(forBed id: String) -> Orbit? {
        guard let b = beds[id]?.base else { return nil }
        let len = b.L ?? b.d ?? 1
        return Orbit(position: frame.world(u: b.u + 4.2 + len * 0.2, v: b.v - 2.6, y: b.g + 3.4 + len * 0.15),
                     target: frame.world(u: b.u, v: b.v, y: b.g + 0.5))
    }

    // MARK: Per frame

    /// Sun from SunEngine: light direction, colour and strength. Returns the sky's daylight 0…1.
    func applySun(_ p: SunEngine.Position) {
        let alt = max(p.altitude, 0.5) * .pi / 180, az = p.azimuth * .pi / 180
        let dir = SIMD3<Float>(Float(sin(az) * cos(alt)), Float(sin(alt)), Float(-cos(az) * cos(alt)))
        sun.look(at: center, from: center + dir * 80, relativeTo: nil)
        let k = Float(min(max(p.altitude / 12, 0), 1))
        sun.light.intensity = 900 + 4200 * k
        sun.light.color = NSColor(hue: 0.1, saturation: CGFloat(0.75 - 0.6 * k), brightness: 1, alpha: 1)
        fill.light.intensity = 350 + 650 * k
    }

    func applyCamera(_ orbit: Orbit) {
        camera.look(at: orbit.target, from: orbit.position, relativeTo: nil)
    }

    /// Add the loaded scan (hidden until `applyLook(realScan: true)`).
    func setScan(_ entity: Entity) {
        scan?.removeFromParent()
        scan = entity
        root.addChild(entity)
        entity.isEnabled = appliedRealScan == true
    }

    /// Stylized surroundings or the real scan. Beds, plants, labels and the sun stay either way.
    func applyLook(realScan: Bool) {
        let on = realScan && scan != nil
        guard on != appliedRealScan else { return }
        appliedRealScan = on
        stylized.isEnabled = !on
        scan?.isEnabled = on
    }

    func applyShadows(_ on: Bool) {
        guard on != appliedShadows else { return }
        appliedShadows = on
        sun.shadow = on ? DirectionalLightComponent.Shadow(maximumDistance: 110, depthBias: 2) : nil
    }

    func applySelection(_ id: String?) {
        guard appliedSelection != .some(id) else { return }
        appliedSelection = .some(id)
        for (bed, node) in beds { node.outline.isEnabled = bed == id }
    }

    /// Soil colour: plain soil, or the sun ramp for the month when the overlay is on.
    func applySoil(_ colour: (String) -> UInt32) {
        for (id, node) in beds {
            let c = colour(id)
            guard appliedSoil[id] != c else { continue }
            appliedSoil[id] = c
            node.soil.model?.materials = [material(c, roughness: c == 0x5A4230 ? 1 : 0.7)]
        }
    }

    /// The bed id for a tapped entity or any of its children.
    static func bedID(_ entity: Entity) -> String? {
        var e: Entity? = entity
        while let x = e {
            if x.name.hasPrefix("bed:") { return String(x.name.dropFirst(4)) }
            e = x.parent
        }
        return nil
    }
}

private func material(_ hex: UInt32, roughness: Float = 0.9) -> SimpleMaterial {
    SimpleMaterial(color: NSColor(hex: hex), roughness: .float(roughness), isMetallic: false)
}

extension NSColor {
    convenience init(hex: UInt32) {
        self.init(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
                  blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}
