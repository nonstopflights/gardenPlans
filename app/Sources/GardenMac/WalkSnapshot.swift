import AppKit
import GardenKit
import Metal
import RealityKit

/// Renders the walkthrough offscreen to PNGs and quits: `Garden --walk-snapshots <folder>`.
/// Used to check the scene (orientation, sun, shadows) without a window, e.g. on a sleeping display.
@MainActor
enum WalkSnapshot {
    static func runIfRequested() {
        let args = CommandLine.arguments
        guard let i = args.firstIndex(of: "--walk-snapshots"), i + 1 < args.count else { return }
        let folder = URL(filePath: args[i + 1], directoryHint: .isDirectory)
        Task { @MainActor in
            do {
                try await render(to: folder, realScan: args.contains("--real-scan"))
            } catch {
                FileHandle.standardError.write(Data("snapshot failed: \(error)\n".utf8))
            }
            exit(0)
        }
    }

    struct Request {
        let name: String
        let month: Int, day: Int, hours: Double
        let orbit: (WalkFrame) -> Orbit
    }

    /// A4 on June 21 against the grid (what the test checks) and against the crowns the scene draws.
    static func a4Check(terrain t: Terrain, site: SiteInfo, frame: WalkFrame) {
        guard let a4 = t.beds.first(where: { $0.id == "A4" }) else { return }
        let built = ContinuousClock.now
        let canopy = Canopy(t)
        print("canopy built in \(ContinuousClock.now - built)")
        let p = frame.en(u: a4.u, v: a4.v)
        func lit(_ h: Double, crowns: Bool) -> Bool {
            let s = SunEngine.position(at: SunEngine.date(year: 2026, month: 6, day: 21, localHours: h),
                                       latitude: site.latitude, longitude: site.longitude)
            return crowns ? t.isSunlit(east: p.east, north: p.north, height: a4.g + 0.3, altitude: s.altitude, azimuth: s.azimuth, canopy: canopy)
                : t.isSunlit(east: p.east, north: p.north, height: a4.g + 0.3, altitude: s.altitude, azimuth: s.azimuth)
        }
        for crowns in [false, true] {
            let minutes = stride(from: 14.0, to: 16.0, by: 1.0 / 60).filter { lit($0, crowns: crowns) }.count
            let lastLit: Double = Array(stride(from: 14.0, to: 18.0, by: 1.0 / 60)).last { lit($0, crowns: crowns) } ?? 0
            let name = crowns ? "crowns" : "grid  "
            let at2 = lit(14, crowns: crowns) ? "yes" : "no", at430 = lit(16.5, crowns: crowns) ? "yes" : "no"
            let hh = Int(lastLit), mm = Int((lastLit - Double(hh)) * 60)
            print("A4 \(name): lit 2 pm \(at2), lit 4:30 pm \(at430), 2–4 pm sun "
                  + String(format: "%.2f h, last lit %d:%02d", Double(minutes) / 60, hh, mm))
        }
        print("crowns: \(canopy.crowns.count) (\(canopy.crowns.filter(\.trunk).count) trees with trunks)")
    }

    static func render(to folder: URL, realScan: Bool = false) async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let store = try GardenStore()
        let site = try store.site()
        let terrain = try store.terrain()
        let built = ContinuousClock.now
        let scene = WalkScene(terrain: terrain, uBearing: site.bedFrame.uBearingDegrees)
        print("scene built in \(ContinuousClock.now - built)")
        a4Check(terrain: terrain, site: site, frame: scene.frame)
        scene.showPlants(heights: try store.load().cropHeights(season: .summer))
        scene.applySoil { _ in 0x5A4230 }
        scene.applySelection("A4")
        if realScan {
            guard let url = WalkScan.url(dataRoot: nil) else { throw WalkMovie.Failure.writer("no scan") }
            let loaded = ContinuousClock.now
            scene.setScan(try await WalkScan.load(from: url, frame: scene.frame))
            scene.applyLook(realScan: true)
            print("scan loaded in \(ContinuousClock.now - loaded)")
        }

        let a4 = scene.beds["A4"]!.group.position
        let requests: [Request] = [
            .init(name: "overview-1400", month: 6, day: 21, hours: 14, orbit: { Shot.overview.orbit($0) }),
            .init(name: "a4-1400", month: 6, day: 21, hours: 14,
                  orbit: { _ in Orbit(target: a4, yaw: .pi * 0.15, pitch: 0.75, distance: 9) }),
            .init(name: "a4-1600", month: 6, day: 21, hours: 16,
                  orbit: { _ in Orbit(target: a4, yaw: .pi * 0.15, pitch: 0.75, distance: 9) }),
            .init(name: "a4-1630", month: 6, day: 21, hours: 16.5,
                  orbit: { _ in Orbit(target: a4, yaw: .pi * 0.15, pitch: 0.75, distance: 9) }),
            .init(name: "trees-1500", month: 6, day: 21, hours: 15,
                  orbit: { f in Orbit(position: f.world(u: 10, v: 2, y: 4), target: f.world(u: -8, v: -18, y: 2)) }),
            .init(name: "rowA-0900", month: 6, day: 21, hours: 9, orbit: { Shot.rowA.orbit($0) }),
            .init(name: "house-1900", month: 6, day: 21, hours: 19.5, orbit: { Shot.house.orbit($0) }),
            .init(name: "top-1200", month: 6, day: 21, hours: 12,
                  orbit: { f in Orbit(target: f.world(u: -4, v: -13, y: -1), yaw: 0, pitch: 1.5, distance: 60) }),
        ]

        let renderer = try RealityRenderer()
        renderer.entities.append(scene.root)
        renderer.activeCamera = scene.camera
        let device = MTLCreateSystemDefaultDevice()!
        let w = 1600, h = 1000
        let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm_srgb, width: w, height: h, mipmapped: false)
        desc.usage = [.renderTarget, .shaderRead]
        desc.storageMode = .shared
        let texture = device.makeTexture(descriptor: desc)!
        let output = try RealityRenderer.CameraOutput(.singleProjection(colorTexture: texture))

        for r in requests {
            let sun = SunEngine.position(at: SunEngine.date(year: 2026, month: r.month, day: r.day, localHours: r.hours),
                                         latitude: site.latitude, longitude: site.longitude)
            scene.applySun(sun)
            scene.applyCamera(r.orbit(scene.frame))
            renderer.cameraSettings.colorBackground = .color(CGColor(srgbRed: 0.61, green: 0.80, blue: 0.93, alpha: 1))
            for _ in 0..<3 {
                await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                    do {
                        try renderer.updateAndRender(deltaTime: 1.0 / 60, cameraOutput: output, onComplete: { _ in c.resume() })
                    } catch { c.resume() }
                }
            }
            var bytes = [UInt8](repeating: 0, count: w * h * 4)
            texture.getBytes(&bytes, bytesPerRow: w * 4, from: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0)
            let provider = CGDataProvider(data: Data(bytes) as CFData)!
            let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4,
                                space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue),
                                provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
            let rep = NSBitmapImageRep(cgImage: image)
            try rep.representation(using: .png, properties: [:])!.write(to: folder.appending(path: "\(r.name).png"))
            print("wrote \(r.name) alt \(String(format: "%.1f", sun.altitude)) az \(String(format: "%.1f", sun.azimuth))")
        }

        // Frame budget: play June 21 sunrise to sunset over 240 frames with a slowly turning
        // camera, the same per-frame work the live view does.
        let day = SunEngine.day(year: 2026, month: 6, day: 21, latitude: site.latitude, longitude: site.longitude)
        var orbit = Shot.overview.orbit(scene.frame)
        let frames = 240
        let start = ContinuousClock.now
        for f in 0..<frames {
            let hour = day.sunrise + (day.sunset - day.sunrise) * Double(f) / Double(frames - 1)
            scene.applySun(SunEngine.position(at: SunEngine.date(year: 2026, month: 6, day: 21, localHours: hour),
                                              latitude: site.latitude, longitude: site.longitude))
            orbit.yaw += 0.004
            scene.applyCamera(orbit)
            await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                do {
                    try renderer.updateAndRender(deltaTime: 1.0 / 60, cameraOutput: output, onComplete: { _ in c.resume() })
                } catch { c.resume() }
            }
        }
        let elapsed = ContinuousClock.now - start
        let ms = Double(elapsed.components.seconds) * 1000 + Double(elapsed.components.attoseconds) / 1e15
        let perFrame = ms / Double(frames)
        print(String(format: "day playback: %.2f ms per frame at %dx%d (%.0f fps if bound by rendering)",
                     perFrame, w, h, 1000 / perFrame))
    }
}
