import AppKit
import AVFoundation
import GardenKit
import Metal
import RealityKit
import UniformTypeIdentifiers

/// Phase 5: the day simulation (sunrise to sunset) rendered offscreen into a movie with
/// AVAssetWriter. The walkthrough's day, camera, layers and crops go in; a fresh scene renders
/// them so the live view keeps running. `Garden --walk-movie <file.mov>` renders June 21 from
/// the overview and quits.
@MainActor
enum WalkMovie {
    struct Settings {
        var year = 2026, month = 6, day = 21
        var orbit: Orbit?
        var shadows = true
        var heights: [String: HeightClass] = [:]
        /// Bed-top colours; beds left out show plain soil.
        var soil: [String: UInt32] = [:]
        /// The LiDAR scan in place of the modelled surroundings, when set.
        var scanURL: URL?
        var width = 1280, height = 720
        var seconds = 12.0
        var fps = 30
    }

    enum Failure: Error { case metal, writer(String) }

    static func runIfRequested() {
        let args = CommandLine.arguments
        guard let i = args.firstIndex(of: "--walk-movie"), i + 1 < args.count else { return }
        let url = URL(filePath: args[i + 1])
        Task { @MainActor in
            do {
                let store = try GardenStore()
                let garden = try store.load()
                var s = Settings()
                s.heights = garden.cropHeights(season: .summer)
                s.soil = garden.hours(month: 6).mapValues { Theme.sunHex($0) }
                if args.contains("--real-scan") {
                    guard let url = WalkScan.url(dataRoot: nil) else { throw Failure.writer("no scan at \(WalkScan.relativePath)") }
                    s.scanURL = url
                }
                let start = ContinuousClock.now
                try await render(s, site: garden.site, to: url) { _ in }
                print("wrote \(url.path) in \(ContinuousClock.now - start)")
            } catch {
                FileHandle.standardError.write(Data("movie failed: \(error)\n".utf8))
                exit(1)
            }
            exit(0)
        }
    }

    /// Ask where to save, then render. `progress` runs on the main actor (0…1, nil when done).
    static func export(_ settings: Settings, site: SiteInfo, progress: @escaping @MainActor (Double?) -> Void) {
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.quickTimeMovie]
        panel.nameFieldStringValue = String(format: "Garden %04d-%02d-%02d.mov", settings.year, settings.month, settings.day)
        panel.message = "Sunrise to sunset as a \(Int(settings.seconds))-second movie."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        progress(0)
        Task { @MainActor in
            do {
                try await render(settings, site: site, to: url) { progress($0) }
                progress(nil)
                NSWorkspace.shared.activateFileViewerSelecting([url])
            } catch {
                progress(nil)
                let alert = NSAlert()
                alert.messageText = "The movie could not be saved"
                alert.informativeText = "\(error)"
                alert.runModal()
            }
        }
    }

    static func render(_ s: Settings, site: SiteInfo, to url: URL, progress: (Double) -> Void) async throws {
        let terrain = try GardenStore().terrain()
        let canopy = await Task.detached(priority: .userInitiated) { Canopy(terrain) }.value
        let scene = WalkScene(terrain: terrain, canopy: canopy, uBearing: site.bedFrame.uBearingDegrees)
        scene.showPlants(heights: s.heights)
        scene.applySoil { s.soil[$0] ?? 0x5A4230 }
        scene.applyShadows(s.shadows)
        if let url = s.scanURL {
            scene.setScan(try await WalkScan.load(from: url, frame: scene.frame))
            scene.applyLook(realScan: true)
        }
        scene.applySelection(nil)
        scene.applyCamera(s.orbit ?? Shot.overview.orbit(scene.frame))

        let renderer = try RealityRenderer()
        renderer.entities.append(scene.root)
        renderer.activeCamera = scene.camera
        guard let device = MTLCreateSystemDefaultDevice() else { throw Failure.metal }
        let w = s.width, h = s.height
        let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm_srgb, width: w, height: h, mipmapped: false)
        desc.usage = [.renderTarget, .shaderRead]
        desc.storageMode = .shared
        guard let texture = device.makeTexture(descriptor: desc) else { throw Failure.metal }
        let output = try RealityRenderer.CameraOutput(.singleProjection(colorTexture: texture))

        try? FileManager.default.removeItem(at: url)
        let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
        ])
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
        ])
        writer.add(input)
        guard writer.startWriting() else { throw Failure.writer("\(writer.error.map { "\($0)" } ?? "could not start")") }
        writer.startSession(atSourceTime: .zero)

        let day = SunEngine.day(year: s.year, month: s.month, day: s.day, latitude: site.latitude, longitude: site.longitude)
        let frames = max(Int(s.seconds * Double(s.fps)), 2)
        let date = Calendar.current.date(from: DateComponents(year: s.year, month: s.month, day: s.day)) ?? .now
        let dateText = date.formatted(.dateTime.month(.wide).day())
        for f in 0..<frames {
            let hour = day.sunrise + 0.02 + (day.sunset - day.sunrise - 0.04) * Double(f) / Double(frames - 1)
            let sun = SunEngine.position(at: SunEngine.date(year: s.year, month: s.month, day: s.day, localHours: hour),
                                         latitude: site.latitude, longitude: site.longitude)
            scene.applySun(sun)
            renderer.cameraSettings.colorBackground = .color(Sky.cgColour(sun.altitude))
            await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
                do {
                    try renderer.updateAndRender(deltaTime: 1.0 / Double(s.fps), cameraOutput: output, onComplete: { _ in c.resume() })
                } catch { c.resume() }
            }
            while !input.isReadyForMoreMediaData { try await Task.sleep(for: .milliseconds(5)) }
            guard let pool = adaptor.pixelBufferPool else { throw Failure.writer("no pixel buffer pool") }
            var buffer: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
            guard let buffer else { throw Failure.writer("no pixel buffer") }
            CVPixelBufferLockBaseAddress(buffer, [])
            if let base = CVPixelBufferGetBaseAddress(buffer) {
                let row = CVPixelBufferGetBytesPerRow(buffer)
                texture.getBytes(base, bytesPerRow: row, from: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0)
                drawClock("\(dateText) · \(GuidedTour.clock(hour))", into: base, width: w, height: h, bytesPerRow: row)
            }
            CVPixelBufferUnlockBaseAddress(buffer, [])
            if !adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(f), timescale: CMTimeScale(s.fps))) {
                throw Failure.writer("\(writer.error.map { "\($0)" } ?? "append failed")")
            }
            progress(Double(f + 1) / Double(frames))
        }
        input.markAsFinished()
        await writer.finishWriting()
        if writer.status != .completed { throw Failure.writer("\(writer.error.map { "\($0)" } ?? "did not finish")") }
    }

    /// The date and clock in a dark pill at the bottom left of the frame.
    private static func drawClock(_ text: String, into base: UnsafeMutableRawPointer, width: Int, height: Int, bytesPerRow: Int) {
        guard let ctx = CGContext(data: base, width: width, height: height, bitsPerComponent: 8, bytesPerRow: bytesPerRow,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return }
        let scale = CGFloat(height) / 720
        let font = NSFont.systemFont(ofSize: 30 * scale, weight: .semibold)
        let attr = NSAttributedString(string: text, attributes: [
            .font: NSFont(descriptor: font.fontDescriptor.withDesign(.rounded) ?? font.fontDescriptor, size: 30 * scale) ?? font,
            .foregroundColor: NSColor.white,
        ])
        let size = attr.size()
        let pad = 16 * scale
        let box = CGRect(x: 28 * scale, y: 28 * scale, width: size.width + pad * 2, height: size.height + pad)
        ctx.setFillColor(CGColor(gray: 0, alpha: 0.4))
        ctx.addPath(CGPath(roundedRect: box, cornerWidth: box.height / 2, cornerHeight: box.height / 2, transform: nil))
        ctx.fillPath()
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
        attr.draw(at: CGPoint(x: box.minX + pad, y: box.minY + pad / 2))
        NSGraphicsContext.restoreGraphicsState()
    }
}
