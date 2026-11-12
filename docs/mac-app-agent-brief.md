# Mac app: three-agent brief

Finish the Garden Mac app (Phases 3, 4, 5.1–5.2 and 7 of `docs/garden-app-plan.md`).
The iPhone app (Phase 6) and the presentation wait until this is done.
Branch: `mac-app`. Read `docs/garden-app-plan.md` first: its decisions, tokens and
"done when" checks still hold unless this brief changes them.

## Design stance: inspired, but a real Mac app

The boards (design artifact linked in the plan) set the mood: garden palette, sun ramp,
rounded numerals, generous cards. Keep that character, but every structural choice
follows Apple's Human Interface Guidelines for macOS:

- **Window and navigation:** use `NavigationSplitView` (sidebar + detail, `.inspector` for
  the bed inspector) instead of the custom sidebar and hidden title bar, unless an agent
  shows a board-matching result is impossible with it. Standard title bar and unified
  toolbar; sidebar collapses with the system control; window size and section are restored.
- **Controls:** system controls styled lightly (segmented `Picker`, `Toggle`, `Slider`,
  `DatePicker`, `Table` with sortable columns). Keep the custom pill segments only where a
  system control can't express the design. No custom title bars or fake traffic lights.
- **Materials and colour:** use the current system materials for the sidebar, toolbar and
  floating panels. Board colours become an asset-catalog palette with light AND dark
  variants (drop the forced light mode); the accent is the garden green.
- **Commands:** a menu bar with real commands. View: ⌘1–4 sections, ⌘⌥I inspector,
  ⌘⌃F full screen. Garden: next/previous bed (arrows), month ⌘[ ⌘]. Walkthrough: Play/Pause
  Space, time presets ⌘⇧1–6. File: undo/redo for edits. A Settings scene (⌘,) for storage
  (files vs PostgREST), units (ft/m) and default date.
- **Type and symbols:** SF Pro and SF Symbols only, Dynamic-Type-friendly text styles,
  `.monospacedDigit()` for hours.
- **Accessibility:** full VoiceOver labels ("Bed A4, June, 9.3 hours"), keyboard focus on
  every interactive element, Reduce Motion stops auto-play and camera fly-throughs,
  Increase Contrast keeps the sun ramp readable.
- **Motion:** subtle and purposeful: the sun ramp and shadows animate with the clock;
  selection uses system spring defaults. No decorative animation.

Where the boards and the HIG disagree, follow the HIG and note the difference in
`docs/agents/STATUS.md` with a screenshot so Adam can decide.

## Agents and ownership

Each agent owns its files; it can read anything but must ask the owner (by message) before
editing a file it doesn't own.

1. **Walkthrough (Phase 4)**: owns `WalkView.swift`, `WalkScene.swift`, `WalkSnapshot.swift`,
   `Terrain.swift`. Finish the RealityKit scene: stylized beds/trees/house/shed from
   `terrain.json` + `beds.json` (palette from `unity/Assets/Garden/Editor/GardenStyle.cs`),
   a directional light driven by `SunEngine` with real shadows, timeline (play/pause,
   scrubber, presets, date picker, sky that follows the sun), sun-hours colouring on beds,
   bed labels, orbit/zoom plus saved shots, click a bed to select it app-wide.
   Done when a full day plays smoothly (target 60 fps) and the A4 2 pm / 4:30 pm test
   passes and matches what you see.
2. **Shell and HIG (Phases 3 and 7)**: owns `GardenMacApp.swift`, `ContentView.swift`,
   `Theme.swift`, `PlanView.swift`, `SeasonView.swift`, `PlantsView.swift`, the asset catalog
   and the Xcode project. Rebuild the shell on `NavigationSplitView` with the inspector,
   menus and commands, Settings, light and dark appearance, VoiceOver and keyboard
   navigation, the app icon. Compare each screen with its board at 1440 × 900 and log
   differences.
3. **Integration, QA and present mode (Phase 5.1–5.2)**: owns `GardenKit/` (except
   `Terrain.swift`), `Tests/`, `scripts/`, the README and `docs/`. Runs the build and all
   tests after every change from the other two, reviews their diffs against this brief and
   the HIG, and reports problems back to the owner. Then builds Present mode (full screen,
   chrome hidden, big clock, arrow keys step the presets) and the guided tour (scripted
   camera with captions: overview → sunniest bed → shadiest bed → why tall crops sit NW),
   coordinating the camera API with the Walkthrough agent.

## How they work together

- Talk to each other directly with messages; also keep a running log in
  `docs/agents/STATUS.md` (who is doing what, decisions, open questions for Adam).
- Before starting, all three agree on the shared APIs: the app model's selection
  (`section`, `selectedBed`, `month`, date and time), the walkthrough's camera-shot and
  time-preset API, and the palette names.
- Small commits on `mac-app`, one topic each, message starting with the phase.
  The QA agent merges only what builds and passes tests.
- Every change must build and pass all tests:
  `xcodebuild -project app/MacApp/Garden.xcodeproj -scheme Garden -derivedDataPath app/.build/xcode -allowProvisioningUpdates build`
  and `cd app && swift test` (run `scripts/app/sync_data.sh` first if `data/` changed).
- Check visuals with screenshots (`WalkSnapshot` for the 3D view, window screenshots for the
  rest) rather than guessing; attach them to STATUS.md when asking Adam to decide.

## Not in scope

iPhone app, presentation slides, new data or sun-model changes (the tree heights and the
tree beside the shed are still open questions for Adam), pushing to GitHub.
