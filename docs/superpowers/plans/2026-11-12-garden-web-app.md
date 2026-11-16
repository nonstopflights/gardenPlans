# Garden Web App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser app in `web/` that replaces the paused Mac app: Plan and sun, Season, Plants and Walkthrough, reading and writing the existing PostgREST database.

**Architecture:** A Vite + React + TypeScript SPA talks only to its own Hono server. The server serves the SPA and the repo's `data/` folder, checks a signed session cookie, and proxies four PostgREST RPCs, adding the bearer token from the environment. Pure logic (validation, sun engine, state, undo, autosave) lives in plain TS modules with unit tests; screens are thin React components over them.

**Tech Stack:** Node 22, TypeScript 5.6, React 19, React Router 7, Vite 6, Hono 4 (+ `@hono/node-server`), three 0.169.0, Vitest 2 + Testing Library, Playwright 1.48, Docker.

**Spec:** `docs/superpowers/specs/2026-11-12-garden-web-app-design.md`

## Global Constraints

- Branch `web-app`, cut from `mac-app` (main lacks `data/` contract 1.2.0 and `db/`). Do not delete or edit `app/`.
- Everything new lives in `web/`; read `data/` and `scan/scene.json` in place, never copy them into `web/`.
- The PostgREST token (`GARDEN_API_TOKEN`) is read only by the server and never appears in any response, bundle or log.
- Server env: `GARDEN_API_URL` (default `https://api.elchert.net`), `GARDEN_API_TOKEN`, `GARDEN_WEB_PASSWORD`, `GARDEN_SESSION_SECRET`, `PORT` (default 8787), `GARDEN_DATA_DIR` (default `../data`), `GARDEN_SCENE_PATH` (default `../scan/scene.json`).
- Proxy allow-list exactly: `GET garden_plants`, `GET garden_planting`, `POST save_plants`, `POST save_planting`. Anything else → 404.
- Session cookie `garden_session`: HttpOnly, SameSite=Lax, Secure when not localhost, 30 days, HMAC-SHA256 signed.
- Season plan year: 2027. Seasons: `spring`, `summer`, `fall`. Months shown: 3–10.
- Validation messages exactly as the spec's Validation table.
- Sun ramp: ≥8.5 `#F59A0B`, ≥6.5 `#F2C54A`, ≥4.5 `#DCCB8E`, ≥2.5 `#64718C`, else `#3A4663`; text on the two darkest is white.
- Autosave debounce 700 ms; undo depth 100; offline re-check every 30 s.
- Theme tokens are CSS custom properties in `web/src/theme/*.css`; Direction A (`garden-cards.css`) is the default.
- No emoji in UI; every control is a real `<button>`/`<a>`/`<input>` with a label; touch targets ≥ 44 px.

## Review Focus

1. **Server returns non-JSON or 5xx on save** (PostgREST down mid-edit) → status "Offline (retrying)", draft kept, retried; never shown as Saved. Test in Task 5.
2. **`garden_planting` returns `null`** (fresh database) → app uses `data/planting.json` as the starting plan and the first edit saves it. Test in Task 5.
3. **Expired or tampered cookie** → 401 from `/api`, app returns to sign-in and keeps the unsaved draft in memory to retry after sign-in. Tests in Tasks 4 and 5.
4. **Whitespace-only crop or name** (`"  "`) counts as blank and blocks the save. Test in Task 2.
5. **Current date outside Mar–Oct** (e.g. visiting in December) → month picker opens on the nearest of Mar/Oct, not a blank map. Test in Task 7.

---

### Task 1: Scaffold `web/` with typed static data

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/main.tsx`
- Create: `web/src/data/types.ts`, `web/src/data/static.ts`
- Test: `web/src/data/static.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `type Season = 'spring' | 'summer' | 'fall'`; `type Height = 'tall' | 'medium' | 'short'`
  - `interface Bed { id: string; u: number; v: number; L?: number; W?: number; d?: number }`
  - `interface Plant { id: string; name: string; variety: string; family: string; tray: number | null; height: Height; seedsReady: boolean; bed: string; season: Season }`
  - `type Slot = { crop: string; note?: string } | { resting: true; note?: string }`
  - `interface BedPlan { id: string; height: Height; spring: Slot; summer: Slot; fall: Slot }`
  - `interface Planting { year: number; seasons: Season[]; beds: BedPlan[] }`
  - `interface MonthSun { tot: number; bins: [number, number, number, number, number]; az: number; alt: number }`
  - `interface StaticData { site: Site; beds: Bed[]; monthly: Record<string, Record<string, number>>; direction: Record<string, Record<string, MonthSun>>; plants: Plant[]; planting: Planting }` (`monthly` = `bed_results.json[bed].monthly`; `Site` mirrors `data/site.json`)
- Produces (`static.ts`): `loadStatic(fetchFn?: typeof fetch): Promise<StaticData>` fetching `/data/<path>` for manifest ids `site`, `beds`, `sunHours` (bed_results), `sunByTimeOfDay` (direction), `plants`, `planting` via `/data/manifest.json`.

- [ ] **Step 1:** `npm create vite@6 web -- --template react-ts`, then add `vitest`, `@testing-library/react`, `@testing-library/user-event`, `jsdom`, `react-router@7`. Vite dev server proxies `/api` and `/data` to `http://localhost:8787`. Script `"test": "vitest run"`.
- [ ] **Step 2: Write the failing test** — `static.test.ts` serves the real files from `../data` through a fake `fetch` (read with `fs`) and asserts:
  ```ts
  const d = await loadStatic(fakeFetch)
  expect(d.beds.map(b => b.id)).toEqual(['A1','R','A2','A3','A4','A5','A6','B1','B2','B3','B4','B5','B6'])
  expect(d.beds.find(b => b.id === 'R')!.d).toBe(1.15)
  expect(d.direction.A4['6'].tot).toBeCloseTo(9.32, 1)
  expect(d.direction.A4['6'].bins).toHaveLength(5)
  expect(d.planting.year).toBe(2027)
  expect(d.site.frost).toEqual({ lastSpring: '04-28', firstFall: '10-11' })
  ```
  plus `rejects.toThrow('manifest')` when the manifest's `contractVersion` major is not `1`.
- [ ] **Step 3:** Run `cd web && npx vitest run src/data` → FAIL (module missing).
- [ ] **Step 4:** Implement `loadStatic`.
- [ ] **Step 5:** Run → PASS. `npm run build` succeeds.
- [ ] **Step 6:** Commit `web: scaffold Vite app and typed static data loader`.

### Task 2: Port the validator

**Files:**
- Create: `web/src/data/validate.ts`
- Test: `web/src/data/validate.test.ts`

**Interfaces:**
- Consumes: `Plant`, `Planting`, `Bed` from Task 1.
- Produces: `validatePlants(plants: Plant[], bedIds: string[]): string[]`, `validatePlanting(plan: Planting, bedIds: string[]): string[]`, `isBlank(s: string | undefined): boolean`.

- [ ] **Step 1: Write the failing tests** — one per row of the spec's Validation table, asserting the exact string; e.g.
  ```ts
  expect(validatePlants([p({ id: 'Kale_1' })], beds)).toEqual(['Plant id "Kale_1" must be lower-case letters, digits and dashes'])
  expect(validatePlants([p({ id: 'a' }), p({ id: 'a' })], beds)).toContain('Two plants share the id a')
  expect(validatePlants([p({ id: 'x', name: '   ' })], beds)).toContain('A plant (x) has no name')
  expect(validatePlants([p({ name: 'Kale', variety: '', tray: 0 })], beds)).toContain('Kale: tray must be 1 or more')
  expect(validatePlants([p({ name: 'Kale', variety: 'Red', bed: 'Z9' })], beds)).toContain('Kale Red is in unknown bed Z9')
  expect(validatePlanting(planWith('A4', 'summer', { crop: '  ' }), beds)).toContain('A4 summer: give a crop or mark it resting')
  expect(validatePlanting(planWithout('B6'), beds)).toContain('No season plan for B6')
  ```
  and that `data/plants.json` + `data/planting.json` validate to `[]`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; order of messages follows `app/Sources/GardenKit/GardenRepository.swift:99-120` (plants in order, then plan beds, then missing beds).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `web: port GardenValidator rules`.

### Task 3: Port the sun engine

**Files:**
- Create: `web/src/sun/solar.ts` (solarPosition, easternOffsetHours, localToUtcMs, dayTimes), `web/src/sun/shadow.ts` (makeModel, leafT, sunlit, dailyHours)
- Test: `web/src/sun/solar.test.ts`, `web/src/sun/shadow.test.ts`

**Interfaces:**
- Produces:
  - `solarPosition(utcMs: number, lat: number, lon: number): { alt: number; az: number; decl: number; eqt: number }`
  - `easternOffsetHours(y: number, m: number, d: number): -4 | -5`
  - `localToUtcMs(y: number, m: number, d: number, hours: number): number`
  - `dayTimes(y: number, m: number, d: number, lat: number, lon: number): { sunrise: number; noon: number; sunset: number }` (local hours, limb −0.2666°)
  - `leafT(doy: number): number`
  - `makeModel(dsm: unknown): ShadowModel`; `dailyHours(model: ShadowModel, points: [number, number, number][], y: number, m: number, d: number, stepMin?: number): { hours: number[] }`

- [ ] **Step 1: Write the failing tests** — load `app/Tests/GardenKitTests/Fixtures/sun.json`; for every entry: `positions` → `alt`, `az`, `decl`, `eqt` within 1e-6 and `utcMs` exact; `offsets` → exact; `days` → sunrise/noon/sunset within 1/60 h; `leaf` → within 1e-9. `shadow.test.ts`: with `data/dsm.json`, June 21 2026 bed A4 centre point, `dailyHours(...).hours[0]` within 0.25 h of `direction.A4['6'].tot`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Port line-for-line from `site/sun.js`, adding types; `dayTimes` is new: bisect `alt = limb` on 10-second steps around noon.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `web: typed sun engine held to the Swift fixture`.

### Task 4: Server — sessions, proxy, static files

**Files:**
- Create: `web/server/app.ts` (exports `createApp(env, fetchFn)`), `web/server/session.ts`, `web/server/index.ts`
- Test: `web/server/app.test.ts`

**Interfaces:**
- Produces HTTP:
  - `POST /auth/login` JSON `{ passphrase }` → 204 + cookie, or 401 `{ error: "That passphrase didn't work" }`, or 429 `{ error: "Too many tries, wait a minute" }` after 5 failures per IP per 60 s.
  - `POST /auth/logout` → 204, cookie cleared. `GET /auth/me` → 200 `{ ok: true }` or 401.
  - `/api/rpc/:name` (allow-list in Global Constraints) → upstream status and body; 401 without a valid cookie; 404 off-list.
  - `GET /data/*` → files from `GARDEN_DATA_DIR` (path traversal → 404); `GET /data/scene.json` → `GARDEN_SCENE_PATH`. Both 401 without cookie.
  - Everything else → built SPA (`web/dist`), `index.html` fallback.
- `session.ts`: `sign(expiresAtMs: number, secret: string): string`, `verify(token: string, secret: string, nowMs: number): boolean`.

- [ ] **Step 1: Write the failing tests** (Hono `app.request`, fake upstream `fetchFn` recording calls):
  - login wrong → 401 with the exact message; sixth try in a minute → 429.
  - login right → `set-cookie` has `garden_session`, `HttpOnly`, `SameSite=Lax`, `Max-Age=2592000`.
  - `GET /api/rpc/garden_planting?year=2027` with cookie → upstream URL `${GARDEN_API_URL}/rpc/garden_planting?year=2027`, header `Authorization: Bearer test-token`; response body passed through.
  - no cookie → 401; tampered cookie (one char changed) → 401; expired cookie → 401.
  - `POST /api/rpc/drop_everything` → 404 and upstream not called.
  - No response body or header in any test contains `test-token`.
  - `GET /data/../db/001_garden.sql` → 404.
- [ ] **Step 2:** Run `npx vitest run server` → FAIL.
- [ ] **Step 3:** Implement with `hono`, `hono/cookie`, `@hono/node-server/serve-static`; HMAC via `node:crypto` with `timingSafeEqual`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Add `"dev:server": "tsx watch server/index.ts"` and `"start": "node dist-server/index.js"`; commit `web: Hono server with passphrase session and RPC proxy`.

### Task 5: Garden store — load, edit, undo, autosave

**Files:**
- Create: `web/src/store/api.ts`, `web/src/store/garden.ts`, `web/src/store/useGarden.ts`
- Test: `web/src/store/garden.test.ts`

**Interfaces:**
- Consumes: `loadStatic`, `validatePlants`, `validatePlanting`.
- Produces:
  - `api.ts`: `getPlants(): Promise<Plant[]>`, `getPlanting(year: number): Promise<Planting | null>`, `savePlants(items: Plant[]): Promise<void>`, `savePlanting(plan: Planting): Promise<void>`; all throw `ApiError { status: number }` (status 0 for network failure).
  - `garden.ts`: `createGardenStore(deps: { api; loadStatic; now?: () => number; setTimeout?; clearTimeout? }): GardenStore` with
    - `getState(): { static: StaticData | null; plants: Plant[]; planting: Planting | null; status: SaveStatus; online: boolean; canUndo: boolean; canRedo: boolean }`
    - `type SaveStatus = { kind: 'saved' } | { kind: 'saving' } | { kind: 'invalid'; message: string } | { kind: 'offline' } | { kind: 'signed-out' }`
    - `load(): Promise<void>`, `refresh(): Promise<void>`, `editPlants(fn: (p: Plant[]) => Plant[]): void`, `editPlanting(fn: (p: Planting) => Planting): void`, `undo(): void`, `redo(): void`, `subscribe(cb: () => void): () => void`
  - `useGarden.ts`: `useGarden<T>(select: (s) => T): T` via `useSyncExternalStore`; `GardenProvider`.

- [ ] **Step 1: Write the failing tests** (fake api + fake timers):
  - `load()` merges server plants and plan; when `getPlanting` returns `null`, `planting` equals `data/planting.json`.
  - when `getPlants` throws status 0 → `online: false`, plants from `data/plants.json`, `editPlants` is a no-op.
  - `editPlanting` → after 699 ms no save; at 700 ms `savePlanting` called once with the edited plan; status `saving` → `saved`.
  - three edits 200 ms apart → one save.
  - invalid edit (crop `''`) → status `{ kind: 'invalid', message: 'A4 summer: give a crop or mark it resting' }`, no save call.
  - save throws 503 → status `offline`, retried after 30 s, then `saved`; the draft is not reverted.
  - save throws 401 → status `signed-out`; after `load()` succeeds again the pending draft is saved.
  - `refresh()` (called on window focus) reloads from the api when nothing is pending; with a pending edit it saves instead and does not overwrite the draft.
  - while `online: false`, a re-check runs every 30 s; when `getPlants` answers, `online` becomes true and server data replaces the fallback.
  - `undo` after two edits restores the first-edit state and schedules a save; `redo` reapplies; a new edit clears redo; 101 edits keep 100 undo steps.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; undo stack holds `{ plants, planting }` snapshots (structural sharing is fine, the data is small).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `web: garden store with autosave, undo and offline fallback`.

### Task 6: Shell, sign-in and theme

**Files:**
- Create: `web/src/App.tsx`, `web/src/shell/Shell.tsx`, `web/src/shell/SignIn.tsx`, `web/src/shell/SaveStatus.tsx`, `web/src/theme/garden-cards.css`, `web/src/theme/base.css`, `web/src/sun/ramp.ts`
- Test: `web/src/shell/shell.test.tsx`, `web/src/sun/ramp.test.ts`

**Interfaces:**
- Consumes: `useGarden`, `SaveStatus`.
- Produces: routes `/` (Plan and sun), `/season`, `/plants`, `/walk`, `/signin`; `ramp(hours: number): { fill: string; ink: '#1C1C1E' | '#FFFFFF' }`; CSS tokens `--bg --card --ink --muted --accent --gold --radius-card` (A: `#F2F2F7 #FFFFFF #1C1C1E #6B6B70 #1F7A4D #F2A900 24px`).

- [ ] **Step 1: Write the failing tests:** `ramp(8.5).fill === '#F59A0B'`, `ramp(8.49).fill === '#F2C54A'`, `ramp(2.4).ink === '#FFFFFF'`; Shell renders four nav links with names "Plan and sun", "Season", "Plants", "Walkthrough"; `/auth/me` 401 → redirect to `/signin`; sign-in error shows "That passphrase didn't work" and keeps focus on the field; status pill text for each `SaveStatus` kind: "Saved", "Saving…", "Not saved: <message>", "Offline (retrying)", "Signed out"; ⌘Z / Ctrl+Z calls `undo`, ⇧⌘Z / Ctrl+Shift+Z calls `redo`, but not while focus is in a text input (native undo there). When `online` is false a banner reads "Can't reach the garden server — showing the saved files" and edit controls are disabled; the menu has "Sign out" (POST `/auth/logout`, then `/signin`); `window` focus calls `refresh()`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Below 768 px the sidebar becomes a bottom tab bar (CSS only).
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `web: shell, sign-in, save status and Garden Cards theme`.

### Task 7: Plan and sun screen

**Files:**
- Create: `web/src/screens/PlanSun.tsx`, `web/src/screens/plan/BedMap.tsx`, `web/src/screens/plan/HeatGrid.tsx`, `web/src/screens/plan/Inspector.tsx`, `web/src/screens/plan/month.ts`
- Test: `web/src/screens/plan/plan.test.tsx`, `web/src/screens/plan/month.test.ts`

**Interfaces:**
- Consumes: `StaticData`, `Planting`, `Plant[]`, `ramp`.
- Produces: `defaultMonth(now: Date): number` (3–10); `seasonForMonth(m: number): Season` (3–5 spring, 6–8 summer, 9–10 fall); URL state `/?bed=A4&month=7`; map projection `x = (u + 13.9) * scale`, `y = (-10.2 - v) * scale`.

- [ ] **Step 1: Write the failing tests:** `defaultMonth(new Date(2026, 11, 3)) === 10`, `defaultMonth(new Date(2027, 0, 15)) === 3`, `defaultMonth(new Date(2027, 6, 1)) === 7`; rendering with `?month=6` shows a button named "Bed A4, June, 9.3 hours"; clicking the heat-grid cell "Bed B3, July, 8.9 hours" selects B3 and July (URL updates); Inspector for A2 in June lists "Tomato Cherokee Purple" and shows the summer crop text; the bins render five rows labelled "Before 10", "10–12", "12–2", "2–4", "After 4"; "Edit season" links to `/season?bed=A4&season=summer`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement as in canvas board A (map card, heat grid card, inspector card). R renders as a circle of diameter `d`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `web: Plan and sun screen`.

### Task 8: Season screen

**Files:**
- Create: `web/src/screens/Season.tsx`, `web/src/screens/season/SlotEditor.tsx`
- Test: `web/src/screens/season/season.test.tsx`

**Interfaces:**
- Consumes: `editPlanting`, `planting`, `direction`, `validatePlanting`.
- Produces: focus from `?bed=&season=`.

- [ ] **Step 1: Write the failing tests:** 13 rows × 3 slot cells, each a labelled textbox ("A4 summer crop") plus a "Resting" checkbox and a note field; typing a crop calls `editPlanting` once per committed change (on blur / Enter), not per keystroke; ticking Resting stores `{ resting: true, note }` and disables the crop field; clearing a crop with Resting unticked marks the cell `aria-invalid="true"`; `?bed=A4&season=summer` focuses that textbox; each row shows height class and June hours (A4: "short · 9.3 h in June").
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `web: Season grid editing`.

### Task 9: Plants screen

**Files:**
- Create: `web/src/screens/Plants.tsx`, `web/src/screens/plants/PlantEditor.tsx`, `web/src/screens/plants/plantId.ts`
- Test: `web/src/screens/plants/plants.test.tsx`, `web/src/screens/plants/plantId.test.ts`

**Interfaces:**
- Consumes: `editPlants`, `plants`, `beds`.
- Produces: `slugId(name: string, variety: string, taken: Set<string>): string`.

- [ ] **Step 1: Write the failing tests:** `slugId('Pepper', 'Early Jalapeño', new Set())` = `'pepper-early-jalapeno'`; with that id taken → `'pepper-early-jalapeno-2'`; table lists every plant from the fixture; search "tomato" leaves 5 rows; filter bed B3 leaves 4; Add creates "New plant" (tray 1, bed of the current filter or A1, season spring) and opens the editor; Duplicate copies with a `-2` id; Delete asks "Delete <label>?" and removes on confirm; the editor's id field shows the validator message for a duplicate id.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; slug strips diacritics with `normalize('NFD')`.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `web: Plants table and editor`.

### Task 10: Walkthrough

**Files:**
- Create: `web/src/screens/Walk.tsx`, `web/src/walk/scene.ts`
- Test: `web/src/walk/scene.test.ts`

**Interfaces:**
- Consumes: `three@0.169.0`, `makeModel`, `solarPosition`, `localToUtcMs`, `/data/scene.json`, `/data/dsm.json`, `/data/terrain.json`.
- Produces: `createWalk(canvas: HTMLCanvasElement, data: WalkData, opts: { onBedClick(id: string): void }): { setTime(y: number, m: number, d: number, minutes: number): void; play(): void; stop(): void; dispose(): void }`; `sunDirection(y, m, d, minutes, lat, lon): [number, number, number]` (unit vector in scene axes).

- [ ] **Step 1: Write the failing test** for the pure part: `sunDirection(2026, 6, 21, 13*60+7, 39.93198, -76.28046)` points within 1° of due south at altitude ≈ 73.5°; at 05:00 the y component is negative (below horizon).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Move the scene code from `site/walk.template.html` into `scene.ts` (replace the `__SUNJS__` / `@@DSM@@` / `@@TERRAIN@@` placeholders (filled by `scripts/walk/build_walk.py`) with fetched data); `Walk.tsx` adds date and time sliders, Play day (05:00–21:00), loading progress, and navigates to `/?bed=<id>` on bed click. `dispose()` frees renderer, geometries and listeners.
- [ ] **Step 4:** Run → PASS; manual check in the browser: scene loads, shadows move with the slider.
- [ ] **Step 5:** Commit `web: three.js walkthrough`.

### Task 11: End-to-end, container, docs

**Files:**
- Create: `web/e2e/mock-postgrest.ts`, `web/e2e/garden.spec.ts`, `web/playwright.config.ts`, `web/Dockerfile`, `web/README.md`
- Modify: `README.md` (point to `web/`, mark `app/` paused)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the failing e2e** (server started with `GARDEN_API_URL` at the in-process mock, which stores saves in memory): sign in → Plan and sun shows 13 beds → pick July, click A4 → "Edit season" → change A4 summer to "Tomatoes" → pill reaches "Saved" and the mock received a `save_planting` whose A4 summer crop is "Tomatoes" → Plants → Add → name "Basil" → "Saved" → reload → both edits persist; then stop the mock → edit → "Offline (retrying)"; restart → "Saved". Run at 1280×800 and 390×844.
- [ ] **Step 2:** Run `npx playwright test` → FAIL until wiring is right; fix wiring only (no feature changes).
- [ ] **Step 3:** Dockerfile: multi-stage `node:22-alpine`, builds SPA and server, copies `data/` and `scan/scene.json`, runs `node dist-server/index.js` as non-root; `docker build -f web/Dockerfile .` from repo root succeeds.
- [ ] **Step 4:** README: env vars, `npm run dev` (Vite + server), deploy with Docker; note that hosting/domain is still open.
- [ ] **Step 5:** Run `npm test && npx playwright test` → all PASS. Commit `web: e2e, Dockerfile and docs`.
