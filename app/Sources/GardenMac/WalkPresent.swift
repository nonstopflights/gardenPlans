import AppKit
import GardenKit
import SwiftUI

// Phase 5 presentation extras for the walkthrough: Present mode, and the menu requests that
// start the guided tour, the season time-lapse, the year sweep, the crop what-if and the movie.

/// A walkthrough command from the menu bar. The walkthrough handles it and clears it.
enum WalkRequest: Equatable {
    case tour, seasonLapse, yearSweep, whatIf, exportMovie
}

/// Present mode's window: full screen while presenting, unless it already was.
@MainActor
enum PresentWindow {
    /// True while Present put the window in full screen (so leaving Present restores it).
    static var enteredFullScreen = false

    static func apply(_ on: Bool) {
        // Snapshot runs stay windowed so the capture is the window.
        guard ProcessInfo.processInfo.environment["GARDEN_WINDOW_SNAPSHOT"] == nil,
              let window = NSApp.keyWindow ?? NSApp.mainWindow ?? NSApp.windows.first(where: { $0.isVisible }) else { return }
        let full = window.styleMask.contains(.fullScreen)
        if on, !full {
            enteredFullScreen = true
            window.toggleFullScreen(nil)
        } else if !on, full, enteredFullScreen {
            enteredFullScreen = false
            window.toggleFullScreen(nil)
        }
    }
}

// MARK: - Present overlay

extension WalkStage {
    /// Present mode: a large clock, the day's presets (← → step them), play, and Esc to leave.
    var presentOverlay: some View {
        let d = day
        let presets = DayPresets.presets(d)
        return VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                Text(GuidedTour.clock(state.hours))
                    .font(.system(size: 84, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                Text("\(state.date.formatted(.dateTime.month(.wide).day())) · sun \(Int(sun.altitude.rounded()))° up, \(compass(sun.azimuth))")
                    .font(.system(size: 20, weight: .semibold, design: .rounded))
                    .monospacedDigit()
                    .opacity(0.9)
            }
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.45), radius: 8, y: 2)
            .accessibilityElement(children: .combine)
            .padding(.leading, 40).padding(.top, 34)

            Spacer(minLength: 0)

            HStack(spacing: 12) {
                Button { togglePlay() } label: {
                    Image(systemName: state.playing ? "pause.fill" : "play.fill")
                        .font(.system(size: 13, weight: .bold))
                        .frame(width: 32, height: 32)
                        .foregroundStyle(.white)
                        .background(.white.opacity(0.25), in: Circle())
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(state.playing ? "Pause" : "Play")

                ForEach(presets.indices, id: \.self) { i in
                    let on = abs(state.hours - presets[i].hours) < 0.05
                    Button { setHours(presets[i].hours) } label: {
                        Text(presets[i].name)
                            .font(.system(size: 13, weight: on ? .bold : .medium))
                            .padding(.horizontal, 10).padding(.vertical, 5)
                            .foregroundStyle(on ? Theme.ink : .white.opacity(0.9))
                            .background(on ? AnyShapeStyle(Theme.warn) : AnyShapeStyle(.white.opacity(0.12)), in: Capsule())
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }

                Text("← → step · Esc to leave")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(.white.opacity(0.7))
                    .padding(.leading, 4)

                Button { endPresenting() } label: {
                    Image(systemName: "xmark").font(.system(size: 12, weight: .bold)).foregroundStyle(.white.opacity(0.8))
                        .frame(width: 24, height: 24).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Leave present mode")
            }
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(.black.opacity(0.4), in: Capsule())
            .frame(maxWidth: .infinity)
            .padding(.bottom, 28)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .transition(.opacity)
    }

    /// Step the clock to the next or previous preset (Sunrise, 9 AM, Noon, 3 PM, 6 PM, Sunset).
    func stepPreset(_ step: Int) {
        let presets = DayPresets.presets(day).map(\.hours)
        state.playing = false
        setHours(presets[DayPresets.step(from: state.hours, by: step, in: presets)])
    }

    func setHours(_ h: Double) {
        if reduceMotion { state.hours = h } else { withAnimation(.snappy) { state.hours = h } }
    }

    func togglePlay() { state.playing.toggle() }

    /// GARDEN_WALK=present (later also tour, lapse, sweep, whatif) starts a feature on launch,
    /// for screenshots.
    /// e.g. `present,tour:3`, `lapse:0.45`, `sweep:0.3`, `whatif:A3`. Features start paused.
    func launchMode() {
        guard let mode = ProcessInfo.processInfo.environment["GARDEN_WALK"] else { return }
        for part in mode.split(separator: ",") {
            let kv = part.split(separator: ":", maxSplits: 1).map(String.init)
            let arg = kv.count > 1 ? kv[1] : nil
            switch kv[0] {
            case "present": model.presenting = true
            case "tour":
                start(.tour)
                if let i = arg.flatMap(Int.init) { showStop(i) }
            case "lapse":
                start(.lapse)
                if let p = arg.flatMap(Double.init) { state.lapse = p; state.showLapseMonth(lapse) }
            case "sweep":
                start(.sweep)
                if let p = arg.flatMap(Double.init) { state.sweep = p; state.showSweepDay() }
            case "whatif":
                if let arg { model.selectedBed = arg }
                start(.whatIf)
            default: break
            }
            state.playing = false
        }
    }

    func endPresenting() {
        if reduceMotion { model.presenting = false } else { withAnimation(.snappy) { model.presenting = false } }
    }
}

// MARK: - Features

/// The Phase 5 features that take over the walkthrough's panels.
enum WalkFeature: Equatable {
    case tour, lapse, sweep, whatIf

    var title: String {
        switch self {
        case .tour: "Guided tour"
        case .lapse: "Season time-lapse"
        case .sweep: "Year shadow sweep"
        case .whatIf: "Crop-shade what-if"
        }
    }
}

extension WalkStage {
    var lapse: SeasonLapse { SeasonLapse(months: model.garden?.months ?? []) }

    /// The season whose crops stand in the beds.
    var plantSeason: GardenSeason? {
        switch state.feature {
        case .lapse: lapse.season(at: state.lapse)
        case .sweep: GardenSeason(month: state.ymd.1) // bare beds November to February
        default: model.season
        }
    }

    /// cropshade.json covers June and August; June unless August is showing.
    var whatIfMonth: Int {
        let months = model.garden?.cropShade.months ?? [6]
        return months.contains(layerMonth) ? layerMonth : (months.first ?? 6)
    }

    var whatIfBed: String { model.selectedBed ?? "A3" }

    var whatIf: CropWhatIf? {
        guard let garden = model.garden else { return nil }
        return garden.cropShade.whatIf(cropIn: whatIfBed, month: whatIfMonth, hours: garden.hours(month: whatIfMonth))
    }

    /// Sun hours each bed top shows: the picked month, the lapse's blend, or the what-if.
    func bedHours() -> [String: Double] {
        guard let garden = model.garden else { return [:] }
        switch state.feature {
        case .lapse:
            let l = lapse, p = state.lapse
            var out: [String: Double] = [:]
            for id in garden.hours(month: l.months[0]).keys { out[id] = l.hours(garden, bed: id, at: p) }
            return out
        case .whatIf:
            return whatIf?.apply(to: garden.hours(month: whatIfMonth)) ?? [:]
        default:
            return garden.hours(month: layerMonth)
        }
    }

    // MARK: Requests and steps

    func handle(_ request: WalkRequest?) {
        guard let request else { return }
        model.walkRequest = nil
        switch request {
        case .tour: start(.tour)
        case .seasonLapse: start(.lapse)
        case .yearSweep: start(.sweep)
        case .whatIf: start(.whatIf)
        case .exportMovie: exportMovie()
        }
    }

    /// Start a feature (or end it when it is already running). Nothing auto-plays under Reduce Motion.
    func start(_ feature: WalkFeature) {
        if state.feature == feature { endFeature(); return }
        state.playing = false
        state.stepTimer = 0
        state.feature = feature
        switch feature {
        case .tour:
            guard let garden = model.garden else { return }
            let (y, m, d) = state.ymd
            let month = min(max(m, 3), 10)
            if month != m { state.setDay(month: month, day: 21) }
            state.tourStops = GuidedTour.stops(garden: garden, month: month, year: y, day: month == m ? d : 21)
            showStop(0)
        case .lapse:
            state.lapse = 0
            state.showLapseMonth(lapse)
            if !(12...15).contains(state.hours) { setHours(13) }
            state.go(Shot.overview, frame: scene.frame)
            state.playing = !reduceMotion
        case .sweep:
            let (y, m, d) = state.ymd
            state.sweep = YearSweep.progress(year: y, month: m, day: d)
            if !(10...15).contains(state.hours) { setHours(12) }
            state.go(Shot.overview, frame: scene.frame)
            state.playing = !reduceMotion
        case .whatIf:
            let months = model.garden?.cropShade.months ?? [6]
            if !months.contains(state.ymd.1) { state.setDay(month: months.first ?? 6, day: 15) }
            if model.selectedBed == nil { model.selectedBed = "A3" }
            state.sunLayer = true
            state.go(Shot.overview, frame: scene.frame)
        }
    }

    func endFeature() {
        state.playing = false
        if reduceMotion { state.feature = nil } else { withAnimation(.snappy) { state.feature = nil } }
    }

    func showStop(_ i: Int) {
        guard !state.tourStops.isEmpty else { return }
        let i = min(max(i, 0), state.tourStops.count - 1)
        state.tourIndex = i
        let stop = state.tourStops[i]
        setHours(stop.clock)
        if let bed = stop.bed, let orbit = scene.orbit(forBed: bed) {
            model.selectedBed = bed
            state.go(to: orbit)
        } else {
            model.selectedBed = nil
            state.go(Shot.overview, frame: scene.frame)
        }
    }

    func stepTour(_ step: Int) {
        let next = state.tourIndex + step
        if next >= state.tourStops.count { endFeature() } else { showStop(next) }
    }

    func stepLapse(_ step: Int) {
        state.playing = false
        state.lapse = lapse.stepped(from: state.lapse, by: step)
        state.showLapseMonth(lapse)
    }

    func stepSweep(_ step: Int) {
        state.playing = false
        state.sweep = WalkState.sweepStep(state.sweep, by: step, year: state.ymd.0)
        state.showSweepDay()
    }

    /// Sunrise to sunset of the day shown, from the current camera, with the layers and crops
    /// on screen, as a movie (WalkMovie). Works whether or not Reduce Motion is on: nothing plays
    /// in the window while it renders.
    func exportMovie() {
        guard state.exportProgress == nil, let garden = model.garden else { return }
        let (y, m, d) = state.ymd
        var s = WalkMovie.Settings()
        s.year = y; s.month = m; s.day = d
        s.orbit = state.orbit
        s.shadows = state.shadows
        if state.realScan { s.scanURL = state.scanURL }
        s.heights = state.heights(garden, season: plantSeason)
        if state.sunLayer { s.soil = bedHours().mapValues { Theme.sunHex($0) } }
        let st = state
        WalkMovie.export(s, site: garden.site) { st.exportProgress = $0 }
    }

    func exportBadge(_ progress: Double) -> some View {
        VStack {
            Spacer()
            HStack(spacing: 10) {
                ProgressView(value: progress).frame(width: 160)
                Text("Saving movie… \(Int(progress * 100))%").monospacedDigit()
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(.regularMaterial, in: Capsule())
            .padding(.bottom, 24)
        }
        .allowsHitTesting(false)
        .accessibilityElement(children: .combine)
    }

    // MARK: Cards

    var featureLayer: some View {
        VStack {
            Spacer(minLength: 0)
            Group {
                switch state.feature {
                case .tour: tourCard
                case .lapse: lapseCard
                case .sweep: sweepCard
                case .whatIf: whatIfCard
                case nil: EmptyView()
                }
            }
            .padding(20)
            .frame(maxWidth: 700, alignment: .leading)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .shadow(color: .black.opacity(0.14), radius: 16, y: 6)
            .padding(.bottom, model.presenting ? 92 : 24)
            .padding(.horizontal, 24)
        }
        .frame(maxWidth: .infinity)
        .transition(.opacity)
    }

    private func cardHeader(_ right: String) -> some View {
        HStack {
            Text(state.feature?.title.uppercased() ?? "")
                .font(.system(size: 11, weight: .bold)).tracking(0.6)
                .foregroundStyle(Theme.ink3)
            Spacer()
            Text(right).font(.system(size: 12, weight: .semibold)).monospacedDigit().foregroundStyle(Theme.ink2)
            Button { endFeature() } label: {
                Image(systemName: "xmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.ink3)
                    .frame(width: 22, height: 22).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("End (Esc)")
            .accessibilityLabel("End \(state.feature?.title ?? "")")
        }
    }

    private func playButton() -> some View {
        Button { togglePlay() } label: {
            Image(systemName: state.playing ? "pause.fill" : "play.fill")
                .font(.system(size: 14, weight: .bold))
                .frame(width: 36, height: 36)
                .foregroundStyle(.white)
                .background(Theme.green, in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(state.playing ? "Pause" : "Play")
        .help(reduceMotion ? "Steps one at a time (Reduce Motion is on)" : "Play (Space)")
    }

    private func hint(_ text: String) -> some View {
        Text(text).font(.system(size: 11, weight: .medium)).foregroundStyle(Theme.ink3)
    }

    private var tourCard: some View {
        let stops = state.tourStops, i = state.tourIndex
        let stop = stops.indices.contains(i) ? stops[i] : nil
        return VStack(alignment: .leading, spacing: 10) {
            cardHeader("\(i + 1) of \(stops.count) · \(clock(state.hours))")
            Text(stop?.title ?? "").font(.system(size: 22, weight: .bold)).foregroundStyle(Theme.ink)
            Text(stop?.caption ?? "").font(.system(size: 15)).foregroundStyle(Theme.ink2)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Button("Back") { stepTour(-1) }.disabled(i == 0)
                Spacer()
                hint("Space or → for the next stop · Esc to end")
                Button(i + 1 >= stops.count ? "Done" : "Next") { stepTour(1) }
                    .buttonStyle(GreenButtonStyle())
            }
        }
        .animation(reduceMotion ? nil : .snappy, value: i)
    }

    private var lapseCard: some View {
        let l = lapse
        let month = l.month(at: state.lapse)
        let season = l.season(at: state.lapse)
        return VStack(alignment: .leading, spacing: 12) {
            cardHeader("\(season.rawValue.capitalized) crops in the beds")
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                playButton()
                Text(Theme.monthName(month)).font(.system(size: 30, weight: .bold)).foregroundStyle(Theme.ink)
                    .contentTransition(.numericText())
                Spacer()
                sunLegend
            }
            Slider(value: Binding(get: { state.lapse }, set: { state.playing = false; state.lapse = $0; state.showLapseMonth(l) }), in: 0...1)
                .accessibilityLabel("Month")
                .accessibilityValue(Theme.monthName(month))
            HStack {
                ForEach(l.months, id: \.self) { m in
                    Text(Theme.shortMonth(m)).font(.system(size: 11, weight: m == month ? .heavy : .medium))
                        .foregroundStyle(m == month ? Theme.ink : Theme.ink3)
                    if m != l.months.last { Spacer(minLength: 0) }
                }
            }
            hint("Bed tops show each bed's daily sun hours, blended month to month. ← → step a month · Esc to end")
        }
    }

    private var sweepCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            cardHeader("Every day at \(clock(state.hours))")
            HStack(alignment: .firstTextBaseline, spacing: 14) {
                playButton()
                Text(state.date.formatted(.dateTime.month(.wide).day()))
                    .font(.system(size: 30, weight: .bold)).foregroundStyle(Theme.ink).monospacedDigit()
                Text("sun \(Int(sun.altitude.rounded()))° up, \(compass(sun.azimuth))")
                    .font(.system(size: 14, weight: .medium)).foregroundStyle(Theme.ink2).monospacedDigit()
                Spacer()
            }
            Slider(value: Binding(get: { state.sweep }, set: { state.playing = false; state.sweep = $0; state.showSweepDay() }), in: 0...1)
                .accessibilityLabel("Day of the year")
                .accessibilityValue(state.date.formatted(.dateTime.month(.wide).day()))
            HStack {
                ForEach(["Jan", "Mar", "May", "Jul", "Sep", "Nov", "Dec"], id: \.self) { m in
                    Text(m).font(.system(size: 11, weight: .medium)).foregroundStyle(Theme.ink3)
                    if m != "Dec" { Spacer(minLength: 0) }
                }
            }
            hint("Same time of day, the date runs through the year. ← → step a month · Esc to end")
        }
    }

    private var whatIfCard: some View {
        let w = whatIf
        let ids = model.garden?.bedsInPlanOrder.map(\.id) ?? []
        return VStack(alignment: .leading, spacing: 12) {
            cardHeader("\(Theme.monthName(whatIfMonth)) 15 figures")
            Text("A 6 ft crop filling bed \(whatIfBed)").font(.system(size: 22, weight: .bold)).foregroundStyle(Theme.ink)
            HStack(spacing: 5) {
                ForEach(ids, id: \.self) { id in
                    let on = id == whatIfBed
                    Button { model.selectedBed = id } label: {
                        Text(id).font(.system(size: 12, weight: on ? .bold : .medium))
                            .padding(.horizontal, 9).padding(.vertical, 5)
                            .foregroundStyle(on ? .white : Theme.ink)
                            .background(on ? AnyShapeStyle(Theme.green) : AnyShapeStyle(Theme.field), in: Capsule())
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            if let w, !w.changes.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(w.changes, id: \.bed) { c in
                        HStack(spacing: 10) {
                            BedChip(id: c.bed, fill: Theme.sunFill(c.after), text: Theme.sunText(c.after), size: 28)
                            Text(String(format: "%.1f → %.1f h", c.before, c.after))
                                .font(.system(size: 14, weight: .semibold)).monospacedDigit().foregroundStyle(Theme.ink)
                            Spacer()
                            Text(String(format: "−%.1f h", c.loss))
                                .font(.system(size: 14, weight: .bold)).monospacedDigit().foregroundStyle(Theme.ink2)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                hint(String(format: "Neighbours lose %.1f hours of sun a day in all. Pick a bed here or in the scene; ← → move · Esc to end", w.totalLoss))
            } else {
                Text("No other bed loses sun to a 6 ft crop here.").font(.system(size: 15)).foregroundStyle(Theme.ink2)
                hint("Pick a bed here or in the scene; ← → move · Esc to end")
            }
        }
    }

    private var sunLegend: some View {
        HStack(spacing: 8) {
            ForEach(Theme.sunLegend, id: \.label) { item in
                HStack(spacing: 3) {
                    RoundedRectangle(cornerRadius: 3).fill(Theme.sunFill(item.hours)).frame(width: 11, height: 11)
                    Text(item.label).font(.system(size: 10, weight: .medium)).foregroundStyle(Theme.ink2)
                }
            }
        }
    }
}
