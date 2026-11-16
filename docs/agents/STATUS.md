# Agent status

## Phase 8 S2: Shell (mac-app)

**Done.** Built to `docs/sun-map-build-brief.md` sections 3 and 8:

- `NavigationSplitView` with the nine-section sidebar (symbols, Plants badge), a header with the season menu, and a footer with the scan card, save status and the Settings gear. Unbuilt sections (Overview, Garden plan, Journal, Seed library, Photos) show a `ContentUnavailableView`.
- Season calendar is the old Season screen with `FrostCard`; `PlantCounts` moved into Plants; `BedSunList` left the sidebar.
- Sun map: month segmented picker, compact date picker, "3D view" and the inspector toggle in the unified toolbar; the bed inspector is a real `.inspector` (300 to 320 pt).
- View menu: sections on ⌘1 to ⌘9, Show/Hide Inspector ⌥⌘I. Garden menu: Next/Previous Bed ⌥⌘→/←, Next/Previous Month ⌘] ⌘[, Play/Pause Space, Export Sun Hours… ⌘E. Full screen ⌃⌘F is the system item.
- Settings (⌘,): storage (automatic or files), units (ft or m, wired to the plan's surroundings labels), and the day the Sun map opens on.
- The window frame and last section are restored. `.hiddenTitleBar` is gone.

`swift test`: 49 tests in 8 suites pass.

**Heat field timing (Debug).** Before: 11.7 s for the June 15 field and bed hours (9 to 40 s reported). After: a coarse 1 m field at 30-minute steps appears in about 1.6 s. A 0.5 m, 15-minute field follows in four strips in the background, then coarse fields for each stored month's 15th (about 1 s each). Stored bed hours are untouched; live hours are only computed for days other than the 15th. Set `GARDEN_TIMING=1` to log the timings.

Screenshots (`docs/agents/screens/s2/`): `sun-map-light-1440.png`, `sun-map-dark-1440.png`, `sun-map-light-1180.png`, and `placeholder-{overview,gardenPlan,journal,seeds,photos}.png`.

### Deviations and why

- **The screenshots show a blank sidebar list and an empty inspector column, and in dark mode a white sidebar.** These are capture artefacts, not missing UI. A view-tree dump shows all nine row views and the inspector's hosting view laid out at the right frames. `cacheDisplay` does not draw nested hosting views or sidebar vibrancy. `WindowSnapshot` now tries `screencapture -l <window>` first, which shows the real window, but it needs Screen Recording permission. Without it, the snapshot falls back to `cacheDisplay`. Check the sidebar and inspector by eye, or grant the permission and rerun the snapshots.
- **3D walkthrough stays in the sidebar** as the ninth row. The HIG would put it as a toolbar-only mode; the brief lists it as a section and ⌘9 depends on it.
- **The walkthrough keeps its own floating `BedInspector`** (now in `WalkView.swift`) instead of `.inspector`. It floats over the 3D view and hides with Present; a column would shrink the scene.
- **The toolbar title is removed** (`.toolbar(removing: .title)`) because the month picker is the toolbar centre. The `.navigationTitle` is kept for the Window menu and accessibility.
- **No Journal or Seed library badges yet.** Their counts arrive with the S3/S4 GardenKit types.
- **Next/Previous Bed use ⌥⌘ arrows.** Plain arrows still move bed and month while the Sun map has focus; the menu needs a modifier so it does not take arrows from text fields.
- **Space is the Play shortcut only on the Sun map.** Elsewhere it is disabled so typing a space is never taken.
- **A storage change applies on the next launch.** The repository is chosen once at start.
- **The coarse heat field is blockier for about 1.5 s** until the fine field lands. The 1180 and 1440 screenshots may show it, since the snapshot timer can fire first.

### For other agents

- GardenKit speed-up (not done here; GardenKit is another agent's area): `ShadowModel.sunlit()` builds `String(g)` for `disabled.contains` for every group on every ray step. Precomputing the enabled group list once per model would cut Debug field time a lot.

## Phase 8 S1: Sun map screen (mac-app)

**Done.** The screen is built to `docs/sun-map-build-brief.md` sections 1, 4, 5, 6.1, 8 and 9. It has:

- the tiles;
- a plan card with surroundings, a live heat field, beds and a north arrow;
- a time strip with Daily total and At a time modes, play, and a 5-minute slider;
- a bed inspector with:
  - monthly bars with a full-sun rule,
  - when the sun hits,
  - growing this season,
  - a light note,
  - actions;
- what fits where;
- a season grid with CSV export (⌘E).

The 9.2 tests are in `app/Tests/GardenKitTests/SunMapTests.swift`. The full suite passes: 42 tests.

Screenshots at 1440 × 900:

- `docs/agents/screens/s1/sun-map-light.png`
- `docs/agents/screens/s1/sun-map-dark.png`

### Deviations and why

- **Colours are in code, not an asset catalog.** The SPM target has no catalog. `Color(light:dark:)` and `Color(standard:highContrast:)` use dynamic NSColor providers in `Theme.swift`. The six-step scale comes from `SunScale` in GardenKit and is exposed through Theme.
- **The inspector is a 320 pt column inside the scroll view, not `.inspector`.** `SunMapInspector` is self-contained, so S2 can move it into `.inspector` unchanged.
- **The header holds the month picker, the date picker and "3D view" until S2.** S2 moves them to the toolbar. Menus are also S2. For now, ⌘[ ⌘] ⌘E and space work through hidden buttons.
- **Tiles use four equal columns** so the row fills at both 1180 and 1440 wide.
- **"All plants" opens Plants without a bed filter.** The Plants screen has no filter yet.
- **"Updated…" lines are hidden**, as Adam decided.
- **The light note shows only the first sentence.** The second sentence in the brief relied on placeholder data.
- **Beans are not listed in What fits where.** There is no bean family in `plants.json`.
- **Units are feet in labels.** There is no units setting yet.
- **Dark mode is on.** ContentView had `.preferredColorScheme(.light)`, which is now removed. The section title is "Sun map".
- **The old `BedInspector` is kept** at the end of `SunMapInspector.swift`, because `WalkView.swift` still uses it.

### Data notes

- **Data contract 1.3.0.** `data/sun_needs.json` holds only the five starter values. Its schema and the manifest are in commit 5fbff84.
- **Stored hours are for the 15th of each month.** Any other date is computed live from the ShadowModel. The heat field is 0.5 m cells at 15-minute steps, computed off the main actor and cached per day.
- **A4 in June:** the sun hits from about 6:44 AM to 3:47 PM. The test checks the first sun is before 10 and the last sun is between 14 and 16.5.
- **Nothing is hard-coded from the "placeholder or wrong" table.**

### For other agents

- **Walk agent:** `Theme.sunHex` in `WalkView` still uses the old five-step ramp. It should return `SunScale.hex(hours)` so the walkthrough matches the six-step scale. I did not edit the Walk files.
- **Debug-build speed:** the heat field took more than 9 s and less than 40 s on first load, using all cores. Release builds should be much faster. If it is still slow, use a coarser step or resolution.
- **Screenshot hook:** `WindowSnapshot.swift` takes in-process window snapshots, so no screen-recording permission is needed. It reads four environment variables:
  - `GARDEN_WINDOW_SNAPSHOT=/path.png`
  - `GARDEN_WINDOW_SIZE=WxH`
  - `GARDEN_SNAPSHOT_DELAY=40`
  - `GARDEN_APPEARANCE=dark|light`

## Phase 8 S3–S5: Seed library, Journal, Photos (2026-11-16)

Built: `SeedLibraryView.swift`, `JournalView.swift`, `PhotosView.swift`, editing in `LibraryModel.swift`. Sidebar badges show seed and entry counts. Screenshots (light and dark, 1440x900) are in `docs/agents/screens/s3-s5/`.

- **Seed library:** sortable `Table` (crop, variety, family, height, status, photo count), toolbar search, status filter (All / On hand / Wanted / Used up), Add Seed, Delete (key, context menu, inspector). The 340 pt right column edits the packet (autosave, undo coalesced per field) and shows its photos, with "Show in Photos".
- **What fits where now reads the seed library** (`Garden.seedFits`, new additive GardenKit helper in `SeedFits.swift`, tests in `SeedFitsTests.swift`). Families come from seeds on hand or wanted; used-up packets are left out; varieties list only seeds on hand. **Beans now appear** (all bean seeds are "want"), with "None on hand · wanted". Height is the tallest of the family's seeds and placed plants.
- **Journal:** entries newest first, bed filter, New Entry (⇧⌘N). A new entry is a **draft held in the model** (`journalDraft`) and joins journal.json only on "Save entry" (⌘S while the draft shows); Discard drops it. Saved entries edit in place with autosave/undo. Photos attach by importing files or choosing existing photos. The Sun map inspector's "Journal entry" button and "New journal entry" menu item now open a draft for the selected bed.
- **Photos:** grid grouped by day; filters "Your photos / Catalog / All" (catalog = has `source`), bed and seed. Import… (⇧⌘I, file panel) or drag files onto the grid: files are copied into `media/photos/` as `{id}.{ext}` and appended to photos.json in one undo step; the date comes from EXIF, else file creation date. The current bed/seed filter is applied to imports. Space toggles Quick Look (arrows move); double-click also opens it. Inspector edits caption, date, bed, seed.

### Deviations

- **GardenMacApp.swift model generalised:** one `commit(plants:planting:seeds:journal:photos:)` path, one undo snapshot of all five files, a dirty set per file; save retries files whose validation depends on another file still pending. New state: `selectedSeed`, `selectedEntry`, `journalDraft`, `journalBed`, `photosFilter`.
- **Removing a photo keeps its file** in media/photos/ so Undo works; it is removed from photos.json and any entry's `photos`. Deleting a seed clears that seed from plants, photos and entries (one undo step).
- **Server storage:** photo files always go to the checkout's `media/photos/` (no upload path yet).
- **Seed library uses SwiftUI `Table`**, not the Plants screen's custom card list, for built-in sorting and multi-select.
- **Right columns are plain 320/340 pt columns**, not `.inspector`, like the Sun map.
- The own-photo data has no beds yet, so the bed filter on "Your photos" is empty until photos are tagged.
- Commits S3 and S4 don't build alone (the views share `PhotosView.swift` helpers and ContentView routes all three); the S5 commit builds.

## Phase 8 S6–S7: Garden plan, Overview, faster shadow test (2026-11-16)

Built: `GardenPlanView.swift`, `OverviewView.swift`, shared plan layers in `PlanLayers.swift`. Screenshots (1440x960, light and dark, plus the plan with the scan on and the Sun map for comparison) are in `docs/agents/screens/s6-s7/`.

- **Garden plan (S6):** read-only measured plan after `site/plan.template.html`: beds to scale with outside sizes (ft′ in″ or metres, from the Units setting), fences with posts, brick path, dashed work area, the template's six dimension lines, context labels, surroundings from dsm.json (same layer as the Sun map), north arrow and a 20 ft / 6 m scale bar. Toolbar toggles "Scan underlay" and "Dimensions" (stored in `gardenPlanScan`, `gardenPlanDimensions`). Clicking a bed, or a row of the bed schedule table below, sets `model.selectedBed` app-wide. Beds have accessibility labels such as "Bed A4, 8′ 0″ by 4′ 5″".
- **Overview (S7):** cards that open their section: Daylight today (SunEngine, today's date), Beds in full sun (stored hours for this month), Planned for the season (`SeasonPlan`), Plants (counts by height, seeds still needed), Latest journal (3 newest), Latest photos (4 thumbnails, decoded off the main thread with ImageIO), Data problems (only when `garden.problems` is not empty). Each card has an empty state; no placeholder numbers.
- **Faster shadow test:** `ShadowModel` keeps a table of the enabled obstruction groups and their highest top, rebuilt only when `disabled` changes, and stops each ray once it is above that height. Debug build, files store, June: coarse field 1.74 s to 1.29 s, fine field 7.8 s to 6.5 s after coarse, all stored months 18.5 s to 15.3 s from launch. Results unchanged (`monthlyHoursMatchTheStoredResults` passes).

### Deviations

- **Scan underlay is not bundled.** `docs/ortho_uv.png` is read from the checkout: first beside the data folder (`FileRepository.root/../docs/`), then from the source checkout (`#filePath`). If neither is found the toggle is disabled with a tooltip. Bundling would need Package.swift and Xcode project resource edits.
- **Sun map refactor:** its surroundings, labels and north arrow moved unchanged into `PlanLayers.swift` (`PlanSurroundings`, `PlanSurroundingLabels`, `PlanNorthArrow`) so both plans share them. The Sun map looks the same.
- **Beds in full sun, out of season:** the plan stores March to October only. In November the card shows the last stored month (October 15) and says so, rather than a number for a month with no results.
- **Bed lengths use a precise formatter** (`LengthUnit.planLength`, ft′ in″ or 2-decimal metres) because `LengthUnit.format` rounds to whole feet or metres.
- **Fences, path, work area and dimension placements** are constants copied from plan.template.html (`PlanSite`), as they are not in the data files.
- The "Arborvitae and hydrangea border" label from the template is left out: the height model's "Back arborvitae border" label covers the same row.
- The Overview's photo folder: `FileRepository.photosFolder` for the files store, else the checkout's `media/photos/`.

## Sharper scan underlay and USDZ scan (2026-11-16)

Source: the original Polycam export `scan/original/11_5_2026.glb` (36 MB, gitignored). Same 7 meshes and 80,205 verts as `scan/scene.json`, no node transforms, 4096 px JPEG textures.

- **`scripts/scan/ortho.py`** renders the GLB straight down in the bed frame (scan x = u, scan −z = v) with a z-buffer on interpolated height (top-most surface wins) and bilinear texture sampling. Output `docs/ortho_hi.webp`: 7200 × 3200 px, 200 px/m (5.1 px/in), 5.8 MB, transparent where there is no scan. Extent u −22…14, v −20…−4, top-left = (u −22, v −4): exactly `PlanScan.extent` and plan.template.html's image, so no placement constants changed. About 20 s.
- **Alignment:** `--compare docs/ortho_uv.png` downsamples to 1080 × 480 and phase-correlates: best shift (0, 0) px, coverage agreement 99.2 %, mean colour difference 10.8/255. Before/after app screenshots (scan and dimensions on, light and dark) and a bed close-up are in `docs/agents/screens/scan-hi/`; bed outlines sit on the scanned bed rims as before.
- **GardenPlanView:** `PlanScan.load` prefers `docs/ortho_hi.webp`, then `docs/ortho_uv.png`. The A2 length label ("8′ 0″") moves 0.75 m down its line (`Dimension.labelAlong`) so it no longer touches bed R's label.
- **`scripts/scan/to_usdz.py`** (usd-core) writes `scan/original/garden_scan.usdz` (gitignored): 38.0 MB, 7 meshes, 128,607 triangles, UsdPreviewSurface with the original 4096 px JPEGs stored unchanged (falls back to 2048 px if over 40 MB). `usdchecker --arkit` passes; RealityKit `Entity(contentsOf:)` loads it in 1.6 s with 7 model entities, bounds x ±22.43, y ±2.92, z ±20.20 m.
- **Placing the USDZ in WalkScene:** same origin and heights as terrain.json (scan ground beside beds A1–A4 is within 0.05 m of their `g`), so only `orientation = simd_quatf(angle: -43° in radians, axis: [0, 1, 0])` (= `WalkFrame.bedYaw`), position zero. Checked: bed A2's centre lands at world (−12.96, 0, 3.31), the same as `WalkFrame.world(u: -7.22, v: -11.26)`.

### Deviations

- **WebP, not PNG/JPEG,** for `ortho_hi`: the underlay needs transparency (like ortho_uv.png) and an RGBA PNG at this size would be about 40 MB. NSImage reads WebP natively.
- **Built and screenshotted in a scratch git worktree** at HEAD 77fa30d plus this change, because the working tree had the Phase 5 agent's unfinished Walk/present edits, which did not compile at the time. `swift test` there: 61 tests pass.
- The packager prints harmless "Failed to resolve reference @0/scan_N.jpg@" warnings; the USDZ contains and resolves all seven textures.
- The 7200 px image decodes to about 90 MB in memory when the underlay is on. Not profiled.
- Not wired into the 3D view (as asked). The USDZ was not viewed visually, only loaded and measured.

## Mac app Phase 5 — presentation extras (2026-11-16)

All six items built on `mac-app`: 5b18472 (present mode), bc7f10a (GardenKit what-if by month), 73a9c91 (tour, season time-lapse, year sweep, what-if; Walkthrough menu), eaa3cdd (day movie). `swift test`: 61 tests pass. Screens in `docs/agents/screens/phase5/`.

- **Present** ⌥⌘P: full screen, sidebar and toolbar hidden, 84 pt clock, ← → step the six presets, space plays, Esc leaves. **Tour** ⌥⌘G: four stops from the data (overview, sunniest, shadiest, sunniest tall-crop bed with the north-west shadow share computed from the sun path); space or → advances. **Season time-lapse** ⌥⌘L: March to October in 16 s, bed hours blend between stored months, crops swap by season. **Year sweep** ⌥⌘Y: same clock time, January 1 to December 31 in 24 s. **What-if** ⌥⌘K: a 6 ft block in the selected bed (default A3), labels and soil colours show the neighbours' reduced hours; ← → moves it. **Export Day Movie…** ⌥⌘E: sunrise to sunset, 12 s, 1280×720 H.264 .mov, from the current camera with the layers and crops on screen and a date/clock pill; `Garden --walk-movie <file>` renders June 21 headless (about 8 s).
- **Reduce Motion:** lapse and sweep do not auto-play; when played they step every 1.5 s, and camera moves cut instead of flying.

### Deviations

- **cropshade.json is keyed by month (6 = June 15, 8 = August 15), not crop height.** Every entry is a 6 ft crop filling the bed. The what-if uses June figures (August when the walkthrough month is August or later); other months have no data. **Pre-existing bug, not fixed:** `PlantsView` shadeNote and the manifest read those keys as heights in feet.
- Crops per season come from `Garden.cropHeights(season:)`: tallest placed plant, else the bed's own (summer) height class. Beds with crop "None" or resting are now bare in the normal view too.
- Items 2–5 went into one commit (they share the feature state and key handling).
- What-if is ⌥⌘K because ⌥⌘H is the system's Hide Others.
- In snapshot runs present mode stays windowed (no full-screen transition).
- **Window captures show the RealityKit scene blank** (sky gradient only) for present, tour, lapse, sweep and what-if; their SwiftUI overlays, captions, labels and hours were checked, the 3D content in those screens was **not** verified. The what-if capture also has a black sidebar (cacheDisplay fallback). The movie's offscreen RealityRenderer frames do show the scene (`movie-0654.png`, `movie-1308.png`: beds coloured by June hours, crops, tree shadows moving), so the scene, crops and soil colours render, but the live window's lapse, sweep and what-if block were not seen in 3D.
- The movie background is a flat sky colour (midpoint of the window's gradient) rather than a gradient. The export panel (NSSavePanel) and progress badge were built but not exercised by hand; only the headless path was run.

## Mac app Phase 7 — finish pass (2026-11-16)

Five items on `mac-app`: f5baa9d (Real scan toggle), 09b9f74 (smooth lawn, house as a building), d15f58d (crop-shade months), 7efaa3e (dark mode), db109a8 (Reduce Motion). `swift test`: 62 tests pass. Screens in `docs/agents/screens/phase7/`.

- **Real scan** (toolbar Stylized / Real scan, Walkthrough ▸ Real Scan ⌥⌘R): loads `scan/original/garden_scan.usdz` (about 1 s, async, loading badge) in place of the modelled ground, trees and sheds; the beds and crops stay. Disabled with a tooltip when the file is missing. Movie export follows it; `--walk-movie` / `--walk-snapshots` take `--real-scan`.
- **Lawn and house:** the drawn lawn is smoothed (building cells filled from neighbours, 5×5 median, 3×3 mean; display only, sun maths untouched). The house is a box with a gable roof over its dsm.json footprint (minimum-area rectangle, ridge from the group's top).
- **Crop shade:** cropshade.json is read as months (June 15, August 15) of a 6 ft crop. The Plants shade note (tall plants only) names the worst-hit neighbour each month. Schema, manifest and a test updated. This fixes the pre-existing bug noted under Phase 5.
- **Dark mode:** resting season cells, the "Resting" chip and unplanted height chips had light fills with light text; they now use dark-aware colours.
- **Reduce Motion:** nothing auto-plays at launch. Sun map play and walkthrough lapse/sweep already refused auto-play; the Sun map field's fade-in at launch (and on date change) is now off, and turning Reduce Motion on stops the walkthrough's play.

### Deviations

- The scan uses a lit diffuse material (photo texture, roughness 1, no specular), not "emissive photo + lit share": RealityKit's offscreen renderer ignores emissive textures. Faces in shade read darker than the photo (photo shade plus simulated shade). With trees hidden in scan mode the oak shadows go too.
- The house box is display only; shadows still come from the heightfield.
- The live window's Real scan picker and menu toggle were built but not seen working (window captures show RealityKit blank); the scan was checked through `--walk-snapshots --real-scan` and `--walk-movie --real-scan`.
- Dark captures show the sidebar list, status card, toolbar month picker (Sun map) and search fields (Plants) as white blobs; these are AppKit controls the capture does not draw, so their dark look was not verified.
- Reduce Motion was audited in code; the system setting was not toggled for a live check.
