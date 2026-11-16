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
