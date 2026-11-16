import AppKit

/// Screenshot hook for agents and QA (no screen-recording permission needed):
/// `GARDEN_WINDOW_SNAPSHOT=/path/out.png` sizes the main window to 1440 × 900
/// (`GARDEN_WINDOW_SIZE=1180x700` to change), waits for the screen to settle, writes the
/// window's contents as a PNG and quits (`GARDEN_APPEARANCE=dark` forces dark mode). Does nothing when the variable is unset.
@MainActor
enum WindowSnapshot {
    private static var started = false

    static func runIfRequested() {
        let env = ProcessInfo.processInfo.environment
        guard !started, let path = env["GARDEN_WINDOW_SNAPSHOT"] else { return }
        started = true
        let size = env["GARDEN_WINDOW_SIZE"].flatMap { s -> NSSize? in
            let p = s.split(separator: "x").compactMap { Double($0) }
            return p.count == 2 ? NSSize(width: p[0], height: p[1]) : nil
        } ?? NSSize(width: 1440, height: 900)
        let delay = env["GARDEN_SNAPSHOT_DELAY"].flatMap(Double.init) ?? 8
        // GARDEN_APPEARANCE=dark|light forces the look regardless of the system setting.
        switch env["GARDEN_APPEARANCE"] {
        case "dark": NSApp.appearance = NSAppearance(named: .darkAqua)
        case "light": NSApp.appearance = NSAppearance(named: .aqua)
        default: break
        }
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(1))
            guard let window = NSApp.windows.first(where: { $0.isVisible && $0.contentView != nil }) else { exit(1) }
            window.setFrame(NSRect(origin: window.frame.origin, size: size), display: true)
            try? await Task.sleep(for: .seconds(delay))
            // Size again: a restored window frame can arrive after the first resize.
            if window.frame.size != size {
                window.setFrame(NSRect(origin: window.frame.origin, size: size), display: true)
                try? await Task.sleep(for: .seconds(2))
            }
            // The window server's copy shows what cacheDisplay misses (sidebar rows, the
            // inspector column, vibrancy). It needs Screen Recording; fall back without it.
            let shot = Process()
            shot.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
            shot.arguments = ["-x", "-o", "-l", String(window.windowNumber), path]
            try? FileManager.default.removeItem(atPath: path)
            if (try? shot.run()) != nil { shot.waitUntilExit() }
            if shot.terminationStatus == 0, FileManager.default.fileExists(atPath: path) { exit(0) }
            guard let view = window.contentView?.superview ?? window.contentView,
                  let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { exit(1) }
            view.cacheDisplay(in: view.bounds, to: rep)
            try? rep.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: path))
            exit(0)
        }
    }
}
