import AppKit
import GardenKit
import SwiftUI

/// Garden plan: the measured top-down plan (after site/plan.template.html), read-only.
/// Beds to scale with their sizes, the fences and paths, the surroundings from the height
/// model, and the LiDAR scan as an optional underlay. Clicking a bed selects it app-wide.
struct GardenPlanView: View {
    @Environment(GardenModel.self) private var model
    @AppStorage(AppSettings.unitsKey) private var units = LengthUnit.feet
    @AppStorage("gardenPlanScan") private var showScan = false
    @AppStorage("gardenPlanDimensions") private var showDimensions = true
    @State private var scan: NSImage?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                header
                VStack(spacing: 0) {
                    GardenPlanDrawing(units: units, showDimensions: showDimensions, scan: showScan ? scan : nil)
                        .padding(12)
                    Divider()
                    Text(PlanSite.method)
                        .font(.system(size: 12))
                        .foregroundStyle(Theme.ink2)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 20).padding(.vertical, 12)
                }
                .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
                .shadow(color: .black.opacity(0.06), radius: 1.5, y: 1)
                BedSchedule(units: units)
            }
            .padding(24)
            .frame(maxWidth: 1400)
            .frame(maxWidth: .infinity)
        }
        .toolbar {
            ToolbarItemGroup {
                Toggle(isOn: $showScan) {
                    Label("Scan underlay", systemImage: "square.3.layers.3d.down.right")
                }
                .disabled(scan == nil)
                .help(scan == nil ? "The scan image (docs/ortho_hi.webp or docs/ortho_uv.png) was not found" : "Show the LiDAR scan under the plan")
                Toggle(isOn: $showDimensions) {
                    Label("Dimensions", systemImage: "ruler")
                }
                .help("Show bed sizes and dimension lines")
            }
        }
        .task { scan = PlanScan.load(dataRoot: (model.repository as? FileRepository)?.root) }
    }

    private var header: some View {
        let beds = model.beds
        let area = beds.reduce(0) { $0 + $1.rimArea }
        let width = PlanSite.seFenceU - PlanSite.nwFenceU
        let depth = PlanSite.fenceV(PlanSite.seFenceU) - PlanSite.backFenceV
        return VStack(alignment: .leading, spacing: 4) {
            Text("Garden plan").font(.system(size: 26, weight: .bold)).foregroundStyle(Theme.ink)
            Text("\(beds.count) raised beds · \(units.planArea(area)) growing · \(units.planLength(width, rounded: true)) × \(units.planLength(depth, rounded: true)) inside the fence · drawn with the beds' long axis up (north-east)")
                .font(.system(size: 13))
                .foregroundStyle(Theme.ink2)
        }
    }
}

// MARK: - Drawing

struct GardenPlanDrawing: View {
    @Environment(GardenModel.self) private var model
    let units: LengthUnit
    let showDimensions: Bool
    let scan: NSImage?

    private let bounds = PlanSite.bounds
    private let inset: CGFloat = 8

    var body: some View {
        GeometryReader { geo in
            let frame = GardenMap<EmptyView>.Frame(bounds: bounds, size: geo.size, inset: inset)
            ZStack(alignment: .topLeading) {
                if let scan {
                    let e = PlanScan.extent
                    let a = frame.point(u: e.minU, v: e.maxV), b = frame.point(u: e.maxU, v: e.minV)
                    Image(nsImage: scan)
                        .resizable()
                        .frame(width: b.x - a.x, height: b.y - a.y)
                        .position(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
                        .accessibilityLabel("LiDAR scan of the garden")
                }
                PlanSurroundings(footprints: model.sunMap.footprints, frame: frame)
                    .opacity(scan == nil ? 1 : 0.45)
                siteLayer(frame)
                if showDimensions { dimensionLayer(frame) }
                PlanSurroundingLabels(footprints: model.sunMap.footprints, frame: frame, bounds: bounds, units: units, plated: scan != nil)
                siteLabels(frame)
                GardenMap(beds: model.beds, selected: model.selectedBed, inset: inset, bounds: bounds,
                          fill: { _ in scan == nil ? Theme.soil.opacity(0.32) : Theme.card.opacity(0.7) },
                          onTap: { id in withAnimation(.snappy) { model.selectedBed = id } }) { bed, scale in
                    bedLabel(bed, scale: scale)
                }
                PlanNorthArrow(up: model.site?.bedFrame.vBearingDegrees ?? 43)
                    .position(x: geo.size.width - 34, y: geo.size.height - 34)
                ScaleBar(units: units, scale: frame.scale)
                    .position(x: 16 + ScaleBar.width(units: units, scale: frame.scale) / 2 + 8, y: geo.size.height - 26)
            }
            .clipped()
        }
        .aspectRatio((bounds.maxU - bounds.minU) / (bounds.maxV - bounds.minV), contentMode: .fit)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Top-down plan of the raised-bed garden")
    }

    @ViewBuilder
    private func bedLabel(_ bed: Bed, scale: CGFloat) -> some View {
        let selected = bed.id == model.selectedBed
        VStack(spacing: 1) {
            Text(bed.id).font(.system(size: bed.minSide * scale > 34 ? 13 : 11, weight: .bold, design: .rounded))
            if showDimensions, bed.minSide * scale > 30 {
                ForEach(sizeLines(bed), id: \.self) { line in
                    Text(line).font(.system(size: 9, weight: .medium, design: .monospaced))
                        .lineLimit(1).minimumScaleFactor(0.6)
                }
            }
        }
        .foregroundStyle(selected ? Theme.ink : Theme.ink)
        .padding(.horizontal, 2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Bed \(bed.id), \(spoken(bed))")
    }

    private func sizeLines(_ bed: Bed) -> [String] {
        switch bed.shape {
        case let .rectangle(length, width): [units.planLength(length), "× " + units.planLength(width)]
        case let .circle(diameter): ["⌀ " + units.planLength(diameter)]
        }
    }

    private func spoken(_ bed: Bed) -> String {
        switch bed.shape {
        case let .rectangle(length, width): "\(units.planLength(length)) by \(units.planLength(width))"
        case let .circle(diameter): "round, \(units.planLength(diameter)) across"
        }
    }

    /// Fences, the brick path and the work area, as measured for plan.template.html.
    private func siteLayer(_ frame: GardenMap<EmptyView>.Frame) -> some View {
        Canvas { ctx, _ in
            func p(_ u: Double, _ v: Double) -> CGPoint { frame.point(u: u, v: v) }
            func rect(_ u0: Double, _ u1: Double, _ v0: Double, _ v1: Double) -> CGRect {
                let a = p(u0, v1), b = p(u1, v0)
                return CGRect(x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y)
            }
            var fence = Path()
            fence.addLines(PlanSite.fence.map { p($0.0, $0.1) })
            ctx.stroke(fence, with: .color(Theme.ink2), lineWidth: 1.3)
            // Fence posts every ~2.4 m along the north-east fence.
            let n = 10, du = (PlanSite.seFenceU - PlanSite.nwFenceU) / Double(n)
            for k in 0...n {
                let u = PlanSite.nwFenceU + Double(k) * du, c = p(u, PlanSite.fenceV(u))
                ctx.fill(Path(CGRect(x: c.x - 2, y: c.y - 2, width: 4, height: 4)), with: .color(Theme.ink2))
            }
            for k in 0..<4 {
                let v1 = -11.62 - 0.56 * Double(k)
                let r = Path(roundedRect: rect(-10.22, -9.58, v1 - 0.5, v1), cornerRadius: 1)
                ctx.fill(r, with: .color(Theme.line))
                ctx.stroke(r, with: .color(Theme.ink3), lineWidth: 0.6)
            }
            let work = Path(roundedRect: rect(6.4, 9.75, -17.55, -9.75), cornerRadius: 0.2 * frame.scale)
            ctx.stroke(work, with: .color(Theme.ink3), style: StrokeStyle(lineWidth: 0.9, dash: [4, 3]))
        }
        .accessibilityHidden(true)
    }

    /// Dimension lines as in plan.template.html, measured from beds.json.
    private func dimensionLayer(_ frame: GardenMap<EmptyView>.Frame) -> some View {
        let dims = PlanSite.dimensions(beds: model.beds)
        return ZStack(alignment: .topLeading) {
            Canvas { ctx, _ in
                for d in dims {
                    let dx = d.u2 - d.u1, dy = d.v2 - d.v1, len = max(hypot(dx, dy), 1e-6), nx = -dy / len, ny = dx / len
                    let a = (d.u1 + nx * d.offset, d.v1 + ny * d.offset), b = (d.u2 + nx * d.offset, d.v2 + ny * d.offset)
                    let pa = frame.point(u: a.0, v: a.1), pb = frame.point(u: b.0, v: b.1)
                    var ext = Path()
                    ext.move(to: frame.point(u: d.u1, v: d.v1)); ext.addLine(to: pa)
                    ext.move(to: frame.point(u: d.u2, v: d.v2)); ext.addLine(to: pb)
                    ctx.stroke(ext, with: .color(Theme.ink2), style: StrokeStyle(lineWidth: 0.9, dash: [2, 2]))
                    var line = Path()
                    line.move(to: pa); line.addLine(to: pb)
                    ctx.stroke(line, with: .color(Theme.ink2), lineWidth: 0.9)
                    var ticks = Path()
                    for e in [a, b] {
                        let t = 0.18
                        ticks.move(to: frame.point(u: e.0 - t * dx / len - t * nx, v: e.1 - t * dy / len - t * ny))
                        ticks.addLine(to: frame.point(u: e.0 + t * dx / len + t * nx, v: e.1 + t * dy / len + t * ny))
                    }
                    ctx.stroke(ticks, with: .color(Theme.ink2), lineWidth: 1.2)
                }
            }
            ForEach(dims) { d in
                let dx = d.u2 - d.u1, dy = d.v2 - d.v1, len = max(hypot(dx, dy), 1e-6), nx = -dy / len, ny = dx / len
                let sg: Double = d.offset < 0 ? -1 : 1, gap = 0.42
                let pt = frame.point(u: (d.u1 + d.u2) / 2 + nx * d.offset + sg * nx * gap + dx / len * d.labelAlong,
                                     v: (d.v1 + d.v2) / 2 + ny * d.offset + sg * ny * gap + dy / len * d.labelAlong)
                Text(d.label(units))
                    .font(.system(size: 10, weight: .medium, design: .monospaced))
                    .foregroundStyle(Theme.ink)
                    .padding(.horizontal, 3)
                    .background(Theme.card.opacity(0.85), in: RoundedRectangle(cornerRadius: 3))
                    .fixedSize()
                    .position(pt)
            }
        }
        .accessibilityHidden(true)
    }

    private func siteLabels(_ frame: GardenMap<EmptyView>.Frame) -> some View {
        ZStack(alignment: .topLeading) {
            ForEach(PlanSite.labels, id: \.text) { l in
                Text(l.text)
                    .font(.system(size: 10, weight: .medium))
                    .italic(l.context)
                    .foregroundStyle(l.context ? Theme.ink3 : Theme.ink2)
                    .fixedSize()
                    .labelPlate(scan != nil)
                    .position(frame.point(u: l.u, v: l.v))
            }
        }
        .accessibilityHidden(true)
    }
}

/// A four-segment scale bar: 20 ft, or 6 m.
struct ScaleBar: View {
    let units: LengthUnit
    let scale: CGFloat

    static func segment(_ units: LengthUnit) -> Double { units == .feet ? 5 * 0.3048 : 1.5 }
    static func width(units: LengthUnit, scale: CGFloat) -> CGFloat { 4 * segment(units) * scale }

    var body: some View {
        let seg = Self.segment(units) * scale
        VStack(alignment: .leading, spacing: 2) {
            HStack(spacing: 0) {
                ForEach(0..<4, id: \.self) { i in
                    Rectangle().fill(i.isMultiple(of: 2) ? Theme.ink : Theme.card).frame(width: seg, height: 5)
                }
            }
            .overlay(Rectangle().stroke(Theme.ink, lineWidth: 1))
            ZStack(alignment: .topLeading) {
                ForEach([0, 2, 4], id: \.self) { i in
                    Text(tick(i)).font(.system(size: 9, design: .monospaced)).foregroundStyle(Theme.ink2)
                        .fixedSize()
                        .position(x: Double(i) * seg, y: 6)
                }
            }
            .frame(width: 4 * seg, height: 12)
        }
        .padding(.horizontal, 8).padding(.vertical, 5)
        .background(Theme.card.opacity(0.85), in: RoundedRectangle(cornerRadius: 6))
        .accessibilityElement()
        .accessibilityLabel(units == .feet ? "Scale bar, 20 feet" : "Scale bar, 6 metres")
    }

    private func tick(_ i: Int) -> String {
        switch units {
        case .feet: i == 4 ? "20 ft" : "\(i * 5)"
        case .metres: i == 4 ? "6 m" : String(format: "%g", Double(i) * 1.5)
        }
    }
}

// MARK: - Bed schedule

/// The bed list from the plan's schedule: size and area in the chosen units. Selecting a
/// row selects the bed app-wide.
struct BedSchedule: View {
    @Environment(GardenModel.self) private var model
    let units: LengthUnit

    var body: some View {
        let beds = model.beds
        VStack(alignment: .leading, spacing: 12) {
            Text("Bed schedule").font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.ink)
            Table(beds, selection: Binding(get: { model.selectedBed }, set: { id in withAnimation(.snappy) { model.selectedBed = id } })) {
                TableColumn("Bed") { Text($0.id).font(.body.weight(.semibold)) }
                    .width(min: 50, ideal: 60)
                TableColumn("Row") { Text(PlanSite.rowName($0)) }
                TableColumn("Outside size") { bed in
                    Text(size(bed)).monospacedDigit()
                }
                TableColumn("Area") { bed in
                    Text(units.planArea(bed.rimArea)).monospacedDigit()
                }
            }
            .tableStyle(.inset(alternatesRowBackgrounds: true))
            .frame(height: CGFloat(beds.count) * 24 + 34)
            HStack {
                Text("Total").font(.body.weight(.semibold))
                Spacer()
                Text(units.planArea(beds.reduce(0) { $0 + $1.rimArea })).monospacedDigit()
            }
            .padding(.horizontal, 8)
            .foregroundStyle(Theme.ink)
        }
        .card()
    }

    private func size(_ bed: Bed) -> String {
        switch bed.shape {
        case let .rectangle(length, width): "\(units.planLength(length)) × \(units.planLength(width))"
        case let .circle(diameter): "⌀ \(units.planLength(diameter))"
        }
    }
}

// MARK: - Site geometry

/// The parts of plan.template.html that are not in the data files: fences, the brick path,
/// the work area and the dimension lines, in the bed frame (metres).
enum PlanSite {
    /// The drawn area: the scan's extent plus room for the arborvitae row to the east.
    static let bounds = PlanBounds(minU: -22, maxU: 14.5, minV: -20.2, maxV: -3.6)

    static func hedgeV(_ u: Double) -> Double { -8.75 - 0.0409 * u }
    /// The wire fence just inside the holly hedge.
    static func fenceV(_ u: Double) -> Double { hedgeV(u) - 0.35 }
    static let backFenceV = -17.85, seFenceU = 10.0, nwFenceU = -14.35

    static var fence: [(Double, Double)] {
        [(nwFenceU, -13.40), (nwFenceU, fenceV(nwFenceU)), (seFenceU, fenceV(seFenceU)), (seFenceU, backFenceV),
         (-14.25, backFenceV), (-14.25, -16.60)]
    }

    struct Label { let u: Double, v: Double, text: String; var context = false }

    static let labels: [Label] = [
        Label(u: -9.9, v: -15.45, text: "Greenhouse"),
        Label(u: -0.3, v: -7.6, text: "Holly hedge"),
        Label(u: 8.05, v: -16.6, text: "Work area"),
        Label(u: -1.6, v: -5.2, text: "Lawn · house to the north-east", context: true),
        Label(u: -12.65, v: -5.5, text: "Shrub beds", context: true),
    ]

    static let method = "Measured from a LiDAR scan and turned to true north by matching the arborvitae row to aerial imagery (within 1°). Bed sizes are outside rim dimensions, accurate to about ±4 in. Trees and buildings outside the scan are placed from the aerial photo and are approximate."

    struct Dimension: Identifiable {
        let id: Int
        let u1: Double, v1: Double, u2: Double, v2: Double
        /// Perpendicular offset of the dimension line, metres.
        let offset: Double
        let length: Double
        var suffix = ""
        /// Moves the label along the line from its midpoint, metres.
        var labelAlong = 0.0
        func label(_ units: LengthUnit) -> String { units.planLength(length) + suffix }
    }

    /// The template's dimension lines: fence to fence, the south-east fence, bed A2's width
    /// and length, the aisle between A3 and A4, and the path between the rows.
    static func dimensions(beds: [Bed]) -> [Dimension] {
        var out = [
            Dimension(id: 0, u1: nwFenceU, v1: backFenceV, u2: seFenceU, v2: backFenceV, offset: -0.95,
                      length: seFenceU - nwFenceU, suffix: " fence to fence"),
            Dimension(id: 1, u1: seFenceU, v1: backFenceV, u2: seFenceU, v2: fenceV(seFenceU), offset: -0.75,
                      length: fenceV(seFenceU) - backFenceV),
        ]
        func rect(_ id: String) -> (u: Double, v: Double, l: Double, w: Double)? {
            guard let b = beds.first(where: { $0.id == id }), case let .rectangle(l, w) = b.shape else { return nil }
            return (b.u, b.v, l, w)
        }
        if let a2 = rect("A2") {
            out.append(Dimension(id: 2, u1: a2.u - a2.w / 2, v1: a2.v + a2.l / 2, u2: a2.u + a2.w / 2, v2: a2.v + a2.l / 2,
                                 offset: 0.55, length: a2.w))
            out.append(Dimension(id: 3, u1: a2.u - a2.w / 2, v1: a2.v - a2.l / 2, u2: a2.u - a2.w / 2, v2: a2.v + a2.l / 2,
                                 offset: 0.3, length: a2.l, labelAlong: -0.75))  // clear of bed R's label
        }
        if let a3 = rect("A3"), let a4 = rect("A4") {
            let u1 = a3.u + a3.w / 2, u2 = a4.u - a4.w / 2, v = a3.v + a3.l / 2
            out.append(Dimension(id: 4, u1: u1, v1: v, u2: u2, v2: v, offset: 0.55, length: u2 - u1))
        }
        if let a3 = rect("A3"), let b3 = rect("B3") {
            let u = b3.u + b3.w / 2 + 0.15, v1 = a3.v - a3.l / 2, v2 = b3.v + b3.l / 2
            out.append(Dimension(id: 5, u1: u, v1: v1, u2: u, v2: v2, offset: -0.01, length: v1 - v2))
        }
        return out
    }

    static func rowName(_ bed: Bed) -> String {
        switch bed.id.first {
        case "A": "Hedge row"
        case "B": "Back row"
        default: if case .circle = bed.shape { "Hedge row · round" } else { "" }
        }
    }
}

/// The scan rendered from above in the bed frame, u to the right and v up, over `extent`
/// (the same placement as plan.template.html). Prefers docs/ortho_hi.webp (7200 × 3200,
/// 200 px/m, rendered from the original Polycam GLB by scripts/scan/ortho.py) and falls
/// back to the older 1080 × 480 docs/ortho_uv.png. Read from the checkout, beside the data
/// folder; not bundled.
enum PlanScan {
    static let extent = PlanBounds(minU: -22, maxU: 14, minV: -20, maxV: -4)

    static func load(dataRoot: URL?) -> NSImage? {
        // #filePath is app/Sources/GardenMac/GardenPlanView.swift; the repo root is four levels up.
        let checkout = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let roots = [dataRoot?.deletingLastPathComponent(), checkout].compactMap { $0 }
        for root in roots {
            for name in ["docs/ortho_hi.webp", "docs/ortho_uv.png"] {
                if let image = NSImage(contentsOf: root.appending(path: name)) { return image }
            }
        }
        return nil
    }
}

// MARK: - Formatting

extension LengthUnit {
    /// "7′ 11″" or "2.43 m"; `rounded` gives whole feet or one decimal of a metre.
    func planLength(_ metres: Double, rounded: Bool = false) -> String {
        switch self {
        case .feet:
            if rounded { return "\(Int((metres * 3.28084).rounded())) ft" }
            let inches = Int((metres / 0.0254).rounded())
            return "\(inches / 12)′ \(inches % 12)″"
        case .metres:
            return rounded ? String(format: "%.1f m", metres) : String(format: "%.2f m", metres)
        }
    }

    /// "31 ft²" or "2.9 m²".
    func planArea(_ squareMetres: Double) -> String {
        switch self {
        case .feet: "\(Int((squareMetres * 10.7639).rounded())) ft²"
        case .metres: String(format: "%.1f m²", squareMetres)
        }
    }
}

extension Bed {
    /// Area inside the outside rim dimensions (square metres); the round bed as a circle.
    var rimArea: Double {
        switch shape {
        case let .rectangle(length, width): length * width
        case let .circle(diameter): Double.pi * diameter * diameter / 4
        }
    }
}
