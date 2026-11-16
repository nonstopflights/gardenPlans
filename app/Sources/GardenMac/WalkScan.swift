import AppKit
import RealityKit
import simd

/// The real LiDAR scan of the garden (`scan/original/garden_scan.usdz`, written by
/// scripts/scan/to_usdz.py from the Polycam export) for the walkthrough's "Real scan" look.
/// The file is gitignored and read from the checkout, like the plan's scan underlay.
///
/// Placement: the scan shares terrain.json's origin and heights, so it only needs turning
/// about y by the bed frame's yaw (−43°). The scanned beds sit under the modelled ones.
@MainActor
enum WalkScan {
    static let relativePath = "scan/original/garden_scan.usdz"
    /// The walkthrough's Stylized / Real scan choice (toolbar and Walkthrough menu).
    static let storageKey = "walkRealScan"

    /// The scan beside the data folder's checkout, else in the source checkout (#filePath).
    static func url(dataRoot: URL?) -> URL? {
        // #filePath is app/Sources/GardenMac/WalkScan.swift; the repo root is four levels up.
        let checkout = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let roots = [dataRoot?.deletingLastPathComponent(), checkout].compactMap { $0 }
        return roots.map { $0.appending(path: relativePath) }
            .first { FileManager.default.fileExists(atPath: $0.path) }
    }

    /// Load and place the scan. RealityKit decodes the file and its textures off the main
    /// thread; only the material swap runs here.
    static func load(from url: URL, frame: WalkFrame) async throws -> Entity {
        let scan = try await Entity(contentsOf: url)
        scan.name = "scan"
        scan.position = .zero
        scan.orientation = simd_quatf(angle: frame.bedYaw, axis: [0, 1, 0])
        soften(scan)
        return scan
    }

    /// Lightly lit: the photo texture as a plain diffuse surface (rough, no specular, no metal),
    /// so the simulated sun still casts the beds' and crops' shadows across it. RealityKit's
    /// offscreen renderer ignores an emissive texture (it renders flat white), so an
    /// "emissive photo + small lit share" mix was not possible; an unlit scan loses every
    /// simulated shadow, which is the point of the walkthrough.
    static func soften(_ entity: Entity) {
        if var model = entity.components[ModelComponent.self] {
            model.materials = model.materials.map { material in
                guard let texture = (material as? PhysicallyBasedMaterial)?.baseColor.texture
                    ?? (material as? UnlitMaterial)?.color.texture else { return material }
                var m = PhysicallyBasedMaterial()
                m.baseColor = .init(tint: .white, texture: texture)
                m.roughness = .init(floatLiteral: 1)
                m.metallic = .init(floatLiteral: 0)
                m.specular = .init(floatLiteral: 0)
                return m
            }
            entity.components.set(model)
        }
        for child in entity.children { soften(child) }
    }
}
