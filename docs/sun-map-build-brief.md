# Mac app: Sun map and the new sections — build brief

Date: 2026-11-15 · Branch: `mac-app` · For: Claude Code on the Mac
Render: `docs/design/sun-map/render.png` (and `render.pdf`, the UX Pilot export)

Build the screen in the render into the native Mac app, and add the sections its sidebar
shows. Read `docs/garden-app-plan.md` and `docs/mac-app-agent-brief.md` first. Their
decisions, the HIG stance and the build and test commands still hold unless this brief
changes them. This brief was written without running Xcode, so nothing in it has been
compiled: treat the Swift names of new things as suggestions and the names of existing
things as checked against the code on 2026-11-15.

## 1. What the render is, and what it is not

It is a web-style mockup (white custom sidebar, monospaced numerals, avatar, a site URL).
The Mac app keeps its own stance: where the render and the HIG disagree, follow the HIG
and log the difference in `docs/agents/STATUS.md`.

The numbers in the render fall into two groups.

**Real, matches `data/`:** all 104 heat-grid values, the bed hours for June, bed A4's size
(2.43 × 1.35 m), the monthly bars for A4, and the obstruction heights (oaks 55 ft, back
fence trees 30 ft, white pines 65 ft, giant arborvitae 35 ft, house 18 ft, tree beside the
shed 50 ft, all equal to `dsm.json` group `top` in metres).

**Placeholder or wrong. Never hard-code these; compute or read them:**

| In the render | What the data says | Do this |
| --- | --- | --- |
| Sunniest bed B6 9.8 h | June: A6 9.78, B6 9.75 | Rank on stored values; A6 wins. Show both ids if they tie at two decimals. |
| Daylight 14.9 h, 5:40 AM – 8:35 PM | `SunEngine.day` gives about 5:37 AM – 8:37 PM on June 21 (tested) | Use `SunEngine.day` for the chosen date. |
| When the sun hits 6:13 AM – 3:31 PM | Not stored | Compute (section 4.6). |
| Plants 64, Journal 212, Seed library 138 | 15 plants; no journal or seed data exists | Show real counts. No badge when the count is 0. |
| Onion "Walla Walla", cover crop "Buckwheat" | A4 summer in `planting.json`: "Onions until mid-July, then rest" | Show the bed's real slot and placed plants. |
| Sungold, San Marzano, Jimmy Nardello, Provider, Lacinato, Bright Lights, Salanova | None are in `plants.json` or the Garden Planner list (only Dragon Tongue is) | Use the real seed library (section 6.2). |
| Tomatoes suggested for A6, B6, A5, B5 | README: tall crops go in A1, A2, B1, B2 only | Filter by height class (section 4.7). |
| "41 obstructions modeled" | `dsm.json` has 12 groups; `terrain.json` has 99 casters | Show the group count (12). |
| "Updated Nov 2" | No scan date in the contract | Add `scan.capturedOn` to `site.json` once Adam gives the date; hide the line until then. |
| Season "2026 · Summer" | `planting.json` is the 2027 plan | Show the plan's year. |
| `plants.elchert.net`, avatar | The app has no account; its server is `api.elchert.net` | Show `site.name` and `site.place`. No avatar, no URL. |
| "Jun" beside date 06/21/2026 | Stored monthly hours are for the 15th of each month, 2026, 15-minute steps (`scripts/sun/compute.js`) | See the month and date rule in 4.2. |

## 2. Scope and order

Everything in the render, in this order. Each step builds, passes all tests and is
committed on its own before the next starts.

| Step | What | Contract |
| --- | --- | --- |
| S1 | Sun map screen replaces "Plan and sun" | 1.2.0, no change |
| S2 | Shell: `NavigationSplitView`, the render's sidebar, toolbar, inspector | no change |
| S3 | Seed library and real "What fits where" | 1.3.0 |
| S4 | Journal | 1.3.0 |
| S5 | Photos | 1.3.0 |
| S6 | Garden plan (measured plan) and Season calendar (today's Season screen) | no change |
| S7 | Overview | no change |

If the shell agent has already rebuilt the window on `NavigationSplitView`, S2 shrinks to
the sidebar list. As of this brief the code still has the custom sidebar and
`.windowStyle(.hiddenTitleBar)` in `ContentView.swift` and `GardenMacApp.swift`.

Only the Sun map has a render. S3 to S7 below give the least each section must do so the
Sun map's links land somewhere real. Do not polish them past that until Adam supplies a
render or approves the layout.

Not in scope: the web app in `docs/superpowers/` (see question 1), the iPhone app, new
sun-model work, tree-height changes, pushing to GitHub.

## 3. Shell (S2)

### Sidebar

`NavigationSplitView` with a `List(selection:)` on the system sidebar material. Items, in
the render's order, with SF Symbols:

| Item | Symbol | Screen | Badge |
| --- | --- | --- | --- |
| Overview | `house` | new, S7 | none |
| Sun map | `sun.max` | `PlanView` rebuilt, S1 | none |
| Garden plan | `square.grid.2x2` | new measured plan, S6 | none |
| Plants | `leaf` | `PlantsView`, unchanged | `plants.count` |
| Journal | `book` | new, S4 | entry count |
| Seed library | `archivebox` | new, S3 | seed count |
| Season calendar | `calendar` | `SeasonView`, renamed, S6 | none |
| Photos | `photo.on.rectangle` | new, S5 | none |
| 3D walkthrough | `figure.walk` | `WalkView`, unchanged | none |

The render has no walkthrough row and reaches it only from the "3D view" button. Keep the
row (a primary destination belongs in the sidebar and ⌘-number restore stays simple) and
keep the button too. Log this as a board difference.

`Section` in `ContentView.swift` grows to these nine cases. Shortcuts ⌘1 to ⌘9 in the
list's order, in the View menu.

- **Header:** `site.name`, then `site.place` in secondary text.
- **Season picker:** a `Menu` under the header reading "2027 · Summer" (plan year, then
  `model.season`). Choosing a season moves `monthIndex` to that season's first month with
  data (spring → March, summer → June, fall → September) only if the current month is
  outside it. One year until more than one plan is stored.
- **Scan card** (sidebar bottom): "13 beds, 12 obstructions modeled" from `beds.count` and
  `heightModel().groups.count`. Leave out "Updated …" and "Rescan backyard" until question
  5 is answered; no dead links.
- **Footer row:** place name and a gear button that opens Settings (⌘,). Keep the existing
  `SaveStatus` above it.
- The per-screen context cards (`BedSunList`, `FrostCard`, `PlantCounts`) leave the
  sidebar. `FrostCard` moves into Season calendar; `PlantCounts` into Plants; `BedSunList`
  is replaced by the Sun map itself.

### Toolbar and inspector

- Unified toolbar on the Sun map: a segmented `Picker` for Mar to Oct, a compact
  `DatePicker`, and a "3D view" button (`cube`) that sets `model.section = .walk`.
- The right column in the render (bed card, then "What fits where") is an `.inspector`,
  toggled with ⌘⌥I, default width 300, scrolling as one column.
- Light and dark appearance both work; drop `.preferredColorScheme(.light)`.

## 4. Sun map (S1)

Rebuild `PlanView.swift` (rename the type to `SunMapView`, keep the file owner). Keep the
existing arrow-key handling (left/right bed, up/down month) and every VoiceOver label.

### 4.1 Sun scale (replaces `Theme.sunFill`, `sunText`, `sunLegend`)

One scale for the whole app, so the walkthrough's bed colouring changes with it. Colours
sampled from the render:

| Hours | Fill | Text | Name |
| --- | --- | --- | --- |
| 0 to <2 | `#312E81` | white | Shade |
| 2 to <4 | `#7C83F0` | white | Part shade |
| 4 to <6 | `#FDE68A` | ink | Part sun |
| 6 to <8 | `#FBBF24` | ink | Full sun |
| 8 to <10 | `#F97316` | ink | Full sun |
| 10 and up | `#E11D48` | white | Full sun |

Put them in the asset catalog with dark variants and check each text and fill pair for
4.5:1 contrast under Increase Contrast. "Full sun" means 6 h or more everywhere in the app
(`Theme.fullSunHours = 6`). The legend strip sits under the plan with the caption
"Shade <2 · part shade 2–4 · part sun 4–6 · full sun 6+".

The page background in the render is `#F5F5F4` and its green is `#059669`. Keep the app's
existing `Theme.background` and `Theme.green`; do not retint.

### 4.2 Header, month and date

- Eyebrow: "39.93° N · 76.28° W · Eastern time" from `site.latitude`, `site.longitude`
  (two decimals, N/S and E/W from the sign) and `site.timeZone`.
- Title "Sun map", subtitle "Direct sun per bed, from your LiDAR scan".
- **Rule for month and date.** The model gains `var date: (year, month, day)`, default
  the 15th of `model.month` in 2026.
  - Picking a month sets the date to the 15th of that month. Every hours figure then
    comes from the stored `bed_results.json` (`garden.hours(_:month:)`), so the screen
    agrees with the tests to the digit.
  - Picking another day in the date picker keeps the month in step and switches bed hours,
    the heat field, daylight and the "when the sun hits" strip to live values from
    `ShadowModel` for that day. The heat grid always shows stored monthly values.
  - The date picker is limited to March 1 to October 31.

### 4.3 Stat tiles

Four cards in one row, wrapping to two rows under 900 pt of content width.

| Tile | Value | Caption |
| --- | --- | --- |
| Beds in full sun | count of beds with hours ≥ 6, "/ 13" | "6+ hours of direct sun" |
| Sunniest bed | id and hours, highest for the month | "Most light {window}" from the largest `SunByTimeOfDay.bins` entry |
| Shadiest bed | id and hours, lowest | same, for that bed |
| Daylight | `SunEngine.day(...).length` in hours | "↑ sunrise · ↓ sunset" as clock times |

The render's captions ("East end, first morning light", "Under the shed tree canopy") are
not derivable; use the window caption. Clicking the sunniest or shadiest tile selects
that bed. Numbers use `.contentTransition(.numericText())`.

Checks from the stored data (15th of the month):

| Month | Full sun | Sunniest | Shadiest |
| --- | --- | --- | --- |
| Mar | 7 / 13 | A2 7.99 | B6 3.29 |
| Jun | 13 / 13 | A6 9.78 | A1 6.58 |
| Sep | 5 / 13 | A2 6.70 | B6 1.66 |
| Oct | 0 / 13 | A1 4.87 | B4 1.23 |

### 4.4 Plan card

Title "{Month} sun on the plan". Subtitle "Daily total · up is north-east, morning sun
from the right" (true for the bed frame: u runs south-east to the right, v north-east up).
A segmented control: Daily total | At a time.

Layers, bottom to top, all in the u/v frame through `GardenMap.Frame`:

1. **Surroundings**, drawn from `dsm.json`: for each group, the cells whose `grp` value is
   that group, converted from east/north to u/v by inverting the formula in
   `site.json` `bedFrame.note`, filled as a soft grey shape and labelled
   "{group name} · {top} ft" (or metres, by the units setting). Draw shed and greenhouse
   as outlined rectangles and the arborvitae border as a row of circles, as the render
   does. Widen the frame so the house, shed and tree labels fit; beds stay to scale.
2. **Heat field** over the garden rectangle: `ShadowModel.dailyHours` on a 0.5 m grid of
   points at z = 0.5 (the height bed samples use), coloured with the sun scale and blurred
   lightly. Compute off the main actor, cache by date, show the beds straight away and
   fade the field in when ready.
3. **Beds** from `GardenMap`, filled by the sun scale, label id plus "9.3 h". Selected bed
   gets the ink outline and lift it has today.
4. **North indicator** top right: an arrow rotated 43° counter-clockwise from up
   (`bedFrame.vBearingDegrees` is the bearing of "up").

Month changes animate fills with `.easeInOut(duration: 0.35)` as now.

### 4.5 Time strip ("At a time")

Below the plan: a play button, a small sun-arc glyph (the dot's height follows
`SunEngine.position(...).altitude`), a headline, and a `Slider` from 5:00 AM to 9:30 PM in
5-minute steps with ticks at 5a, 8a, 11a, 2p, 5p, 8p, 9:30p.

- In Daily total the headline reads "Daily total" with "Drag to see shade by hour"; moving
  the slider switches to At a time.
- In At a time the headline is the clock time. The field shows sunlit against shaded for
  that instant (`ShadowModel.sunlit` per grid point), each bed shows the share of its
  sample points in sun, and the legend becomes two swatches (sun, shade).
- Play runs the day in about 12 seconds and stops at the end. Space toggles it while the
  Sun map has focus. With Reduce Motion on, play is disabled and the slider still works.
- Playback never blocks selection or the month picker.

### 4.6 Bed inspector card

From top: bed chip (sun-scale fill), "Bed A4", a pill with the scale name ("Full sun"),
"{height class} crops · {bed.sizeText}", a "…" menu (New journal entry, Show in 3D, Copy
sun hours), the big number with "hours of sun a day in {Month}".

- **Monthly bars:** Swift Charts `BarMark` for Mar to Oct in sun-scale colours, the
  selected month outlined, y axis 0, 3, 6, 9, a dashed `RuleMark` at 6 labelled
  "full sun". Clicking a bar picks the month.
- **When the sun hits:** 32 half-hour cells from 5:00 AM to 9:00 PM. A bed is "in sun" at
  a time when at least half of `ShadowModel.samplePoints(for:)` are sunlit (mean of
  `sunlit` ≥ 0.5). A cell is filled when the bed is in sun at its midpoint. The label on
  the right is the first and last minute in sun, scanned at 1-minute steps, as
  "6:13 AM – 3:31 PM" style clock times. Gaps in the middle of the day show as empty
  cells. Axis labels 5a, 9a, 1p, 5p, 9p.
- **Growing this season:** the bed's `SeasonPlan` slot for `model.season` first, then one
  row per plant in `garden.plants(in:)` for that season (name, variety). Each row opens
  that plant in Plants. "All plants" opens Plants filtered to the bed. Empty state:
  "Nothing planned".
- **Light note:** one sentence from `direction.json`: "Light is mostly
  {morning | midday | afternoon} sun from the {compass point of az}." Morning when the
  first two bins hold the most hours, afternoon when the last two do. Leave out the
  render's second sentence about which trees cut the light; it needs per-group attribution
  that does not exist yet.
- **Buttons:** "Journal entry" (opens a new entry for this bed; disabled with a tooltip
  until S4 ships) and "See in 3D" (`GreenButtonStyle`, selects the bed and opens the
  walkthrough).

### 4.7 What fits where (inspector, below the bed card)

Header "What fits where", subtitle "From your seed library · {Month} sun".

For each crop group: icon, name, "needs 8+ h" or "needs 4–8.5 h", the varieties in the
library, then bed chips with hours.

- A bed fits when its hours for the month are inside the crop's range **and** the bed's
  height class in `planting.json` allows the crop's height (a tall crop only lists beds
  marked tall). Without the height rule the card recommends tomatoes for A6 and B6, which
  the garden's own findings rule out.
- Show the four best beds by hours, then the selected bed as a dark chip if it fits and is
  not already shown. Clicking a chip selects the bed.
- In S1 the groups come from the families in `plants.json` and the sun needs in
  `data/sun_needs.json` (section 6.1). S3 switches the source to the seed library.

### 4.8 Season grid

Title "The whole season at a glance", subtitle "Average daily sun hours, by bed and
month · click any cell". This is today's `heatCard` with three changes:

- Columns in plan order: row A west to east, then row B (A1, R, A2 … A6, B1 … B6). Derive
  it by grouping beds on `v` and sorting each row on `u`; `Garden.beds` is name-sorted.
- Cells use the new sun scale; the selected cell keeps its outline and the selected row
  and column their bold labels.
- "Export CSV" button (`.fileExporter`): one row per bed, columns `bed,Mar,…,Oct`, stored
  two-decimal values, default name `sun-hours-2026.csv`.

### 4.9 Layout

Content column: tiles, plan card with the time strip, season grid. Inspector on the right.
Check at 1440 × 900 and at the window minimum (1180 × 700); the content scrolls
vertically and nothing clips. Compare with the render side by side and attach both
screenshots to `docs/agents/STATUS.md`.

## 5. Model changes (GardenMac)

`GardenModel` gains: `date`, `sunMode` (daily or atTime), `clock` (hours), `isPlaying`,
and cached results keyed by date (heat field, per-bed sun windows). It loads a
`ShadowModel` once through `GardenStore.shadowModel()`. Long computations run in a
detached task and publish back on the main actor; a newer request cancels an older one.

## 6. Data contract 1.3.0 (S3 to S5)

All additions are new optional files, so 1.2.0 clients keep working. Each needs a schema
in `data/schema/`, an entry in the manifest (`scripts/app/sync_data.sh`), a GardenKit
type, validator rules, repository save methods (`FileRepository`, and
`PostgRESTRepository` with a `db/002_*.sql` migration that keeps history as
`garden_history` does) and tests. GardenKit and tests belong to the integration agent.

### 6.1 `sun_needs.json`

Hours of direct sun a crop family needs: `{ "tomato": { "min": 8 }, "lettuce":
{ "min": 3, "max": 7.5 } }`. Starter values, taken from the render and to be confirmed:
tomato 8+, pepper 8+, bean 6+, brassica 4–8.5, lettuce 3–7.5. Other families get a value
only when Adam gives one; a family without a value is left out of "What fits where".

### 6.2 `seeds.json` (Seed library)

`[{ id, name, variety, family, height?, status, notes? }]`, `status` one of `current`,
`want`, `past` (the Garden Planner's own filters). `plants.json` entries gain an optional
`seed` id. Screen: a sortable `Table` with search, a status filter and an inspector form,
built like `PlantsView`. The first import is from the Garden Planner; the scraped
`docs/garden-planner-plant-list.txt` is too garbled to parse (see Phase 1 in the plan),
so this needs a clean export (question 3).

### 6.3 `journal.json`

`[{ id, date, bed?, plant?, text, photos? }]`, `date` as `YYYY-MM-DD`, `bed` and `plant`
must exist, `photos` are ids from 6.4. Screen: entries newest first, filter by bed, an
editor with the same autosave and undo as plants. A draft stays in the editor until the
save is confirmed.

### 6.4 `photos.json`

`[{ id, file, takenOn, bed?, caption? }]`. Image files live in a `media/photos/` folder
beside `data/`, outside the manifest, and are not bundled into the app. Screen: a grid by
date, filter by bed, drag in or import with a file panel, Quick Look on space. With
PostgREST storage the index is on the server and the files stay on this Mac (question 4).

## 7. Other sections (S6, S7)

- **Garden plan:** the measured top-down plan from `site/plan.template.html`: beds to
  scale with dimensions in the chosen units, the scan image (`docs/ortho_uv.png`) as an
  optional underlay, the surroundings layer from 4.4. Read-only.
- **Season calendar:** today's `SeasonView`, unchanged apart from the name and gaining
  `FrostCard`.
- **Overview:** cards built only from existing data: daylight today, beds in full sun
  this month, what is planned this season, plant counts, the three latest journal entries
  and photos once they exist, and `garden.problems` if any. Each card opens its section.

## 8. Accessibility and commands

- Every bed, cell, bar and chip keeps a label in the form "Bed A4, June, 9.3 hours".
- The time strip cells read as one element: "In sun from 6:13 AM to 3:31 PM".
- All controls reachable by keyboard; icon-only buttons have accessibility labels.
- Garden menu: next and previous bed, month ⌘[ and ⌘], Play/Pause Space, Export Sun
  Hours… ⌘E. View menu: the nine sections, inspector ⌘⌥I.

## 9. Done when

1. `xcodebuild … build` and `cd app && swift test` pass after every step (commands in
   `docs/mac-app-agent-brief.md`).
2. New tests: the sun scale boundaries (1.99, 2, 5.99, 6, 9.99, 10); the tile values in
   the 4.3 table; plan order of the grid columns; the CSV text for one bed; the A4 June
   sun window starts in the morning and ends in mid-afternoon (expected between 2 PM and
   4:30 PM, in line with `a4AfternoonShadeMatchesDirection`; if the model says otherwise,
   record the value in STATUS.md instead of bending the test); "What fits where" never lists a non-tall bed for
   a tall crop.
3. The Sun map matches the render side by side at 1440 × 900, apart from the differences
   logged in STATUS.md, in light and dark.
4. No value from the "placeholder or wrong" table in section 1 appears as a literal.
5. Existing behaviour is intact: plant and season editing, undo, autosave, the
   walkthrough, bed selection shared across screens.

## 10. Questions for Adam

1. `docs/superpowers/specs/2026-11-12-garden-web-app-design.md` says the web app replaces
   the Mac app as the primary client. This brief assumes the Mac app goes first,
   because the render was handed over for the Mac app. Should that spec be marked as on hold?
2. Sidebar mapping: is "Garden plan" the measured plan and "Season calendar" today's
   Season screen, as assumed in section 7?
3. Seed library: can the Garden Planner export its plant library as JSON or CSV? The
   counts 64, 138 and 212 in the render are treated as placeholders.
4. Photos: is keeping image files in a folder on this Mac acceptable, or should they go
   to the home server?
5. Scan card: what date was the Polycam scan taken, and what should "Rescan backyard" do
   on a Mac?
6. Sun needs for families other than the five listed in 6.1.
7. One sun scale for the whole app (section 4.1), replacing the five-step ramp in the
   plan's design tokens: agreed?
