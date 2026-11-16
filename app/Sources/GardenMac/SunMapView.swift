import GardenKit
import SwiftUI
import UniformTypeIdentifiers
import simd

/// Sun map (docs/sun-map-build-brief.md): direct sun per bed from the LiDAR scan, as stat
/// tiles, the plan with its surroundings and a heat field, a time strip, the season grid,
/// and an inspector for the selected bed.
struct SunMapView: View {
    @Environment(GardenModel.self) private var model
    @FocusState private var focused: Bool
    @State private var exporting = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                SunMapHeader()
                SunTiles()
                HStack(alignment: .top, spacing: 20) {
                    VStack(spacing: 20) {
                        SunPlanCard()
                        SeasonGridCard(exporting: $exporting)
                    }
                    .frame(minWidth: 560)
                    // The inspector column; S2 moves this into `.inspector`.
                    SunMapInspector()
                        .frame(width: 320)
                }
            }
            .padding(.horizontal, 28)
            .padding(.top, 32)
            .padding(.bottom, 28)
        }
        .background(Theme.background)
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onKeyPress(.leftArrow) { moveBed(-1) }
        .onKeyPress(.rightArrow) { moveBed(1) }
        .onKeyPress(.upArrow) { moveMonth(-1) }
        .onKeyPress(.downArrow) { moveMonth(1) }
        .onKeyPress(.space) { model.togglePlay(); return .handled }
        .onAppear {
            focused = true
            WindowSnapshot.runIfRequested()
        }
        .background {
            // Month commands until S2 adds the Garden menu.
            Button("") { _ = moveMonth(-1) }.keyboardShortcut("[", modifiers: .command).hidden()
            Button("") { _ = moveMonth(1) }.keyboardShortcut("]", modifiers: .command).hidden()
            Button("") { exporting = true }.keyboardShortcut("e", modifiers: .command).hidden()
        }
        .fileExporter(isPresented: $exporting, document: CSVDocument(text: model.garden?.sunHoursCSV() ?? ""),
                      contentType: .commaSeparatedText, defaultFilename: "sun-hours-\(model.date.year).csv") { _ in }
        .task(id: model.date) { model.sunMap.requestDay(model.date) }
    }

    private func moveBed(_ step: Int) -> KeyPress.Result {
        let ids = model.garden?.bedsInPlanOrder.map(\.id) ?? []
        guard !ids.isEmpty else { return .ignored }
        let i = model.selectedBed.flatMap { ids.firstIndex(of: $0) } ?? 0
        withAnimation(.snappy) { model.selectedBed = ids[(i + step + ids.count) % ids.count] }
        return .handled
    }

    private func moveMonth(_ step: Int) -> KeyPress.Result {
        let count = model.garden?.months.count ?? 0
        let next = model.monthIndex + step
        guard next >= 0, next < count else { return .ignored }
        withAnimation(.easeInOut(duration: 0.35)) { model.monthIndex = next }
        return .handled
    }
}

// MARK: - Shared helpers

enum SunFormat {
    /// "6:13 AM" for local clock hours.
    static func clock(_ hours: Double) -> String {
        let minutes = Int((hours * 60).rounded())
        let date = Calendar.current.date(from: DateComponents(year: 2026, month: 6, day: 15, hour: minutes / 60, minute: minutes % 60)) ?? .now
        return date.formatted(date: .omitted, time: .shortened)
    }

    /// "5a", "1p", "9:30p".
    static func tick(_ hours: Double) -> String {
        let h = Int(hours), m = Int(((hours - Double(h)) * 60).rounded())
        let h12 = h % 12 == 0 ? 12 : h % 12, suffix = h < 12 ? "a" : "p"
        return m == 0 ? "\(h12)\(suffix)" : "\(h12):\(String(format: "%02d", m))\(suffix)"
    }

    static func hours(_ h: Double) -> String { String(format: "%.1f", h) }

    /// "39.93° N · 76.28° W · Eastern time"
    static func place(_ site: SiteInfo) -> String {
        let lat = String(format: "%.2f° %@", abs(site.latitude), site.latitude >= 0 ? "N" : "S")
        let lon = String(format: "%.2f° %@", abs(site.longitude), site.longitude >= 0 ? "E" : "W")
        var zone = TimeZone(identifier: site.timeZone)?.localizedName(for: .generic, locale: .current) ?? site.timeZone
        zone = zone.replacingOccurrences(of: " Time", with: " time")
        return "\(lat) · \(lon) · \(zone)"
    }
}

extension GardenModel {
    func togglePlay() {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else { isPlaying = false; return }
        isPlaying.toggle()
        if isPlaying {
            sunMode = .atTime
            if clock >= SunTimeStrip.range.upperBound { clock = SunTimeStrip.range.lowerBound }
        }
    }
}

struct CSVDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.commaSeparatedText] }
    var text: String

    init(text: String) { self.text = text }
    init(configuration: ReadConfiguration) throws {
        text = configuration.file.regularFileContents.flatMap { String(data: $0, encoding: .utf8) } ?? ""
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: Data(text.utf8))
    }
}

// MARK: - Header

struct SunMapHeader: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        @Bindable var model = model
        HStack(alignment: .bottom, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                if let site = model.site {
                    Text(SunFormat.place(site))
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(Theme.ink2)
                }
                Text("Sun map")
                    .font(.system(size: 30, weight: .bold))
                    .tracking(-0.4)
                    .foregroundStyle(Theme.ink)
                Text("Direct sun per bed, from your LiDAR scan")
                    .font(.system(size: 14))
                    .foregroundStyle(Theme.ink2)
            }
            Spacer(minLength: 16)
            Picker("Month", selection: Binding(get: { model.monthIndex }, set: { i in
                withAnimation(.easeInOut(duration: 0.35)) { model.monthIndex = i }
            })) {
                ForEach(Array((model.garden?.months ?? []).enumerated()), id: \.offset) { i, m in
                    Text(Theme.shortMonth(m)).tag(i)
                }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .fixedSize()
            DatePicker("Date", selection: Binding(get: { model.date.date }, set: { model.setDate(SunDate($0)) }),
                       in: range, displayedComponents: .date)
                .datePickerStyle(.compact)
                .labelsHidden()
                .fixedSize()
            Button { model.section = .walk } label: {
                Label("3D view", systemImage: "cube.fill")
                    .font(.system(size: 13, weight: .semibold))
                    .padding(.horizontal, 14)
                    .frame(height: 30)
                    .foregroundStyle(Theme.background)
                    .background(Theme.ink, in: Capsule())
            }
            .buttonStyle(.plain)
            .help("Open the walkthrough")
        }
    }

    /// March 1 to October 31 of the shown year.
    private var range: ClosedRange<Date> {
        let y = model.date.year, months = model.garden?.months ?? [3, 10]
        let first = SunDate(year: y, month: months.first ?? 3, day: 1).date
        let lastMonth = months.last ?? 10
        let days = Calendar.current.range(of: .day, in: .month, for: SunDate(year: y, month: lastMonth, day: 1).date)?.count ?? 31
        return first...SunDate(year: y, month: lastMonth, day: days).date
    }
}

// MARK: - Tiles

struct SunTiles: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        let hours = model.sunHoursByBed
        let sunniest = SunRanking.sunniest(hours), shadiest = SunRanking.shadiest(hours)
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(minimum: 180), spacing: 16), count: 4), spacing: 16) {
            SunTile(title: "Beds in full sun", symbol: "sun.max.fill", tint: Theme.sun,
                    value: "\(SunRanking.fullSunCount(hours))", unit: "/ \(hours.count)",
                    caption: "\(Int(SunScale.fullSunHours))+ hours of direct sun")
            pickTile("Sunniest bed", symbol: "chart.line.uptrend.xyaxis", tint: Color(hex: 0xE11D48), pick: sunniest)
            pickTile("Shadiest bed", symbol: "cloud.sun.fill", tint: Color(hex: 0x7C83F0), pick: shadiest)
            if let day = model.sunDay {
                SunTile(title: "Daylight", symbol: "clock", tint: Theme.ink2,
                        value: SunFormat.hours(day.length), unit: "h",
                        caption: "↑ \(SunFormat.clock(day.sunrise)) · ↓ \(SunFormat.clock(day.sunset))")
            }
        }
    }

    @ViewBuilder
    private func pickTile(_ title: String, symbol: String, tint: Color, pick: SunRanking.Pick?) -> some View {
        if let pick {
            let id = pick.ids.joined(separator: ", ")
            Button { withAnimation(.snappy) { model.selectedBed = pick.ids.first } } label: {
                SunTile(title: title, symbol: symbol, tint: tint, value: id, unit: "\(SunFormat.hours(pick.hours)) h",
                        caption: caption(pick.ids.first ?? ""))
            }
            .buttonStyle(.plain)
            .accessibilityHint("Selects the bed")
        }
    }

    /// "Most light 10–12" from the bed's largest time-of-day bin this month.
    private func caption(_ bed: String) -> String {
        guard let tod = model.garden?.sunByTimeOfDay[bed]?[model.month], tod.bins.count == SunByTimeOfDay.windows.count
        else { return "" }
        var window = SunByTimeOfDay.windows[tod.brightestWindow]
        if window.hasPrefix("Before") || window.hasPrefix("After") { window = window.prefix(1).lowercased() + window.dropFirst() }
        return "Most light \(window)"
    }
}

struct SunTile: View {
    let title: String
    let symbol: String
    let tint: Color
    let value: String
    let unit: String
    let caption: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title).font(.system(size: 13)).foregroundStyle(Theme.ink2)
                Spacer()
                Image(systemName: symbol).foregroundStyle(tint).imageScale(.small)
            }
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(value).font(Theme.number(28)).monospacedDigit().foregroundStyle(Theme.ink)
                    .contentTransition(.numericText())
                Text(unit).font(.system(size: 15, design: .monospaced)).foregroundStyle(Theme.ink2)
                    .contentTransition(.numericText())
            }
            Text(caption).font(.system(size: 13)).foregroundStyle(Theme.ink2).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(padding: 18)
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Plan card

struct SunPlanCard: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        @Bindable var model = model
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("\(Theme.monthName(model.month)) sun on the plan")
                        .font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.ink)
                    Text("\(model.sunMode == .daily ? "Daily total" : "At \(SunFormat.clock(model.clock))") · up is north-east, morning sun from the right")
                        .font(.system(size: 13)).foregroundStyle(Theme.ink2)
                }
                Spacer()
                Picker("Show", selection: $model.sunMode) {
                    ForEach(SunMode.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .fixedSize()
            }
            .padding(20)

            SunPlan()
                .frame(height: 440)
                .padding(.horizontal, 12)

            Divider().padding(.top, 8)
            SunTimeStrip()
                .padding(.horizontal, 20).padding(.vertical, 14)
            Divider()
            SunPlanLegend()
                .padding(.horizontal, 20).padding(.vertical, 12)
        }
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .shadow(color: .black.opacity(0.06), radius: 1.5, y: 1)
    }
}

/// The beds over their surroundings and the sun field, in the bed frame.
struct SunPlan: View {
    @Environment(GardenModel.self) private var model
    private let bounds = SunMapModel.planBounds
    private let inset: CGFloat = 8

    var body: some View {
        let moment = model.sunMode == .atTime ? model.sunMap.moment(model.date, clock: model.clock) : nil
        let day = model.sunMap.day(model.date)
        GeometryReader { geo in
            let frame = GardenMap<EmptyView>.Frame(bounds: bounds, size: geo.size, inset: inset)
            ZStack(alignment: .topLeading) {
                surroundings(frame)
                fieldLayer(frame, field: model.sunMode == .atTime ? moment?.field : day?.field, atTime: model.sunMode == .atTime)
                    .animation(.easeInOut(duration: 0.35), value: model.date)
                labels(frame)
                GardenMap(beds: model.beds, selected: model.selectedBed, inset: inset, bounds: bounds,
                          fill: { fill($0, moment: moment) },
                          onTap: { id in withAnimation(.snappy) { model.selectedBed = id } }) { bed, scale in
                    bedLabel(bed, scale: scale, moment: moment)
                }
                northArrow
                    .position(x: geo.size.width - 34, y: 34)
            }
            .clipped()
        }
        .task(id: model.sunMode == .atTime ? "\(model.date.hashValue)-\(model.clock)" : "daily") {
            if model.sunMode == .atTime { model.sunMap.requestMoment(model.date, clock: model.clock) }
        }
    }

    private func hours(_ bed: Bed) -> Double { model.sunHours(bed.id) ?? 0 }

    private func fill(_ bed: Bed, moment: SunMapModel.Moment?) -> Color {
        guard model.sunMode == .atTime else { return Theme.sunFill(hours(bed)) }
        guard let share = moment?.bedShare[bed.id] else { return Theme.line }
        return share >= 0.5 ? Theme.sunLit : Theme.sunShaded
    }

    @ViewBuilder
    private func bedLabel(_ bed: Bed, scale: CGFloat, moment: SunMapModel.Moment?) -> some View {
        let h = hours(bed)
        let atTime = model.sunMode == .atTime
        let share = moment?.bedShare[bed.id]
        let text: Color = atTime ? ((share ?? 0) >= 0.5 ? Theme.darkInk : .white) : Theme.sunText(h)
        let detail = atTime ? share.map { "\(Int(($0 * 100).rounded()))%" } ?? "" : "\(SunFormat.hours(h)) h"
        VStack(spacing: 1) {
            Text(bed.id).font(.system(size: bed.minSide * scale > 34 ? 13 : 11, weight: .bold, design: .rounded))
            if bed.minSide * scale > 20 {
                Text(detail).font(.system(size: bed.minSide * scale > 34 ? 10 : 8, weight: .medium, design: .monospaced)).lineLimit(1).minimumScaleFactor(0.6)
                    .contentTransition(.numericText())
            }
        }
        .foregroundStyle(text)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(atTime
            ? "Bed \(bed.id), \(SunFormat.clock(model.clock)), \((share ?? 0) >= 0.5 ? "in sun" : "in shade")"
            : "Bed \(bed.id), \(Theme.monthName(model.month)), \(SunFormat.hours(h)) hours")
    }

    /// Trees, buildings and hedges from the height model: buildings and glass as outlines,
    /// evergreen hedges as rows of circles, tree canopy as a soft fill.
    private func surroundings(_ frame: GardenMap<EmptyView>.Frame) -> some View {
        let prints = model.sunMap.footprints
        return Canvas { ctx, _ in
            let s = frame.scale, cell = SunMapModel.fieldResolution * s
            for p in prints {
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

    private func labels(_ frame: GardenMap<EmptyView>.Frame) -> some View {
        GeometryReader { geo in
            // Name the big things only: trees and buildings, not hedges, shrubs or bins.
            ForEach(model.sunMap.footprints.filter { $0.group.top >= 2.5 && $0.maxU - $0.minU >= 2 }) { p in
                let solid = p.group.kind == .solid || p.group.kind == .glass
                let u = min(max((p.minU + p.maxU) / 2, bounds.minU + 2), bounds.maxU - 2)
                let v = solid ? (p.minV + p.maxV) / 2 : min(max(p.maxV, bounds.minV + 0.6), bounds.maxV - 0.6)
                let pt = frame.point(u: u, v: v)
                Text(solid && p.maxU - p.minU < 6 ? p.group.name : "\(p.group.name) · \(Int((p.group.top * 3.28084).rounded())) ft")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(Theme.ink2)
                    .lineLimit(1)
                    .fixedSize()
                    .position(x: min(max(pt.x, 70), geo.size.width - 70), y: pt.y)
            }
        }
        .accessibilityHidden(true)
    }

    private func fieldLayer(_ frame: GardenMap<EmptyView>.Frame, field: SunField?, atTime: Bool) -> some View {
        Canvas { ctx, _ in
            guard let field else { return }
            let cell = field.res * frame.scale
            for row in 0..<field.rows {
                for col in 0..<field.cols {
                    let value = field.value(col: col, row: row)
                    let pt = frame.point(u: field.minU + Double(col) * field.res, v: field.maxV - Double(row) * field.res)
                    let rect = CGRect(x: pt.x, y: pt.y, width: cell + 0.5, height: cell + 0.5)
                    let color: Color = atTime ? (value >= 0.5 ? Theme.sunLit : Theme.sunShaded) : Theme.sunFill(value)
                    ctx.fill(Path(rect), with: .color(color))
                }
            }
        }
        .blur(radius: 5)
        .opacity(field == nil ? 0 : (atTime ? 0.35 : 0.45))
        .animation(.easeInOut(duration: 0.35), value: field == nil)
        .accessibilityHidden(true)
    }

    private var northArrow: some View {
        let up = model.site?.bedFrame.vBearingDegrees ?? 43
        return VStack(spacing: 0) {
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

extension Theme {
    /// "At a time" colours: in sun and in shade.
    static let sunLit = Color(hex: 0xFBBF24)
    static let sunShaded = Color(hex: 0x312E81)
}

// MARK: - Time strip

struct SunTimeStrip: View {
    @Environment(GardenModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    static let range = 5.0...21.5
    private let ticks: [Double] = [5, 8, 11, 14, 17, 20, 21.5]

    var body: some View {
        @Bindable var model = model
        HStack(spacing: 18) {
            Button { model.togglePlay() } label: {
                Image(systemName: model.isPlaying ? "pause.fill" : "play.fill")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(Theme.background)
                    .frame(width: 44, height: 44)
                    .background(Theme.ink, in: Circle())
            }
            .buttonStyle(.plain)
            .disabled(reduceMotion)
            .help(reduceMotion ? "Play is off while Reduce Motion is on" : "Play the day (Space)")
            .accessibilityLabel(model.isPlaying ? "Pause" : "Play the day")

            SunArc(clock: model.clock, day: model.sunDay)
                .frame(width: 110, height: 44)

            VStack(alignment: .leading, spacing: 2) {
                Text(model.sunMode == .daily ? "Daily total" : SunFormat.clock(model.clock))
                    .font(.system(size: 20, weight: .semibold, design: .monospaced))
                    .foregroundStyle(Theme.ink)
                    .contentTransition(.numericText())
                Text(subtitle).font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            .frame(width: 190, alignment: .leading)

            VStack(spacing: 4) {
                Slider(value: Binding(get: { model.clock }, set: { model.clock = $0; model.sunMode = .atTime }),
                       in: Self.range, step: 5.0 / 60)
                    .tint(Theme.sun)
                    .accessibilityLabel("Time of day")
                    .accessibilityValue(SunFormat.clock(model.clock))
                GeometryReader { geo in
                    ForEach(ticks, id: \.self) { t in
                        Text(SunFormat.tick(t))
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(Theme.ink3)
                            .fixedSize()
                            .position(x: 10 + (geo.size.width - 20) * (t - Self.range.lowerBound) / (Self.range.upperBound - Self.range.lowerBound),
                                      y: 7)
                    }
                }
                .frame(height: 14)
                .accessibilityHidden(true)
            }
        }
        .task(id: model.isPlaying) { await play() }
        .onChange(of: reduceMotion) { if reduceMotion { model.isPlaying = false } }
    }

    private var subtitle: String {
        guard model.sunMode == .atTime else { return "Drag to see shade by hour" }
        guard let moment = model.sunMap.moment(model.date, clock: model.clock) else { return "Working it out…" }
        let lit = moment.bedShare.values.filter { $0 >= 0.5 }.count
        return "\(lit) of \(moment.bedShare.count) beds in sun"
    }

    /// About 12 seconds for the whole day.
    private func play() async {
        guard model.isPlaying else { return }
        let steps = (Self.range.upperBound - Self.range.lowerBound) * 12 // 5-minute steps
        let pause = Duration.milliseconds(Int(12_000 / steps))
        while model.isPlaying, !Task.isCancelled {
            try? await Task.sleep(for: pause)
            guard model.isPlaying else { return }
            let next = model.clock + 5.0 / 60
            if next > Self.range.upperBound { model.isPlaying = false; return }
            model.clock = next
        }
    }
}

/// A small dashed arc with the sun's place between sunrise and sunset.
struct SunArc: View {
    let clock: Double
    let day: SunEngine.Day?

    var body: some View {
        Canvas { ctx, size in
            let r = min(size.width / 2, size.height) - 4
            let c = CGPoint(x: size.width / 2, y: size.height - 2)
            var arc = Path()
            arc.addArc(center: c, radius: r, startAngle: .degrees(180), endAngle: .degrees(360), clockwise: false)
            ctx.stroke(arc, with: .color(Theme.ink3), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
            guard let day else { return }
            let f = (clock - day.sunrise) / max(day.length, 0.1)
            guard f >= 0, f <= 1 else { return }
            let a = Double.pi * (1 - f)
            let p = CGPoint(x: c.x + r * cos(a), y: c.y - r * sin(a))
            ctx.fill(Path(ellipseIn: CGRect(x: p.x - 5, y: p.y - 5, width: 10, height: 10)), with: .color(Color(hex: 0xF97316)))
        }
        .accessibilityHidden(true)
    }
}

struct SunPlanLegend: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        HStack(spacing: 14) {
            if model.sunMode == .daily {
                HStack(spacing: 0) {
                    ForEach(Theme.sunLegend, id: \.label) { item in
                        Text(item.label)
                            .font(.system(size: 12, weight: .medium, design: .monospaced))
                            .foregroundStyle(Theme.sunText(item.hours))
                            .padding(.horizontal, 8).padding(.vertical, 4)
                            .background(Theme.sunFill(item.hours))
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
                Text(SunScale.caption).font(.system(size: 13)).foregroundStyle(Theme.ink2)
            } else {
                swatch(Theme.sunLit, "In sun")
                swatch(Theme.sunShaded, "In shade")
                Text("Beds show their share in sun at \(SunFormat.clock(model.clock))")
                    .font(.system(size: 13)).foregroundStyle(Theme.ink2)
            }
            Spacer()
        }
        .accessibilityElement(children: .combine)
    }

    private func swatch(_ color: Color, _ label: String) -> some View {
        HStack(spacing: 6) {
            RoundedRectangle(cornerRadius: 3).fill(color).frame(width: 14, height: 14)
            Text(label).font(.system(size: 13, weight: .medium)).foregroundStyle(Theme.ink)
        }
    }
}

// MARK: - Season grid

struct SeasonGridCard: View {
    @Environment(GardenModel.self) private var model
    @Binding var exporting: Bool

    var body: some View {
        let beds = model.garden?.bedsInPlanOrder ?? []
        let months = model.garden?.months ?? []
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("The whole season at a glance")
                        .font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.ink)
                    Text("Average daily sun hours, by bed and month · click any cell")
                        .font(.system(size: 13)).foregroundStyle(Theme.ink2)
                }
                Spacer()
                Button { exporting = true } label: { Label("Export CSV", systemImage: "square.and.arrow.down") }
                    .help("Save every bed's monthly hours as a CSV file (⌘E)")
            }
            Grid(horizontalSpacing: 6, verticalSpacing: 6) {
                GridRow {
                    Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                    ForEach(beds) { bed in
                        Text(bed.id)
                            .font(.system(size: 12, weight: bed.id == model.selectedBed ? .bold : .medium, design: .monospaced))
                            .foregroundStyle(bed.id == model.selectedBed ? Theme.ink : Theme.ink2)
                    }
                }
                ForEach(Array(months.enumerated()), id: \.offset) { i, m in
                    GridRow {
                        Text(Theme.shortMonth(m))
                            .font(.system(size: 13, weight: i == model.monthIndex ? .bold : .regular))
                            .foregroundStyle(i == model.monthIndex ? Theme.ink : Theme.ink2)
                            .frame(width: 36, alignment: .leading)
                        ForEach(beds) { bed in cell(bed: bed.id, monthIndex: i, month: m) }
                    }
                }
            }
        }
        .card()
    }

    private func cell(bed: String, monthIndex: Int, month: Int) -> some View {
        let h = model.garden?.hours(bed, month: month) ?? 0
        let selected = bed == model.selectedBed && monthIndex == model.monthIndex
        return Button {
            withAnimation(.easeInOut(duration: 0.35)) {
                model.selectedBed = bed
                model.monthIndex = monthIndex
            }
        } label: {
            Text(SunFormat.hours(h))
                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                .foregroundStyle(Theme.sunText(h))
                .frame(maxWidth: .infinity, minHeight: 30)
                .background(Theme.sunFill(h), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 7, style: .continuous)
                        .stroke(Theme.ink, lineWidth: selected ? 2.5 : 0)
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Bed \(bed), \(Theme.monthName(month)), \(SunFormat.hours(h)) hours")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
