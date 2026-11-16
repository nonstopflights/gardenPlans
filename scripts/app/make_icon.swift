// Draws the Garden app icon (1024 px master) and writes every size into
// app/MacApp/Resources/Assets.xcassets/AppIcon.appiconset.
// Run: swift scripts/app/make_icon.swift
import AppKit

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent()
let setDir = root.appendingPathComponent("app/MacApp/Resources/Assets.xcassets/AppIcon.appiconset")

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: a)
}

func draw(_ ctx: CGContext, _ S: CGFloat) {
    let k = S / 1024
    // macOS icon grid: 824 px rounded square centred in 1024, with drop shadow.
    let body = CGRect(x: 100 * k, y: 100 * k, width: 824 * k, height: 824 * k)
    let path = CGPath(roundedRect: body, cornerWidth: 185 * k, cornerHeight: 185 * k, transform: nil)
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10 * k), blur: 28 * k, color: rgb(0x000000, 0.35))
    ctx.addPath(path); ctx.setFillColor(rgb(0x2F6B3F)); ctx.fillPath()
    ctx.restoreGState()

    ctx.saveGState()
    ctx.addPath(path); ctx.clip()
    // Lawn gradient, lighter at the top where the sun is.
    let lawn = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
                          colors: [rgb(0x7FBF6A), rgb(0x2F6B3F)] as CFArray, locations: [0, 1])!
    ctx.drawLinearGradient(lawn, start: CGPoint(x: 0, y: 924 * k), end: CGPoint(x: 0, y: 100 * k), options: [])

    // Sun with soft glow, upper right.
    let sunC = CGPoint(x: 720 * k, y: 765 * k)
    let glow = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
                          colors: [rgb(0xFDE68A, 0.9), rgb(0xFDE68A, 0)] as CFArray, locations: [0, 1])!
    ctx.drawRadialGradient(glow, startCenter: sunC, startRadius: 0, endCenter: sunC, endRadius: 260 * k, options: [])
    ctx.setFillColor(rgb(0xFBBF24))
    ctx.fillEllipse(in: CGRect(x: sunC.x - 85 * k, y: sunC.y - 85 * k, width: 170 * k, height: 170 * k))

    // Two rows of raised beds coloured by the six-step sun scale (sunnier toward the sun).
    let rows: [[UInt32]] = [[0x7C83F0, 0xFDE68A, 0xFBBF24], [0x312E81, 0xFBBF24, 0xF97316]]
    let bw: CGFloat = 140 * k, bh: CGFloat = 195 * k, gap: CGFloat = 52 * k
    let x0 = 512 * k - (3 * bw + 2 * gap) / 2
    for (r, row) in rows.enumerated() {
        let y = (r == 0 ? 410 : 185) * k
        for (c, hex) in row.enumerated() {
            let rect = CGRect(x: x0 + CGFloat(c) * (bw + gap), y: y, width: bw, height: bh)
            let rim = CGPath(roundedRect: rect, cornerWidth: 26 * k, cornerHeight: 26 * k, transform: nil)
            ctx.saveGState()
            ctx.setShadow(offset: CGSize(width: 0, height: -8 * k), blur: 14 * k, color: rgb(0x000000, 0.3))
            ctx.addPath(rim); ctx.setFillColor(rgb(0xE8D9C4)); ctx.fillPath()
            ctx.restoreGState()
            let soil = rect.insetBy(dx: 16 * k, dy: 16 * k)
            ctx.addPath(CGPath(roundedRect: soil, cornerWidth: 14 * k, cornerHeight: 14 * k, transform: nil))
            ctx.setFillColor(rgb(hex)); ctx.fillPath()
        }
    }
    ctx.restoreGState()
}

func png(_ size: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
                               samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                               colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!.cgContext
    ctx.interpolationQuality = .high
    draw(ctx, CGFloat(size))
    return rep.representation(using: .png, properties: [:])!
}

var images: [[String: String]] = []
for pt in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let px = pt * scale
        let name = "icon_\(pt)x\(pt)\(scale == 2 ? "@2x" : "").png"
        try! png(px).write(to: setDir.appendingPathComponent(name))
        images.append(["idiom": "mac", "scale": "\(scale)x", "size": "\(pt)x\(pt)", "filename": name])
    }
}
let json: [String: Any] = ["images": images, "info": ["author": "xcode", "version": 1]]
try! JSONSerialization.data(withJSONObject: json, options: [.prettyPrinted, .sortedKeys])
    .write(to: setDir.appendingPathComponent("Contents.json"))
print("Wrote \(images.count) icon sizes to \(setDir.path)")
