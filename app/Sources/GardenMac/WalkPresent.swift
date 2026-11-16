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
    func launchMode() {
        guard let mode = ProcessInfo.processInfo.environment["GARDEN_WALK"] else { return }
        for part in mode.split(separator: ",") {
            switch part {
            case "present": model.presenting = true
            default: break
            }
        }
    }

    func endPresenting() {
        if reduceMotion { model.presenting = false } else { withAnimation(.snappy) { model.presenting = false } }
    }
}
