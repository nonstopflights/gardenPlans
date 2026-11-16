# Garden app build plan (macOS first, iPhone second)

A native SwiftUI app that shows the garden's sun chart, plan, plant placement and a 3D
walkthrough with a live day simulation. Local only: no account, no server, no network.

## What to build from

- **Design (source of truth for look and content):** https://claude.ai/artifact/AF4Dmm8imF4rJP7xe4yhh7
  - Mac windows: `MacWalk`, `MacPlan`, `MacSeason`, `MacPlants` (1440 × 900).
  - iPhone screens: `Main`, `Sun`, `Bed`, `Plants`, `Walk` (390 × 844). Phase 6.
- **Data already in this repo**
  - `data/beds.json` — 13 beds: `id, u, v, L, W` in the bed-aligned frame (u → SE, v → NE, metres).
  - `data/bed_results.json` — per bed: `monthly` (8 values, Mar–Oct, sun hours/day) and seasonal summaries.
  - `data/direction.json` — per bed, per month 3–10: sun hours split by time of day.
  - `data/cropshade.json` — hours a 6 ft crop in one bed takes from its neighbours on June 15 and August 15 (keyed by month).
  - `data/dsm.json` — 0.5 m height model (trees, house, shed) plus latitude/longitude.
  - `data/terrain.json` — walkthrough terrain, 99 shadow casters, bed footprints.
  - `site/sun.js` — NOAA solar position, US Eastern DST, ray-marched shadows (checked against pvlib).
  - `scan/scene.json` + `scan/baseColor_*.webp` — the Polycam scan (glTF).
  - `docs/garden-planner-plant-list.txt` — the plant library.
  - `unity/Assets/Garden/` — the stylized scene builder; reference for shapes, colours, materials.
- **Not yet in the repo as data:** the per-bed spring/summer/fall planting, plant → bed
  assignments, tray numbers and height classes. They exist only inside the design boards
  and the HTML templates. Phase 1 extracts them.

## Decisions (change these before starting if you disagree)

1. **Mac first, newest SDKs.** The Mac app targets the current macOS (27) and may use any
   modern framework: RealityKit for 3D, Swift Charts (including 3D charts), SwiftUI Metal
   shaders and `TimelineView` / `PhaseAnimator` / `KeyframeAnimator` for animation, MapKit
   for site context. Back-deploying is not a goal. `GardenKit` stays UI-free so the
   later iPhone app and a web client can reuse the data contract; they are not built yet.
2. **RealityKit for 3D** (`RealityView`), not SceneKit: it is Apple's current path, gives real
   directional-light shadows on both platforms, and leaves room for an AR "stand in the
   garden" mode on iPhone later. Fallback if stylized shading fights us: SceneKit.
3. **Stylized scene, not the raw scan**, matching the design and the Unity rebuild. The scan
   can be an optional toggle later (convert glTF → USDZ offline).
4. **Sun engine ported to Swift** from `site/sun.js`, with tests that compare against values
   produced by the JS version. Precomputed hours in `data/` stay the source for the charts;
   the Swift engine drives the live light direction and shadow simulation.
5. **Data bundled as JSON resources**, read-only in v1. Editing plants comes later (SwiftData).
6. **Design tokens:** background `#F2F2F7`, cards white radius 24, ink `#1C1C1E`, accent
   `#1F7A4D`, gold `#F2A900`; SF system font, rounded numerals. Sun ramp: ≥ 8.5 h `#F59A0B`,
   ≥ 6.5 `#F2C54A`, ≥ 4.5 `#DCCB8E`, ≥ 2.5 `#64718C`, below `#3A4663`.

## Prerequisite

Xcode 27.2 is installed (export `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`
for command-line builds). The user joined the paid developer programme on 2026-11-11, so
TestFlight, Developer ID/notarization and iCloud are available.

## Phases

### Phase 0 — Project skeleton (done, without Xcode)
- `data/` is a platform-neutral contract: `manifest.json` (contract version, files, sizes,
  SHA-256) plus JSON Schemas in `data/schema/`. `scripts/data/build_manifest.py` validates and
  rebuilds the manifest. A future iOS app uses GardenKit; a future web app reads `data/`
  directly. Neither is built yet.
- `app/Package.swift`: `GardenKit` (Foundation only), `GardenMac` (SwiftUI executable, runs
  with `swift run`), `GardenKitTests` (Swift Testing, 6 tests).
- `scripts/app/sync_data.sh` copies the contract into the package resources.
- Built and tested with Xcode 27.2 (the Command Line Tools alone lack the SwiftUI macro
  plugin, so `@State` and `#Preview` need Xcode). Selection (section, month) lives in the
  `@Observable` model so every screen shares it.
- Signed app (2026-11-11, paid developer account): `app/MacApp/Garden.xcodeproj` builds
  `Garden.app` (bundle id `net.elchert.garden`). Its app code is the package's
  `Sources/GardenMac` folder (a synchronized group, so `swift run` keeps working) and it links
  `GardenKit` from the local package. Automatic signing with the team in
  `app/MacApp/Signing.xcconfig`, hardened runtime, no sandbox (the app writes to the repo's
  `data/` folder and reads the token through `/usr/bin/security`). Build from the terminal:
  `xcodebuild -project app/MacApp/Garden.xcodeproj -scheme Garden -derivedDataPath app/.build/xcode -allowProvisioningUpdates build`.
- Still to do: the app icon (empty `AppIcon` set, Phase 7), Developer ID signing and
  notarization for copies on other Macs, and an iOS simulator runtime (Xcode > Settings >
  Components) before the iPhone phase.

### Phase 1 — Data layer (done)
- Contract 1.1.0 adds `data/planting.json` (per bed: height class, spring/summer/fall crop or
  resting with a note) and `data/plants.json` (the 15 placed plants: variety, family, tray,
  height, seed status, bed, season), each with a schema. Both were taken from the MacSeason
  and MacPlants boards; the scraped Garden Planner list is too garbled to parse reliably
  (split tomato records, a mislabelled tray 33), so it stays reference only. The user
  confirmed both lists on 2026-11-11.
- GardenKit: `SeasonPlan`, `Plant`, `HeightClass`, `GardenSeason`, `SunByTimeOfDay`,
  `CropShade`, and `Garden` (everything loaded, beds in natural order, `hours(bed, month:)`,
  `problems` for cross-file checks). `GardenStore.load()` returns it.
- The app's `@Observable GardenModel` holds the `Garden` plus the shared selection: section,
  bed, month and the season that month falls in.
- 14 tests pass: 13 beds, 8 months, A4 June = 9.32 h, frost Apr 28 / Oct 11, time-of-day bins
  sum to the total, crop-shade lookups, tall beds A1/A2/B1/B2, 15 plants.

### Phase 2 — Sun engine (done)
- `SunEngine.swift`: NOAA solar position with refraction, US Eastern DST, local time → UTC,
  day of year, sunrise / solar noon / sunset (upper limb on the horizon).
- `ShadowModel.swift`: decodes `dsm.json`, ray-marches direct sun through it (leaf-out
  curve for deciduous trees, glass lets 60 % through), `dailyHours` for any points, the
  bed sample points used by `compute.js`, and groups that can be switched off for what-ifs.
- `scripts/sun/fixture.js` dumps reference values from `site/sun.js` into
  `app/Tests/GardenKitTests/Fixtures/sun.json`.
- 7 tests: 128 positions (solstices and equinoxes every half hour, four arbitrary times)
  within 0.01°, DST transitions 2025–2028, sunrise/sunset within one second (June 21:
  5:37 AM – 8:37 PM), leaf curve, and the Swift shadow model reproduces `bed_results.json`
  to within 0.005 h (every bed in June, A4 every month). Removing the oaks adds sun.

### Phase 2b — Editing plants and planting (done, functional UI)
Requested 2026-11-11: a way to add, change and remove plants and their details, and the
season plan per bed.
- Storage is swappable: the app talks only to the `GardenRepository` protocol (GardenKit).
  - `FileRepository` saves into the repo's `data/` folder in the contract format; git is the
    history. Unchanged saves are byte-identical; `manifest.json` sizes and SHA-256 are rewritten.
  - `BundledRepository` is the read-only fallback when no writable checkout is found.
  - `PostgRESTRepository` (default when a token is set up) stores plants and the season plan
    in the `garden` database on the home server, served at api.elchert.net. Schema and
    functions: `db/001_garden.sql`; every save is one transaction and the replaced version
    goes to `garden_history`. Seed or overwrite from `data/` with `scripts/db/push_data.py`.
    `GARDEN_STORE=files` switches back to the folder. Beds, sun and terrain stay bundled.
- `GardenValidator` refuses bad edits (slug ids, duplicates, names, trays, unknown beds,
  empty slots, unplanned beds); the app keeps them in memory and shows the problem.
- Contract 1.2.0: plants gain optional `notes`.
- Mac UI: Plants table + inspector form, add/duplicate/delete, editable season grid,
  autosave (700 ms) with a toolbar status, and undo/redo through the window's undo manager.
- 26 tests pass. Still plain system styling: Phase 3 restyles these screens to the boards.

### Phase 3 — Mac shell and the three flat screens (restyle done; side-by-side check open)
Status: the board look is in. The board tokens, cards, pill segments and a shared
`GardenMap` live in `Theme.swift`. The shell is a custom sidebar with a hidden title bar
instead of `NavigationSplitView`, and the app is held to light mode as the boards are.
The sidebar holds nav (⌘1–4), a context card per screen and the save status. Each screen
is in its own file: `PlanView` (map, heat grid with arrow keys, inspector), `SeasonView`
(editable table, height map, summary) and `PlantsView` (a sortable custom table, editor,
placement map, bed card with time-of-day bars and the shade note). Editing, undo and
autosave are unchanged, and all 29 tests pass. Still to do: a side-by-side comparison
with the boards at 1440 × 900, and a full VoiceOver pass. The walkthrough is a
placeholder until Phase 4.

Original plan:
- `NavigationSplitView`: sidebar (Walkthrough, Plan and sun, Season, Plants, bed list with
  hours for the chosen month), content, inspector.
- **Plan and sun:** plan drawn with `Canvas` from `beds.json`, month segmented control,
  heat grid (8 × 13) with Swift Charts or a `Grid`, inspector with monthly bars.
- **Season:** 13-row table × three seasons, small plan coloured by height class, counts.
- **Plants:** `Table` of plants, bed highlight map, bed placement card with the
  time-of-day bars and the 6 ft shade note from `cropshade.json`.
- Selection is shared: picking a bed anywhere selects it everywhere.
- Done when: each screen matches its board side by side at 1440 × 900, VoiceOver reads bed
  cells as "Bed A4, June, 9.3 hours", and keyboard arrows move the selection.

### Phase 4 — 3D walkthrough with day simulation (the presentation piece)
- `RealityView` scene built in code from `terrain.json` + `beds.json`: ground, 13 beds with
  cedar frames and soil, tomato cages on tall beds, trees/house/shed from the caster list
  (shapes and palette borrowed from `unity/Assets/Garden/Editor/GardenStyle.cs`).
- Directional light driven by `SunEngine` for a chosen date and time; real cast shadows.
- Timeline: play/pause, scrubber, presets (Sunrise, 9 AM, Noon, 3 PM, 6 PM, Sunset), sky
  gradient that follows the sun, date picker (default June 21).
- Overlays: sun-hours colouring on bed tops, bed labels, shadows on/off.
- Camera: orbit and zoom, plus saved shots (overview, row A, row B, from the house).
- Click a bed → inspector, same as the other screens.
- Done when: a full day plays at 60 fps on this Mac, and the shadow on A4 at 2 pm on
  June 21 agrees with `direction.json` (the oaks take over after about 2 pm).
- **Status (2026-11-12): built.** `WalkScene` / `WalkView` in GardenMac, `Terrain` in GardenKit.
  - A4 check: the `a4AfternoonShadeMatchesDirection` test ray-marches the same terrain the
    scene draws; A4 is lit at 2 pm and shaded by 4:30 pm, and its 2–4 pm sun is within 0.5 h
    of `direction.json` (1.63 h). Offscreen renders agree.
  - Frame budget: `Garden --walk-snapshots <folder>` renders six stills plus a 240-frame
    June 21 day playback; 5.6 ms per frame at 1600 × 1000 on a debug build (about 178 fps).
  - Still to check on screen: the sky gradient behind the 3D view, labels, drag/zoom and
    click-to-select, live fps (`GARDEN_FPS=1`).
  - **2026-11-16:** trees are rounded crowns on trunks (GardenStyle palette), cones for
    pines, columns for arborvitae, with a crown-aware sun test that matches the grid (A4 on
    June 21: lit at 2 pm, shaded at 4:30 pm, 1.55 h from 2 to 4 pm against 1.63 h). Day
    playback about 4.8 ms per frame. Live-window checks still need a pass by eye (agents
    lack Screen Recording permission). Follow-up: smooth the spiky lawn and draw the house
    as a building instead of a heightfield.

### Phase 5 — Presentation extras ("wow")
In priority order; stop wherever time runs out.
1. **Present mode:** full screen, chrome hidden, large clock, arrow keys step the presets.
2. **Guided tour:** a scripted camera fly-through with captions (overview → sunniest bed →
   shadiest bed → why tall crops sit on the north-west side), one key to advance.
3. **Season time-lapse:** March → October, beds recolour by sun hours while crops swap in.
4. **Crop-shade what-if:** drop a 6 ft crop into any bed and watch neighbours lose hours,
   using `cropshade.json`.
5. **Year-long shadow sweep:** same time of day, date scrubbed across the year.
6. **Export:** render the day simulation to a movie file for slides as a backup.

*Status 2026-11-16:* all six built in the Mac app (Walkthrough menu, ⌥⌘P/G/L/Y/K/E); 61 tests pass. Window captures of the 3D scene come out blank, so only overlays were checked there; the exported movie frames show the scene. See docs/agents/STATUS.md.

### Phase 6 — iPhone
- Same `GardenKit`; `TabView` with Plan, Sun, Plants, Walk per the five iPhone boards.
- Reuse the RealityKit scene; touch orbit; timeline in a bottom sheet.
- Optional: AR mode placing the model on a table.

### Phase 7 — Finish
- App icon, Dark Mode pass, Dynamic Type on iPhone, Reduce Motion (no auto-play).
- README section on building the app; `scripts/app/sync_data.sh` documented.

*Status 2026-11-16:* Mac app: dark mode pass and Reduce Motion (nothing auto-plays at launch) done, plus a Real scan look for the walkthrough, a smoothed lawn, the house as a building, and the crop-shade month fix; 62 tests pass. App icon, Dynamic Type (iPhone, dropped) and the README section are not done. See docs/agents/STATUS.md.

### Phase 8 — Sun map and the new sections (2026-11-15; done 2026-11-16)
Done on `mac-app` (S1–S7): Sun map, Overview, Garden plan, Journal, Seed library, Season
calendar and Photos, with seeds, journal and photos imported once from gardenPlanner.
Deviations are logged in docs/agents/STATUS.md; screenshots in docs/agents/screens/.

Build the UX Pilot render `docs/design/sun-map/render.png` into the Mac app: the Sun map
replaces "Plan and sun", and the sidebar gains Overview, Garden plan, Journal, Seed
library, Season calendar and Photos. The full brief, with the render's placeholder values
called out, the steps S1–S7, the 1.3.0 contract additions and the questions for Adam, is
in [sun-map-build-brief.md](sun-map-build-brief.md). It replaces the five-step sun ramp
in decision 6 with a six-step scale once Adam agrees (question 7 there).

## Order and size

| Phase | Depends on | Rough size |
| --- | --- | --- |
| 0 Skeleton | Xcode installed | small |
| 1 Data | 0 | small |
| 2 Sun engine | 0 | small |
| 3 Flat screens | 1 | medium |
| 4 Walkthrough | 1, 2 | large |
| 5 Extras | 4 | medium, pick and choose |
| 6 iPhone | 3, 4 | medium |
| 7 Finish | all | small |
| 8 Sun map and sections | 3 | large, in steps S1–S7 |

Phases 1 and 2 are independent. If the presentation date is close, go 0 → 1 → 2 → 4 →
Present mode → guided tour, and do Phase 3 afterwards.

## Open questions for the user

1. When is the presentation, and will it run from this Mac? (Decides how much of Phase 5 fits.)
2. Stylized scene only, or also a toggle to the real scan?
3. Are the plant and season lists in the design correct as shown, or should they be
   re-read from the Garden Planner export?
4. Is editing plants in the app needed for v1, or is read-only fine?
