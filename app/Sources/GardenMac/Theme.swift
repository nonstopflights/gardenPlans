import AppKit
import SwiftUI

/// Design tokens shared with the web pages (site/walk.template.html) and the design canvas.
enum Theme {
    static let paper = dynamic(light: 0xf3f4f2, dark: 0x111413)
    static let sheet = dynamic(light: 0xffffff, dark: 0x181c1a)
    static let ink = dynamic(light: 0x1c211f, dark: 0xe3e8e5)
    static let ink2 = dynamic(light: 0x5a635f, dark: 0xa0aaa5)
    static let ink3 = dynamic(light: 0x8b938f, dark: 0x6f7873)
    static let line = dynamic(light: 0xd3d8d5, dark: 0x2e3532)
    static let sun = dynamic(light: 0xe59a32, dark: 0xf0b03a)

    private static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(nsColor: NSColor(name: nil) { appearance in
            let hex = appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? dark : light
            return NSColor(srgbRed: CGFloat(hex >> 16 & 0xff) / 255,
                           green: CGFloat(hex >> 8 & 0xff) / 255,
                           blue: CGFloat(hex & 0xff) / 255, alpha: 1)
        })
    }
}
