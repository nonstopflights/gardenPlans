# Agent status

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
