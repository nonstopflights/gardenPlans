import GardenKit
import simd
import SwiftUI

// Layers shared by the Sun map's plan card and the Garden plan, drawn in the bed frame
// through `GardenMap.Frame` (u to the right, v up).

/// Trees, buildings and hedges from the height model (dsm.json): buildings and glass as
/// outlines, evergreen hedges as rows of circles, tree canopy as a soft fill.
struct PlanSurroundings: View {
    let footprints: [HeightModel.Footprint]
    let frame: GardenMap<EmptyView>.Frame
    /// Size of one height-model cell, metres.
    var cellSize = SunMapModel.fieldResolution

    var body: some View {
        Canvas { ctx, _ in
            let s = frame.scale, cell = cellSize * s
            for p in footprints {
                switch p.group.kind {
                case .solid, .glass:
                    let a = frame.point(u: p.minU, v: p.maxV), b = frame.point(u: p.maxU, v: p.minV)
                    let rect = CGRect(x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y)
                    ctx.fill(Path(rect), with: .color(p.group.kind == .glass ? Theme.greenSoft.opacity(0.6) : Theme.card))
                    ctx.stroke(Path(rect), with: .color(Theme.ink3), lineWidth: 1)
                case .evergreen where p.maxU - p.minU < 1.5 || p.maxV - p.minV < 1.5:
                    // A hedge or border row: one circle every ~1.3 m along it.
                    var placed: [SIMD2<Double>] = []
                    for c in p.cells.sorted(by: { $0.x + $0.y < $1.x + $1.y }) where !placed.contains(where: { simd_distance($0, c) < 1.3 }) {
                        placed.append(c)
                    }
                    for c in placed {
                        let pt = frame.point(u: c.x, v: c.y), r = 0.55 * s
                        let circle = Path(ellipseIn: CGRect(x: pt.x - r, y: pt.y - r, width: 2 * r, height: 2 * r))
                        ctx.fill(circle, with: .color(Theme.greenSoft))
                        ctx.stroke(circle, with: .color(Theme.green.opacity(0.5)), lineWidth: 1)
                    }
                default:
                    var path = Path()
                    for c in p.cells {
                        let pt = frame.point(u: c.x, v: c.y)
                        path.addRect(CGRect(x: pt.x - cell / 2, y: pt.y - cell / 2, width: cell + 0.5, height: cell + 0.5))
                    }
                    ctx.fill(path, with: .color(Theme.ink3.opacity(p.group.kind == .evergreen ? 0.16 : 0.1)))
                }
            }
        }
        .accessibilityHidden(true)
    }
}

/// Names of the big surroundings (trees and buildings, not hedges, shrubs or bins), with
/// their height in the chosen units.
struct PlanSurroundingLabels: View {
    let footprints: [HeightModel.Footprint]
    let frame: GardenMap<EmptyView>.Frame
    let bounds: PlanBounds
    let units: LengthUnit
    /// Draws each label on a small card plate, for legibility over the scan image.
    var plated = false

    var body: some View {
        GeometryReader { geo in
            ForEach(footprints.filter { $0.group.top >= 2.5 && $0.maxU - $0.minU >= 2 }) { p in
                let solid = p.group.kind == .solid || p.group.kind == .glass
                let u = min(max((p.minU + p.maxU) / 2, bounds.minU + 2), bounds.maxU - 2)
                let v = solid ? (p.minV + p.maxV) / 2 : min(max(p.maxV, bounds.minV + 0.6), bounds.maxV - 0.6)
                let pt = frame.point(u: u, v: v)
                Text(solid && p.maxU - p.minU < 6 ? p.group.name : "\(p.group.name) · \(units.format(metres: p.group.top))")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(Theme.ink2)
                    .lineLimit(1)
                    .fixedSize()
                    .labelPlate(plated)
                    .position(x: min(max(pt.x, 70), geo.size.width - 70), y: pt.y)
            }
        }
        .accessibilityHidden(true)
    }
}

/// North for a plan whose "up" has bearing `up` degrees.
struct PlanNorthArrow: View {
    let up: Double

    var body: some View {
        VStack(spacing: 0) {
            Text("N").font(.system(size: 9, weight: .bold)).foregroundStyle(Color(hex: 0xE11D48))
            Image(systemName: "location.north.fill").font(.system(size: 16)).foregroundStyle(Theme.ink)
        }
        .rotationEffect(.degrees(-up))
        .frame(width: 48, height: 48)
        .background(Theme.card, in: Circle())
        .overlay(Circle().stroke(Theme.line))
        .accessibilityElement()
        .accessibilityLabel("North is \(Int(up)) degrees left of up")
    }
}

extension View {
    /// A small rounded card behind a map label, so it stays readable over the scan.
    @ViewBuilder func labelPlate(_ on: Bool) -> some View {
        if on {
            self.padding(.horizontal, 5).padding(.vertical, 1.5)
                .background(Theme.card.opacity(0.88), in: RoundedRectangle(cornerRadius: 4, style: .continuous))
        } else {
            self
        }
    }
}
