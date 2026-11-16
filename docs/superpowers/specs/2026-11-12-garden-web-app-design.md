# Garden Web App — Design

Date: 2026-11-12 · Status: draft for review · Replaces: the macOS app as the primary client (paused, not deleted)

## Why

The Mac app (`app/`) has stalled in Phase 4 (RealityKit walkthrough). Most of what it does is already
proven on the web: `site/sun.js` is the sun engine, `site/walk.template.html` is a working three.js
walkthrough, and the database is plain PostgREST. A browser app reuses all of that, works on the
Mac, iPhone and any other device without signing or TestFlight, and keeps one codebase.

## What stays the same

- **Database.** Postgres behind PostgREST at `api.elchert.net`, unchanged (`db/001_garden.sql`).
  - `GET rpc/garden_plants` → plant list.
  - `GET rpc/garden_planting?year=2027` → season plan or `null`.
  - `POST rpc/save_plants {"items":[...]}` and `POST rpc/save_planting {"plan":{...}}`; each is one
    transaction and the replaced version goes to `garden_history`.
- **Static data.** `data/*.json`, contract 1.2.0 (`manifest.json` + `schema/`): site, beds,
  bed_results, direction, cropshade, dsm, terrain, plants, planting. The web app reads these at
  runtime; nothing is copied or regenerated.
- **Rules.** The validation rules in `GardenValidator.swift` carry over verbatim (see Validation).

## Architecture

```
browser (React SPA)  ──/api/rpc/*──▶  web server (Hono, Node 22)  ──Bearer token──▶  PostgREST
        │                                   │
        └──/data/*.json─────────────────────┘  (served from repo data/)
```

- `web/` — Vite + React 19 + TypeScript SPA.
- `web/server/` — a small Hono server that serves the built SPA and `/data`, and proxies
  `/api/rpc/{garden_plants,garden_planting,save_plants,save_planting}` to PostgREST, adding
  `Authorization: Bearer $GARDEN_API_TOKEN`. **The token never reaches the browser.** Any other
  RPC name returns 404.
- Sign-in: one passphrase (`GARDEN_WEB_PASSWORD`) → an HMAC-signed, HttpOnly, SameSite=Lax
  cookie (`GARDEN_SESSION_SECRET`), valid 30 days. `/api/*` and the app return 401 / the sign-in
  page without it. `/data/*` is also behind the cookie.
- Sun engine: `site/sun.js` ported to `web/src/sun/` as typed modules, tested against
  `app/Tests/GardenKitTests/Fixtures/sun.json` (the same fixture the Swift port was held to).
- 3D: three.js 0.169 (the version `walk.template.html` already uses).
- Tests: Vitest (unit + component), Playwright (end-to-end against a mock PostgREST).
- Deploy: one Dockerfile; default host is the same home server as PostgREST. **Open decision.**

## Features

1. **Sign in** — passphrase form, remembered for 30 days, sign-out in the menu.
2. **Plan and sun** (home)
   - Bed map in the u/v frame: 12 rectangles + the round herb bed R, coloured by the sun ramp.
   - Month picker Mar–Oct (default: current month, clamped into Mar–Oct).
   - 13 × 8 heat grid (bed × month); clicking a cell selects bed and month.
   - Inspector: hours for the month, the Mar–Oct bars, the five time-of-day bins
     (before 10, 10–12, 12–2, 2–4, after 4), this season's crop, plants placed here.
3. **Season** — the 2027 plan as a bed × {spring, summer, fall} grid. Each cell is a crop text or
   "Resting" with an optional note. Edit in place; a bed's height class (tall/medium/short) shows
   beside it with the June sun so the choice is informed.
4. **Plants** — table of plants (name, variety, family, tray, height, seeds ready, bed, season),
   search and filter by bed/family, an editor panel, add / duplicate / delete. Id is generated from
   name + variety (lower-case, dashes) and editable.
5. **Saving** — autosave 700 ms after the last edit; status pill: Saved / Saving… / Not saved
   (with the first validation error) / Offline (retrying). Edits are never lost silently: a failed
   save keeps the local draft and retries.
6. **Undo / redo** — ⌘Z / ⇧⌘Z (Ctrl on others) across Season and Plants edits, 100 steps.
7. **Walkthrough** — the three.js scene from `walk.template.html`: terrain, beds, trees, sun and
   shadows for a chosen date and time; time-of-day slider and "Play day"; click a bed to jump to
   it in Plan and sun.
8. **Responsive** — works at phone width: the sidebar becomes a bottom tab bar, the inspector
   becomes a sheet, the heat grid scrolls sideways.

Not in scope now: multi-user accounts, editing bed geometry, re-running the sun model,
offline-first sync, the Unity scene.

## UX flows

1. **First visit** → sign-in page → passphrase → Plan and sun for the current month.
   Wrong passphrase: inline "That passphrase didn't work", field keeps focus; 5 failures a minute
   → 429 "Too many tries, wait a minute".
2. **Which bed suits tomatoes?** → Plan and sun → pick July → scan the map / grid → click A4 →
   inspector shows 9.2 h and afternoon sun → "Edit season" opens Season with A4 summer focused.
3. **Plan a season** → Season → click a cell → type a crop or toggle Resting (+ note) → leave the
   cell → autosave → pill goes Saving… → Saved. Clearing a crop without choosing Resting shows the
   cell in error and the pill "Not saved: A4 summer: give a crop or mark it resting"; nothing is sent.
4. **Add a plant** → Plants → Add → editor opens with a draft ("New plant", tray 1) → fill name,
   variety, bed, season → autosave. Duplicate id → "Two plants share the id …" on the id field, not saved.
5. **Undo a mistake** → ⌘Z restores the previous value in whichever screen is showing, and
   autosave sends the restored state.
6. **Walk the garden** → Walkthrough → loads the scene (progress bar) → drag to look, WASD / on-screen
   pad to move → date and time sliders move the sun → Play day animates 5:00–21:00 → click a bed
   → Plan and sun with that bed selected.
7. **Server unreachable** → banner "Can't reach the garden server — showing the saved files";
   plants and plan fall back to `data/plants.json` and `data/planting.json`, editing is
   disabled until the server answers again (checked every 30 s).
8. **Edited elsewhere** → on window focus the app reloads from the server if no edit is pending;
   if an edit is pending it saves (last write wins; `garden_history` keeps the overwritten copy).

## Validation (ported from `GardenValidator`)

Messages are shown verbatim.

| Rule | Message (`label` = "name variety", or name when variety is blank) |
| --- | --- |
| Plant id non-empty, only `a-z`, `0-9`, `-` | `Plant id "<id>" must be lower-case letters, digits and dashes` |
| No duplicate plant ids | `Two plants share the id <id>` |
| Plant name not blank | `A plant (<id>) has no name` |
| Tray, if set, ≥ 1 | `<label>: tray must be 1 or more` |
| Plant bed is a known bed | `<label> is in unknown bed <bed>` |
| Plan beds are known | `The season plan has unknown bed <bed>` |
| No bed twice in the plan | `The season plan lists <bed> twice` |
| Every slot has a non-blank crop or `resting: true` | `<bed> <season>: give a crop or mark it resting` |
| Every bed has a plan | `No season plan for <bed>` |

## Design directions (canvas: https://claude.ai/artifact/8K3YPSC9gmgtiXM2HJJdxd)

All three show the Plan and sun screen with real 2027 data; month and bed are clickable.

- **A · Garden Cards** — continuity with the iPhone/Mac boards: light #F2F2F7 ground, white
  radius-24 cards, green #1F7A4D accent, sidebar with the bed list, map + heat grid + inspector.
  Calm, familiar, best on desktop and adapts cleanly to phone.
- **B · Field Survey** — dark blueprint (#0F1A17, mint #9FD8B5 lines, IBM Plex Mono/Sans). Dense
  three-column layout: bed table, gridded plan view with dimensions, inspector with a
  time-of-day ribbon and the full rotation. For data-heavy planning sessions.
- **C · Sun Canvas** — map-first: big rounded beds on pale grass, floating legend and bed card,
  a month timeline along the bottom with garden-average bars. Most visual; best for walking the
  season month by month.

The implementation plan builds tokens as CSS custom properties so the chosen direction is a
theme file, not a rewrite. **Default if no choice is made: A.**

## Open decisions

1. Hosting and domain (default: `garden.elchert.net` on the PostgREST home server, Docker).
2. Passphrase auth vs. putting the site behind an existing SSO/VPN (default: passphrase).
3. Design direction (default: A).
