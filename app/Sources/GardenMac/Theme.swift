import AppKit
import GardenKit
import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255)
    }

    /// A colour with light and dark variants, resolved by the view's appearance.
    /// (The SwiftPM target has no asset catalog, so the palette lives here.)
    init(light: UInt32, dark: UInt32) {
        self.init(nsColor: NSColor(name: nil) { appearance in
            NSColor(Color(hex: appearance.isDark ? dark : light))
        })
    }

    /// A fill with a darker variant for Increase Contrast.
    init(standard: UInt32, highContrast: UInt32) {
        self.init(nsColor: NSColor(name: nil) { appearance in
            NSColor(Color(hex: appearance.isHighContrast ? highContrast : standard))
        })
    }
}

extension NSAppearance {
    var isDark: Bool {
        bestMatch(from: [.aqua, .darkAqua, .accessibilityHighContrastAqua, .accessibilityHighContrastDarkAqua])
            .map { $0 == .darkAqua || $0 == .accessibilityHighContrastDarkAqua } ?? false
    }

    var isHighContrast: Bool {
        bestMatch(from: [.aqua, .darkAqua, .accessibilityHighContrastAqua, .accessibilityHighContrastDarkAqua])
            .map { $0 == .accessibilityHighContrastAqua || $0 == .accessibilityHighContrastDarkAqua } ?? false
    }
}

/// Colours, type and shared pieces from the Mac design boards (MacPlan, MacSeason, MacPlants).
enum Theme {
    static let background = Color(light: 0xF2F2F7, dark: 0x1C1C1E)
    static let card = Color(light: 0xFFFFFF, dark: 0x2C2C2E)
    static let ink = Color(light: 0x1C1C1E, dark: 0xF2F2F7)
    static let ink2 = Color(light: 0x5E5E66, dark: 0xAEAEB4)
    static let ink3 = Color(light: 0x8E8E96, dark: 0x8A8A92)
    static let line = Color(light: 0xE4E4EA, dark: 0x3A3A3E)
    static let field = Color(light: 0xF2F2F7, dark: 0x232325)

    static let sidebar = Color(light: 0xECEEEA, dark: 0x232624)
    static let sidebarLine = Color(light: 0xD5D8D2, dark: 0x3A3E3B)
    static let sidebarInk = Color(light: 0x4A4A52, dark: 0xC4C6C2)

    static let green = Color(light: 0x1F7A4D, dark: 0x3FA86F)
    static let greenDeep = Color(light: 0x17603C, dark: 0x2F8F5C)
    static let greenSoft = Color(light: 0xDDEDE3, dark: 0x22402F)
    static let greenRow = Color(light: 0xEEF6F1, dark: 0x1F3127)
    static let warn = Color(light: 0xFFF4D6, dark: 0x3D3220)
    static let warnInk = Color(light: 0x8A5A00, dark: 0xF2C26B)
    static let soil = Color(hex: 0xB88D5A)
    static let sun = Color(hex: 0xF59A0B)
    /// Text on sun fills and other always-light chips.
    static let darkInk = Color(hex: 0x1C1C1E)
    static let leaf = green

    // MARK: Sun scale (hours of direct sun a day; SunScale in GardenKit)

    static let fullSunHours = SunScale.fullSunHours

    static func sunFill(_ hours: Double) -> Color {
        let step = SunScale.step(hours)
        return Color(standard: step.fill, highContrast: step.highContrastFill)
    }

    static func sunText(_ hours: Double) -> Color { SunScale.step(hours).lightText ? .white : darkInk }

    /// One swatch per step, lowest first; `hours` is a value inside the step.
    static let sunLegend: [(label: String, hours: Double)] = SunScale.steps.map { ($0.label, $0.lower + 1) }

    // MARK: Height classes

    static func heightFill(_ height: HeightClass?) -> Color {
        switch height {
        case .tall: greenDeep
        case .medium: Color(hex: 0x4E9A6E)
        case .short: Color(hex: 0xA9D2B8)
        case nil: Color(light: 0xD0D0D6, dark: 0x48484E)
        }
    }

    static func heightText(_ height: HeightClass?) -> Color {
        switch height {
        case .tall, .medium: .white
        case .short: greenDeep
        case nil: Color(light: 0x3A3A40, dark: 0xD0D0D6)
        }
    }

    /// Dark mode: a dim grey field, so the light rest-note text (ink3) stays readable on it.
    static let restFill = Color(light: 0xE4E4EA, dark: 0x3A3A40)
    static let restText = Color(light: 0x3A3A40, dark: 0xD0D0D6)

    // MARK: Type

    static func number(_ size: CGFloat) -> Font { .system(size: size, weight: .bold, design: .rounded) }

    static func monthName(_ month: Int) -> String { Calendar.current.monthSymbols[(month - 1 + 12) % 12] }
    static func shortMonth(_ month: Int) -> String { Calendar.current.shortMonthSymbols[(month - 1 + 12) % 12] }

    /// "04-28" from site.json as "Apr 28".
    static func frostDate(_ mmdd: String) -> String {
        let parts = mmdd.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 2 else { return mmdd }
        return "\(shortMonth(parts[0])) \(parts[1])"
    }

    static func natural(_ a: String, _ b: String) -> Bool { a.localizedStandardCompare(b) == .orderedAscending }
}

// MARK: - Shared pieces

/// White rounded card with the boards' soft shadow.
struct CardStyle: ViewModifier {
    var padding: CGFloat = 20
    func body(content: Content) -> some View {
        content
            .padding(padding)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
            .shadow(color: .black.opacity(0.06), radius: 1.5, y: 1)
    }
}

extension View {
    func card(padding: CGFloat = 20) -> some View { modifier(CardStyle(padding: padding)) }
}

/// Uppercase 12 pt label above a group.
struct SectionLabel: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text.uppercased())
            .font(.system(size: 12, weight: .bold))
            .tracking(0.5)
            .foregroundStyle(Theme.ink2)
    }
}

/// Screen header: small subtitle over a big title, controls on the right.
struct ScreenHeader<Trailing: View>: View {
    let subtitle: String
    let title: String
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(alignment: .bottom) {
            VStack(alignment: .leading, spacing: 2) {
                Text(subtitle)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Theme.ink2)
                Text(title)
                    .font(.system(size: 30, weight: .bold))
                    .tracking(-0.4)
                    .foregroundStyle(Theme.ink)
            }
            Spacer(minLength: 20)
            trailing
        }
    }
}

/// The boards' pill-shaped segmented control.
struct PillSegments<Value: Hashable>: View {
    let options: [Value]
    @Binding var selection: Value
    var width: CGFloat = 110
    var height: CGFloat = 44
    let label: (Value) -> String
    @Namespace private var pill

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.self) { option in
                let on = option == selection
                Button { withAnimation(.snappy(duration: 0.25)) { selection = option } } label: {
                    Text(label(option))
                        .font(.system(size: 14, weight: on ? .bold : .medium))
                        .foregroundStyle(on ? Theme.ink : Theme.ink2)
                        .frame(width: width, height: height - 6)
                        .background {
                            if on {
                                RoundedRectangle(cornerRadius: 13, style: .continuous)
                                    .fill(Theme.card)
                                    .shadow(color: .black.opacity(0.1), radius: 2, y: 1)
                                    .matchedGeometryEffect(id: "pill", in: pill)
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(3)
        .background(Theme.line, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

/// A bed's id on a coloured rounded square.
struct BedChip: View {
    let id: String
    let fill: Color
    let text: Color
    var size: CGFloat = 40

    var body: some View {
        Text(id)
            .font(.system(size: size * 0.36, weight: .bold, design: .rounded))
            .foregroundStyle(text)
            .frame(width: size, height: size)
            .background(fill, in: RoundedRectangle(cornerRadius: size * 0.3, style: .continuous))
    }
}

/// Primary green capsule button.
struct GreenButtonStyle: ButtonStyle {
    var full = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(.white)
            .padding(.horizontal, 18)
            .frame(maxWidth: full ? .infinity : nil, minHeight: 40)
            .background(Theme.green.opacity(configuration.isPressed ? 0.8 : 1), in: Capsule())
            .contentShape(Capsule())
    }
}

/// Height class as a small coloured capsule.
struct HeightBadge: View {
    let height: HeightClass?
    var body: some View {
        Text(height?.rawValue.capitalized ?? "Unknown")
            .font(.system(size: 12, weight: .semibold))
            .padding(.horizontal, 9).padding(.vertical, 3)
            .background(Theme.heightFill(height), in: Capsule())
            .foregroundStyle(Theme.heightText(height))
    }
}

// MARK: - The garden map

/// The beds drawn to scale in the bed frame (u to the right, v up), fitted to the space.
/// Each bed is a view so it can be clicked and read by VoiceOver.
struct GardenMap<Label: View>: View {
    let beds: [Bed]
    var selected: String?
    var inset: CGFloat = 12
    /// Area to fit instead of the beds' own extent (for maps that show the surroundings).
    var bounds: PlanBounds? = nil
    let fill: (Bed) -> Color
    var onTap: ((String) -> Void)?
    @ViewBuilder let label: (Bed, CGFloat) -> Label

    var body: some View {
        GeometryReader { geo in
            let frame = bounds.map { Frame(bounds: $0, size: geo.size, inset: inset) }
                ?? Frame(beds: beds, size: geo.size, inset: inset)
            ZStack(alignment: .topLeading) {
                ForEach(beds) { bed in
                    let rect = frame.rect(bed)
                    let isSelected = bed.id == selected
                    shape(bed)
                        .fill(fill(bed))
                        .overlay {
                            shape(bed).stroke(Theme.ink, lineWidth: isSelected ? 3 : 0)
                        }
                        .overlay { label(bed, frame.scale) }
                        .frame(width: rect.width, height: rect.height)
                        .shadow(color: .black.opacity(isSelected ? 0.18 : 0.05), radius: isSelected ? 6 : 1, y: 1)
                        .scaleEffect(isSelected ? 1.04 : 1)
                        .position(x: rect.midX, y: rect.midY)
                        .contentShape(shape(bed))
                        .onTapGesture { onTap?(bed.id) }
                        .accessibilityElement(children: .combine)
                        .accessibilityAddTraits(onTap == nil ? [] : .isButton)
                        .zIndex(isSelected ? 1 : 0)
                }
            }
            .animation(.snappy(duration: 0.3), value: selected)
        }
    }

    private func shape(_ bed: Bed) -> AnyShape {
        switch bed.shape {
        case .circle: AnyShape(Circle())
        case .rectangle: AnyShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        }
    }

    struct Frame {
        let scale: CGFloat
        let origin: CGPoint
        let minU: Double
        let maxV: Double

        init(bounds b: PlanBounds, size: CGSize, inset: CGFloat) {
            let spanU = max(b.maxU - b.minU, 0.1), spanV = max(b.maxV - b.minV, 0.1)
            let s = min((size.width - 2 * inset) / spanU, (size.height - 2 * inset) / spanV)
            scale = max(s, 1)
            origin = CGPoint(x: (size.width - spanU * scale) / 2, y: (size.height - spanV * scale) / 2)
            minU = b.minU
            maxV = b.maxV
        }

        init(beds: [Bed], size: CGSize, inset: CGFloat) {
            var minU = Double.infinity, maxU = -Double.infinity, minV = Double.infinity, maxV = -Double.infinity
            for bed in beds {
                let (w, l) = Frame.extent(bed)
                minU = min(minU, bed.u - w / 2); maxU = max(maxU, bed.u + w / 2)
                minV = min(minV, bed.v - l / 2); maxV = max(maxV, bed.v + l / 2)
            }
            if beds.isEmpty { minU = 0; maxU = 1; minV = 0; maxV = 1 }
            let spanU = max(maxU - minU, 0.1), spanV = max(maxV - minV, 0.1)
            let s = min((size.width - 2 * inset) / spanU, (size.height - 2 * inset) / spanV)
            scale = max(s, 1)
            origin = CGPoint(x: (size.width - spanU * scale) / 2, y: (size.height - spanV * scale) / 2)
            self.minU = minU
            self.maxV = maxV
        }

        /// Size across u (width on screen) and along v (height on screen), in metres.
        static func extent(_ bed: Bed) -> (Double, Double) {
            switch bed.shape {
            case let .rectangle(length, width): (width, length)
            case let .circle(diameter): (diameter, diameter)
            }
        }

        /// Screen point for a bed-frame position in metres.
        func point(u: Double, v: Double) -> CGPoint {
            CGPoint(x: origin.x + (u - minU) * scale, y: origin.y + (maxV - v) * scale)
        }

        func rect(_ bed: Bed) -> CGRect {
            let (w, l) = Frame.extent(bed)
            let x = origin.x + (bed.u - w / 2 - minU) * scale
            let y = origin.y + (maxV - (bed.v + l / 2)) * scale
            return CGRect(x: x, y: y, width: w * scale, height: l * scale)
        }
    }
}

/// A rectangle in the bed frame, metres.
struct PlanBounds: Equatable, Sendable {
    var minU: Double, maxU: Double, minV: Double, maxV: Double
}

extension Bed {
    /// Shorter side in metres, to decide whether a label fits.
    var minSide: Double {
        switch shape {
        case let .rectangle(length, width): min(length, width)
        case let .circle(diameter): diameter
        }
    }

    /// "2.43 × 1.35 m" or "Ø 1.20 m".
    var sizeText: String {
        switch shape {
        case let .rectangle(length, width): String(format: "%.2f × %.2f m", length, width)
        case let .circle(diameter): String(format: "Ø %.2f m", diameter)
        }
    }
}
