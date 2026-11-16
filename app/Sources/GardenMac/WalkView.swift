import AppKit
import GardenKit
import RealityKit
import SwiftUI

// MARK: - State

/// Everything the walkthrough shows that changes over time: the day, the clock, the camera and the layers.
@Observable @MainActor
final class WalkState {
    var date: Date = WalkState.midsummer
    var hours: Double = 14
    var playing = false
    /// Day-movie export progress (0…1) while one renders.
    var exportProgress: Double?
    var shadows = true
    var sunLayer = true
    var labels = true
    /// The real LiDAR scan in place of the modelled surroundings (applied once the scan has loaded).
    var realScan = false
    /// The scan file, when the checkout has one; the movie export loads its own copy.
    var scanURL: URL?
    var orbit: Orbit
    var goal: Orbit?
    var shot: Shot? = .overview
    var fps: Double = 0
    /// The Phase 5 feature running, if any (guided tour, season time-lapse, year sweep, what-if).
    var feature: WalkFeature?
    var tourStops: [GuidedTour.Stop] = []
    var tourIndex = 0
    /// Season time-lapse progress, March (0) to October (1).
    var lapse = 0.0
    /// Year sweep progress, January 1 (0) to December 31 (1).
    var sweep = 0.0
    /// Reduce Motion: no camera easing, and playing jumps a step at a time.
    @ObservationIgnored var reduceMotion = false
    @ObservationIgnored var stepTimer = 0.0
    @ObservationIgnored var heightCache: [GardenSeason: [String: HeightClass]] = [:]

    @ObservationIgnored var dragStart: Orbit?
    @ObservationIgnored var hovering = false
    @ObservationIgnored private var frameTimes: [Double] = []

    /// Seconds a full day takes when playing.
    static let dayDuration = 20.0

    static var midsummer: Date {
        let year = Calendar.current.component(.year, from: .now)
        return Calendar.current.date(from: DateComponents(year: year, month: 6, day: 21)) ?? .now
    }

    init(frame: WalkFrame) {
        orbit = Shot.overview.orbit(frame)
    }

    var ymd: (Int, Int, Int) {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return (c.year ?? 2026, c.month ?? 6, c.day ?? 21)
    }

    func day(_ site: SiteInfo) -> SunEngine.Day {
        let (y, m, d) = ymd
        return SunEngine.day(year: y, month: m, day: d, latitude: site.latitude, longitude: site.longitude)
    }

    func sun(_ site: SiteInfo) -> SunEngine.Position {
        let (y, m, d) = ymd
        return SunEngine.position(at: SunEngine.date(year: y, month: m, day: d, localHours: hours),
                                  latitude: site.latitude, longitude: site.longitude)
    }

    /// One frame: play the clock, ease the camera, count frames.
    func tick(_ dt: Double, day: SunEngine.Day, months: [Int]) {
        if playing {
            switch feature {
            case .lapse:
                let lapse = SeasonLapse(months: months)
                if reduceMotion {
                    stepEvery(dt, 1.5) { self.lapse = lapse.stepped(from: self.lapse, by: 1) }
                } else {
                    self.lapse = min(self.lapse + dt / Self.lapseDuration, 1)
                }
                if self.lapse >= 1 { playing = false }
                showLapseMonth(lapse)
            case .sweep:
                if reduceMotion {
                    stepEvery(dt, 1.5) { self.sweep = Self.sweepStep(self.sweep, by: 1, year: self.ymd.0) }
                } else {
                    sweep += dt / Self.sweepDuration
                }
                if sweep > 1 { sweep = 0 }
                showSweepDay()
            case .tour, .whatIf, nil:
                if reduceMotion {
                    stepEvery(dt, 1.5) { self.hours = min(self.hours + 1, day.sunset - 0.02) }
                    if hours >= day.sunset - 0.02 { playing = false }
                } else {
                    hours += dt * day.length / Self.dayDuration
                    if hours > day.sunset - 0.02 { hours = day.sunrise + 0.02 }
                }
            }
        }
        if let goal {
            let next = orbit.moved(toward: goal, by: Float(1 - exp(-dt * 4.5)))
            if next.isClose(to: goal) { orbit = goal; self.goal = nil } else { orbit = next }
        }
        frameTimes.append(dt)
        if frameTimes.count >= 30 {
            fps = Double(frameTimes.count) / max(frameTimes.reduce(0, +), 1e-6)
            frameTimes.removeAll(keepingCapacity: true)
        }
    }

    func go(_ shot: Shot, frame: WalkFrame) {
        go(to: shot.orbit(frame))
        self.shot = shot
    }

    /// Move the camera: eased, or a cut under Reduce Motion.
    func go(to orbit: Orbit) {
        shot = nil
        if reduceMotion { self.orbit = orbit; goal = nil } else { goal = orbit }
    }

    static let lapseDuration = 16.0
    static let sweepDuration = 24.0

    private func stepEvery(_ dt: Double, _ seconds: Double, _ step: () -> Void) {
        stepTimer += dt
        if stepTimer >= seconds { stepTimer = 0; step() }
    }

    func setDay(month: Int, day: Int) {
        let (y, m, d) = ymd
        guard m != month || d != day,
              let date = Calendar.current.date(from: DateComponents(year: y, month: month, day: day)) else { return }
        self.date = date
    }

    /// The lapse shows each month on its 21st, so the sun and shadows follow the beds.
    func showLapseMonth(_ lapse: SeasonLapse) { setDay(month: lapse.month(at: self.lapse), day: 21) }

    func showSweepDay() {
        let d = YearSweep.date(progress: sweep, year: ymd.0)
        setDay(month: d.month, day: d.day)
    }

    /// The 21st of the next or previous month.
    static func sweepStep(_ progress: Double, by step: Int, year: Int) -> Double {
        let d = YearSweep.date(progress: progress, year: year)
        var m = d.month + step
        if step > 0, d.day < 21 { m -= 1 }
        if step < 0, d.day > 21 { m += 1 }
        m = min(max(m, 1), 12)
        return YearSweep.progress(year: year, month: m, day: 21)
    }

    func heights(_ garden: Garden?, season: GardenSeason?) -> [String: HeightClass] {
        guard let garden, let season else { return [:] }
        if let h = heightCache[season] { return h }
        let h = garden.cropHeights(season: season)
        heightCache[season] = h
        return h
    }
}

// MARK: - View

/// Phase 4: the garden in 3D under the real sun for any day and time.
struct WalkView: View {
    @Environment(GardenModel.self) private var model
    @State private var scene: WalkScene?
    @State private var state: WalkState?
    @State private var loadError: String?
    @State private var scrollMonitor: Any?
    @AppStorage(WalkScan.storageKey) private var realScan = false
    @State private var scanLoading = false
    @State private var scanError: String?

    private var scanURL: URL? { WalkScan.url(dataRoot: (model.repository as? FileRepository)?.root) }

    var body: some View {
        Group {
            if let scene, let state, let site = model.site {
                WalkStage(scene: scene, state: state, site: site)
                    .overlay(alignment: .top) { if scanLoading { scanBadge } }
            } else if let loadError {
                ContentUnavailableView("Could not build the garden", systemImage: "cube.transparent",
                                       description: Text(loadError))
            } else {
                ProgressView("Building the garden…")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .toolbar {
            ToolbarItem {
                Picker("Surroundings", selection: $realScan) {
                    Text("Stylized").tag(false)
                    Text("Real scan").tag(true)
                }
                .pickerStyle(.segmented)
                .fixedSize()
                .disabled(scanURL == nil)
                .help(scanURL == nil
                      ? "The LiDAR scan (\(WalkScan.relativePath)) was not found in the checkout"
                      : scanError.map { "The scan could not be loaded: \($0)" }
                      ?? "Show the modelled garden or the real LiDAR scan around the beds")
            }
        }
        .task { await build() }
        .task(id: realScan && scene != nil) { await loadScanIfNeeded() }
    }

    private var scanBadge: some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.small)
            Text("Loading the scan…")
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .background(.regularMaterial, in: Capsule())
        .padding(.top, 12)
        .accessibilityElement(children: .combine)
    }

    /// Load the scan the first time it is asked for; the toggle itself just flips visibility.
    private func loadScanIfNeeded() async {
        state?.realScan = realScan
        state?.scanURL = scanURL
        guard realScan, let scene, scene.scan == nil, let url = scanURL, !scanLoading else { return }
        scanLoading = true
        defer { scanLoading = false }
        do {
            scene.setScan(try await WalkScan.load(from: url, frame: scene.frame))
            scanError = nil
        } catch is CancellationError {
        } catch {
            scanError = "\(error)"
        }
    }

    private func build() async {
        guard scene == nil, let site = model.site else { return }
        do {
            let terrain = try GardenStore().terrain()
            let canopy = await Task.detached(priority: .userInitiated) { Canopy(terrain) }.value
            let s = WalkScene(terrain: terrain, canopy: canopy, uBearing: site.bedFrame.uBearingDegrees)
            state = WalkState(frame: s.frame)
            scene = s
        } catch {
            loadError = "\(error)"
        }
    }
}

/// The 3D view with its overlays.
struct WalkStage: View {
    @Environment(GardenModel.self) var model
    @Environment(\.accessibilityReduceMotion) var reduceMotion
    let scene: WalkScene
    @Bindable var state: WalkState
    let site: SiteInfo
    @State private var scrollMonitor: Any?
    @State private var keyMonitor: Any?

    var sun: SunEngine.Position { state.sun(site) }
    var day: SunEngine.Day { state.day(site) }
    /// Month for the sun-hours layer: the picked date's month, held to March–October.
    var layerMonth: Int { min(max(state.ymd.1, 3), 10) }

    var body: some View {
        GeometryReader { geo in
            ZStack {
                Sky(altitude: sun.altitude).ignoresSafeArea()
                realityView
                    .gesture(orbitDrag)
                    .simultaneousGesture(tapBed)
                    .simultaneousGesture(MagnifyGesture().onChanged { v in
                        zoom(by: Float(1 / max(v.magnification, 0.2)), relative: true)
                    }.onEnded { _ in state.dragStart = nil })
                    .onContinuousHover { phase in
                        if case .active = phase { state.hovering = true } else { state.hovering = false }
                    }
                if state.labels { labels(size: geo.size).allowsHitTesting(false) }
                if model.presenting { presentOverlay }
                if state.feature != nil {
                    featureLayer
                } else if !model.presenting {
                    chrome
                }
                if let p = state.exportProgress { exportBadge(p) }
            }
        }
        .onAppear { state.reduceMotion = reduceMotion; installMonitors(); launchMode(); handle(model.walkRequest) }
        .onChange(of: reduceMotion) { _, on in state.reduceMotion = on; if on { state.playing = false } }
        .onChange(of: model.walkRequest) { _, r in handle(r) }
        .onDisappear { removeMonitors() }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("3D walkthrough of the garden")
    }

    // MARK: RealityKit

    private var realityView: some View {
        RealityView { content in
            content.camera = .virtual
            content.add(scene.root)
            scene.subscription = content.subscribe(to: SceneEvents.Update.self) { event in
                let dt = event.deltaTime
                MainActor.assumeIsolated { frame(dt) }
            }
            frame(0)
        }
        .realityViewCameraControls(.none)
        .accessibilityHidden(true)
    }

    /// Push the current state into the scene. Cheap when nothing changed.
    private func frame(_ dt: Double) {
        state.tick(dt, day: day, months: model.garden?.months ?? [])
        scene.applySun(sun)
        scene.applyCamera(state.orbit)
        scene.applyShadows(state.shadows)
        scene.applyLook(realScan: state.realScan)
        scene.applySelection(model.selectedBed)
        scene.showPlants(heights: state.heights(model.garden, season: plantSeason))
        scene.applyWhatIf(bed: state.feature == .whatIf ? whatIfBed : nil)
        let layer = state.sunLayer, hours = bedHours()
        scene.applySoil { id in
            guard layer, let h = hours[id] else { return 0x5A4230 }
            return Theme.sunHex(h)
        }
    }

    // MARK: Gestures

    private var orbitDrag: some Gesture {
        DragGesture(minimumDistance: 3)
            .onChanged { v in
                let start = state.dragStart ?? state.orbit
                state.dragStart = start
                state.goal = nil
                state.shot = nil
                var o = start
                o.yaw -= Float(v.translation.width) * 0.006
                o.pitch = min(max(start.pitch + Float(v.translation.height) * 0.004, 0.04), 1.45)
                state.orbit = o
            }
            .onEnded { _ in state.dragStart = nil }
    }

    private var tapBed: some Gesture {
        SpatialTapGesture()
            .targetedToAnyEntity()
            .onEnded { v in
                if let id = WalkScene.bedID(v.entity) {
                    withAnimation(.snappy) { model.selectedBed = id }
                }
            }
    }

    private func zoom(by factor: Float, relative: Bool) {
        let start = relative ? (state.dragStart ?? state.orbit) : state.orbit
        if relative { state.dragStart = start }
        state.goal = nil
        state.shot = nil
        state.orbit.distance = min(max(start.distance * factor, 2.5), 120)
    }

    private func installMonitors() {
        scrollMonitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { event in
            guard state.hovering else { return event }
            let dy = Float(event.hasPreciseScrollingDeltas ? event.scrollingDeltaY : event.scrollingDeltaY * 8)
            zoom(by: exp(-dy * 0.004), relative: false)
            return nil
        }
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            guard model.section == .walk, event.modifierFlags.intersection([.command, .option, .control]).isEmpty,
                  !(NSApp.keyWindow?.firstResponder is NSText) else { return event }
            switch event.keyCode {
            case 49: // space
                if state.feature == .tour { stepTour(1) } else { togglePlay() }
                return nil
            case 53 where state.feature != nil: endFeature(); return nil // esc
            case 53 where model.presenting: endPresenting(); return nil
            case 123, 124: // ← →
                let step = event.keyCode == 124 ? 1 : -1
                switch state.feature {
                case .tour: stepTour(step)
                case .lapse: stepLapse(step)
                case .sweep: stepSweep(step)
                case .whatIf: model.moveBed(step)
                case nil:
                    guard model.presenting else { return event }
                    stepPreset(step)
                }
                return nil
            default: return event
            }
        }
    }

    private func removeMonitors() {
        if let scrollMonitor { NSEvent.removeMonitor(scrollMonitor) }
        if let keyMonitor { NSEvent.removeMonitor(keyMonitor) }
        scrollMonitor = nil
        keyMonitor = nil
    }

    // MARK: Labels

    private func labels(size: CGSize) -> some View {
        let orbit = state.orbit, shown = bedHours()
        return ZStack(alignment: .topLeading) {
            ForEach(model.beds) { bed in
                if let p = scene.beds[bed.id]?.labelPoint,
                   let pt = orbit.project(p, size: size, fovDegrees: WalkScene.fov),
                   (0...size.width).contains(pt.x), (0...size.height).contains(pt.y) {
                    let hours = shown[bed.id] ?? 0
                    let selected = bed.id == model.selectedBed
                    HStack(spacing: 5) {
                        Text(bed.id).font(.system(size: 12, weight: .bold, design: .rounded))
                        if state.sunLayer {
                            Text(String(format: "%.1f h", hours))
                                .font(.system(size: 11, weight: .semibold, design: .rounded))
                                .foregroundStyle(selected ? .white.opacity(0.85) : Theme.ink2)
                        }
                    }
                    .padding(.horizontal, 8).padding(.vertical, 4)
                    .foregroundStyle(selected ? .white : Theme.ink)
                    .background(selected ? AnyShapeStyle(Theme.green) : AnyShapeStyle(.regularMaterial), in: Capsule())
                    .shadow(color: .black.opacity(0.18), radius: 3, y: 1)
                    .fixedSize()
                    .position(pt)
                }
            }
        }
        .frame(width: size.width, height: size.height)
    }

    // MARK: Chrome

    private var chrome: some View {
        HStack(alignment: .top, spacing: 16) {
            VStack(alignment: .leading, spacing: 12) {
                titleCard
                shotPicker
                Spacer(minLength: 0)
                timeline
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(spacing: 12) {
                BedInspector()
                    .frame(width: 320)
                Spacer(minLength: 0)
            }
        }
        .padding(20)
        .transition(.opacity)
    }

    private var titleCard: some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Walkthrough")
                    .font(.system(size: 22, weight: .bold))
                    .foregroundStyle(Theme.ink)
                Text("\(state.date.formatted(.dateTime.month(.wide).day())) · \(clock(state.hours)) · sun \(Int(sun.altitude.rounded()))° up, \(compass(sun.azimuth))")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Theme.ink2)
                    .monospacedDigit()
                    .contentTransition(.numericText())
            }
            Spacer(minLength: 12)
            Button {
                withAnimation(.snappy) { model.presenting = true }
            } label: {
                Label("Present", systemImage: "play.rectangle")
            }
            .buttonStyle(GreenButtonStyle())
            .help("Full screen with a large clock (⌥⌘P; Esc to come back)")
        }
        .padding(.horizontal, 18).padding(.vertical, 14)
        .frame(maxWidth: 560)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .shadow(color: .black.opacity(0.08), radius: 10, y: 4)
    }

    private var shotPicker: some View {
        HStack(spacing: 6) {
            ForEach(Shot.allCases) { shot in
                let on = state.shot == shot
                Button {
                    state.go(shot, frame: scene.frame)
                } label: {
                    Text(shot.title)
                        .font(.system(size: 12, weight: on ? .bold : .medium))
                        .padding(.horizontal, 12).padding(.vertical, 7)
                        .foregroundStyle(on ? .white : Theme.ink)
                        .background(on ? AnyShapeStyle(Theme.green) : AnyShapeStyle(.regularMaterial), in: Capsule())
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .help(shot.caption)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }

    private var timeline: some View {
        let d = day
        return VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Button {
                    state.playing.toggle()
                } label: {
                    Image(systemName: state.playing ? "pause.fill" : "play.fill")
                        .font(.system(size: 15, weight: .bold))
                        .frame(width: 40, height: 40)
                        .foregroundStyle(.white)
                        .background(Theme.green, in: Circle())
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(state.playing ? "Pause" : "Play the day")
                .keyboardShortcut(.space, modifiers: [])

                Text(clock(state.hours))
                    .font(Theme.number(26))
                    .foregroundStyle(Theme.ink)
                    .monospacedDigit()
                    .frame(width: 112, alignment: .leading)

                Slider(value: $state.hours, in: d.sunrise...d.sunset)
                    .accessibilityLabel("Time of day")
                    .accessibilityValue(clock(state.hours))
                    .onChange(of: state.hours) { _, h in
                        if h < d.sunrise || h > d.sunset { state.hours = min(max(h, d.sunrise), d.sunset) }
                    }

                DatePicker("Day", selection: $state.date, displayedComponents: .date)
                    .labelsHidden()
                    .datePickerStyle(.compact)
                    .frame(width: 110)
                    .onChange(of: state.date) { _, _ in
                        let nd = day
                        state.hours = min(max(state.hours, nd.sunrise + 0.02), nd.sunset - 0.02)
                    }
            }

            HStack(spacing: 6) {
                ForEach(presets(d), id: \.0) { name, h in
                    let on = abs(state.hours - h) < 0.05
                    Button {
                        withAnimation(.snappy) { state.hours = h }
                    } label: {
                        Text(name)
                            .font(.system(size: 12, weight: on ? .bold : .medium))
                            .padding(.horizontal, 10).padding(.vertical, 5)
                            .foregroundStyle(on ? Theme.ink : Theme.ink2)
                            .background(on ? Theme.warn : Theme.field, in: Capsule())
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
                Spacer(minLength: 12)
                LayerToggle(title: "Sun hours", systemImage: "sun.max.fill", on: $state.sunLayer)
                LayerToggle(title: "Shadows", systemImage: "circle.lefthalf.filled", on: $state.shadows)
                LayerToggle(title: "Labels", systemImage: "tag.fill", on: $state.labels)
            }

            if state.sunLayer {
                HStack(spacing: 10) {
                    Text("Bed tops show sun hours for \(Theme.monthName(layerMonth))")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(Theme.ink3)
                    ForEach(Theme.sunLegend, id: \.label) { item in
                        HStack(spacing: 4) {
                            RoundedRectangle(cornerRadius: 3).fill(Theme.sunFill(item.hours)).frame(width: 12, height: 12)
                            Text(item.label).font(.system(size: 11, weight: .medium)).foregroundStyle(Theme.ink2)
                        }
                    }
                    if ProcessInfo.processInfo.environment["GARDEN_FPS"] != nil {
                        Text("\(Int(state.fps.rounded())) fps").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.ink3)
                    }
                }
            }
        }
        .padding(16)
        .frame(maxWidth: 820)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .shadow(color: .black.opacity(0.1), radius: 14, y: 6)
    }

    // MARK: Helpers

    func presets(_ d: SunEngine.Day) -> [(String, Double)] {
        DayPresets.presets(d).map { ($0.name, $0.hours) }
    }

    func clock(_ h: Double) -> String { GuidedTour.clock(h) }

    func compass(_ az: Double) -> String {
        let names = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]
        return names[Int(((az.truncatingRemainder(dividingBy: 360) + 360 + 22.5) / 45).rounded(.down)) % 8]
    }
}

/// A small on/off chip for a scene layer.
private struct LayerToggle: View {
    let title: String
    let systemImage: String
    @Binding var on: Bool

    var body: some View {
        Button { withAnimation(.snappy) { on.toggle() } } label: {
            Label(title, systemImage: systemImage)
                .font(.system(size: 12, weight: .semibold))
                .padding(.horizontal, 10).padding(.vertical, 5)
                .foregroundStyle(on ? Theme.greenDeep : Theme.ink3)
                .background(on ? Theme.greenSoft : Theme.field, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// The sky behind the scene, following the sun from night blue through dawn to day.
struct Sky: View {
    let altitude: Double

    var body: some View {
        let (top, horizon) = Self.colours(altitude)
        LinearGradient(colors: [top, horizon], startPoint: .top, endPoint: .bottom)
    }

    /// One flat colour for an offscreen render's background: the midpoint of the gradient.
    static func cgColour(_ alt: Double) -> CGColor {
        let (top, horizon) = rgb(alt)
        let m = (top + horizon) / 2 / 255
        return CGColor(srgbRed: m.x, green: m.y, blue: m.z, alpha: 1)
    }

    static func colours(_ alt: Double) -> (Color, Color) {
        let (top, horizon) = rgb(alt)
        func c(_ v: SIMD3<Double>) -> Color { Color(.sRGB, red: v.x / 255, green: v.y / 255, blue: v.z / 255) }
        return (c(top), c(horizon))
    }

    private static func rgb(_ alt: Double) -> (SIMD3<Double>, SIMD3<Double>) {
        let night = (top: SIMD3<Double>(0x3A, 0x46, 0x63), horizon: SIMD3<Double>(0x5A, 0x63, 0x80))
        let low = (top: SIMD3<Double>(0x8F, 0xA8, 0xC8), horizon: SIMD3<Double>(0xF7, 0xB2, 0x7A))
        let day = (top: SIMD3<Double>(0x9C, 0xCB, 0xEC), horizon: SIMD3<Double>(0xC6, 0xDD, 0xEA))
        func mix(_ a: SIMD3<Double>, _ b: SIMD3<Double>, _ t: Double) -> SIMD3<Double> { a + (b - a) * min(max(t, 0), 1) }
        let top: SIMD3<Double>, horizon: SIMD3<Double>
        if alt < 4 {
            let t = (alt + 4) / 8
            top = mix(night.top, low.top, t); horizon = mix(night.horizon, low.horizon, t)
        } else {
            let t = (alt - 4) / 16
            top = mix(low.top, day.top, t); horizon = mix(low.horizon, day.horizon, t)
        }
        return (top, horizon)
    }
}

extension Theme {
    /// The six-step sun scale as raw RGB, for RealityKit materials.
    static func sunHex(_ hours: Double) -> UInt32 { SunScale.hex(hours) }
}

// MARK: - Bed panel

// The walkthrough keeps its own floating bed panel rather than the Sun map's `.inspector`:
// it floats over the 3D view and hides with Present.

/// The selected bed: its sun this month, across the season, and what grows there.
struct BedInspector: View {
    @Environment(GardenModel.self) private var model

    var body: some View {
        if let id = model.selectedBed, let bed = model.beds.first(where: { $0.id == id }) {
            content(bed)
        } else {
            Text("Pick a bed on the plan.")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(Theme.ink2)
                .frame(maxWidth: .infinity, minHeight: 200)
                .card()
        }
    }

    private func content(_ bed: Bed) -> some View {
        let months = model.garden?.months ?? []
        let hours = model.garden?.hours(bed.id, month: model.month) ?? 0
        let plan = model.planting?.bed(bed.id)
        let slot = plan?[model.season]
        return VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 12) {
                BedChip(id: bed.id, fill: Theme.sunFill(hours), text: Theme.sunText(hours), size: 56)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Bed \(bed.id)").font(.system(size: 20, weight: .bold)).foregroundStyle(Theme.ink)
                    Text("\(plan.map { $0.height.rawValue.capitalized + " crops · " } ?? "")\(bed.sizeText)")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(Theme.ink2)
                }
            }

            VStack(alignment: .leading, spacing: 0) {
                Text(String(format: "%.1f", hours))
                    .font(Theme.number(52))
                    .foregroundStyle(Theme.ink)
                    .contentTransition(.numericText(value: hours))
                Text("hours of sun a day in \(Theme.monthName(model.month))")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Theme.ink2)
            }
            .accessibilityElement(children: .combine)

            HStack(alignment: .bottom, spacing: 5) {
                ForEach(months.indices, id: \.self) { i in
                    let h = model.garden?.hours(bed.id, month: months[i]) ?? 0
                    let on = i == model.monthIndex
                    VStack(spacing: 4) {
                        RoundedRectangle(cornerRadius: 5, style: .continuous)
                            .fill(Theme.sunFill(h))
                            .frame(height: max(h * 9, 4))
                            .overlay(RoundedRectangle(cornerRadius: 5).stroke(Theme.ink, lineWidth: on ? 2 : 0))
                        Text(String(Theme.shortMonth(months[i]).prefix(1)))
                            .font(.system(size: 11, weight: on ? .heavy : .semibold))
                            .foregroundStyle(on ? Theme.ink : Theme.ink3)
                    }
                    .frame(maxWidth: .infinity)
                    .contentShape(Rectangle())
                    .onTapGesture { withAnimation(.snappy) { model.monthIndex = i } }
                    .accessibilityElement()
                    .accessibilityLabel(String(format: "%@, %.1f hours", Theme.monthName(months[i]), h))
                }
            }
            .frame(height: 140, alignment: .bottom)

            VStack(alignment: .leading, spacing: 6) {
                SectionLabel("Growing in \(model.season.rawValue)")
                Text(slot.map { $0.resting ? "Resting\($0.note.map { " · " + $0 } ?? "")" : ($0.crop ?? "Nothing planned") }
                     ?? "Nothing planned")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Theme.greenDeep)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.greenSoft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))

            VStack(alignment: .leading, spacing: 8) {
                ForEach(notes(bed), id: \.self) { note in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Circle().fill(Theme.sun).frame(width: 6, height: 6)
                        Text(note).font(.system(size: 13)).foregroundStyle(Theme.ink2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

            Button { model.section = .walk } label: {
                Label("See it in the walkthrough", systemImage: "figure.walk")
            }
            .buttonStyle(GreenButtonStyle(full: true))
        }
        .card()
        .animation(.snappy(duration: 0.25), value: model.selectedBed)
        .animation(.snappy(duration: 0.25), value: model.monthIndex)
    }

    /// When the light comes, and how many plants are placed here.
    private func notes(_ bed: Bed) -> [String] {
        var out: [String] = []
        if let tod = model.garden?.sunByTimeOfDay[bed.id]?[model.month], let best = tod.bins.indices.max(by: { tod.bins[$0] < tod.bins[$1] }) {
            out.append(String(format: "Most light %@ (%.1f h)", SunByTimeOfDay.windows[best].lowercased(), tod.bins[best]))
        }
        let count = model.garden?.plants(in: bed.id).count ?? 0
        out.append(count == 0 ? "No plants placed here yet" : "\(count) plant\(count == 1 ? "" : "s") placed here")
        return out
    }
}
