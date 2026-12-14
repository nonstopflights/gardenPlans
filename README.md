# Elchert Garden Plans

Run the garden app from the repository root. It includes Plan and sun, Season, Plants, Seeds, Trays and the 3D Walkthrough. This is the garden's main app and the source of truth for every screen. It reads `data/` and saves the season plan, plant list, seed library and trays to the PostgREST database. It runs on a Mac under pm2.

For a configured checkout, run `npm ci` and `npm run build` here. Start it with `npm start` or use the [PM2 instructions](#run-with-pm2). See [Develop](#develop) for a fresh installation.

The app has two parts:

- a Vite + React single-page app in `src/`
- a small Hono server in `server/`

The browser only talks to the server. The server does four jobs:

- serves the built app
- serves `data/` and the scan (`scan/scene.json` and its WebP textures) under `/data/`
- checks the sign-in cookie
- forwards eight PostgREST calls, adding the API token: `garden_plants`, `garden_planting`, `garden_seeds`, `garden_trays`, `save_plants`, `save_planting`, `save_seeds` and `save_trays`

The token never reaches the browser.

## PostgreSQL setup

The deployed app uses the `api` schema in the `garden` database. On a fresh database, apply the migrations as the database owner in order from the repository root.

```sh
psql -X -v ON_ERROR_STOP=1 -d garden -v schema=api -f db/001_garden.sql
psql -X -v ON_ERROR_STOP=1 -d garden -v schema=api -f db/002_seeds_journal_photos.sql
psql -X -v ON_ERROR_STOP=1 -d garden -v schema=api -f db/003_trays.sql
```

On an existing installation, back up the database and run only missing migrations. Reapplying 001 after 002 would revert the plant functions to versions that omit the seed ID. If a request returns `PGRST202`, check the database and schema PostgREST actually uses. Check for `api.garden_seeds()`, `api.save_seeds(jsonb)`, `api.garden_trays()` and `api.save_trays(jsonb)` before reloading the schema cache. Verify the returned records through both PostgREST and the signed-in web app.

## Environment

| Variable | Default | What it is |
| --- | --- | --- |
| `GARDEN_API_TOKEN` | required | Bearer token for PostgREST. Read only by the server; never sent to the browser or logged. |
| `GARDEN_WEB_PASSWORD` | required | The passphrase for signing in. |
| `GARDEN_SESSION_SECRET` | required | Signs the session cookie. Use a long random string, for example `openssl rand -hex 32`. Changing it signs everyone out. |
| `GARDEN_API_URL` | `https://api.elchert.net` | The PostgREST server. |
| `PORT` | `8787` | Where the server listens. |
| `GARDEN_DATA_DIR` | `data` | The repo's `data/` folder. |
| `GARDEN_SCENE_PATH` | `scan/scene.json` | The scan. Its textures (`baseColor_*.webp`) must be in the same folder. |
| `GARDEN_PHOTOS_DIR` | `media/photos` | Plant photos shown on Plants and Season. Served only to a signed-in session. The photos are not in git. |
| `ANTHROPIC_API_KEY` | unset | Optional. Lets the server read seed packet photos with Claude. |

Relative paths are resolved from the folder you start the server in, which is the repository root for npm and PM2.

The server loads `.env.local` (gitignored) at startup; variables already in the environment win. Copy `.env.example` to `.env.local` and fill it in.

## Develop

Node 22 or later.

```bash
npm ci
cp -n .env.example .env.local   # then fill it in
npm run dev:server   # the API server on :8787, restarts on change
npm run dev          # Vite on :5173, in a second terminal; open this one
```

Vite forwards `/api`, `/auth`, `/media` and `/data` to the server on :8787. To run the built app without pm2:

```bash
npm run build        # SPA into dist/, server into dist-server/
npm start            # node dist-server/index.js, serving both on $PORT
```

## Test

```bash
npm test             # unit and component tests (Vitest)
npx playwright test  # end to end, at 1280×800 and 390×844
npm run lint
```

The end-to-end test builds the app and starts the real server on :8790. It points the server at an in-memory stand-in for PostgREST (`e2e/mock-postgrest.ts`) on :54321, so it never touches the real database. The test:

1. Signs in.
2. Edits the season plan and adds a plant.
3. Reloads the page and checks both edits are still there.
4. Stops the stand-in and checks that the save status shows "Offline (retrying)".
5. Starts it again and waits for the save to go through. This takes up to 30 s, the app's retry interval.

If Playwright's own Chromium isn't installed, set `PW_CHROMIUM_PATH` to any Chromium or headless-shell binary. Without it, the config uses `chromium_headless_shell-1194` from the Playwright cache when that is present.

## Run with pm2

The app runs on this Mac under pm2. `ecosystem.config.cjs` defines three processes:

| Process | What it runs |
| --- | --- |
| `garden-web` | The built app (`dist-server/index.js`), serving everything on :8787 |
| `garden-api` | The API server in watch mode on :8787, for development |
| `garden-vite` | Vite on :5173, for development |

```bash
npm run build
pm2 start ecosystem.config.cjs --only garden-web
pm2 save                     # keep it in the list pm2 restores at login (after `pm2 startup` once)
```

After pulling changes, run `npm run build` and `pm2 restart garden-web`. For development, `pm2 start ecosystem.config.cjs --only garden-api,garden-vite`. Don't run `garden-web` and `garden-api` together: both use :8787.

The session cookie is marked `Secure` only when the request came over HTTPS (directly, or through a proxy that sends `X-Forwarded-Proto: https`), so signing in works both at `http://<LAN IP>:8787` and behind a TLS proxy.

### Moving an existing installation from web/ to the repository root

Keep the old process online during the build. If a failed install created an untracked, empty root lockfile, move it outside the checkout before pulling. Preserve the old environment file and update any custom relative data paths.

```bash
git pull --ff-only
cp -n web/.env.local .env.local
npm ci
npm run build
pm2 delete garden-web
pm2 start ecosystem.config.cjs --only garden-web
pm2 describe garden-web
pm2 save
```

Confirm the working directory is the checkout root and the script is `dist-server/index.js`. A plain restart retains the old PM2 paths. Recreate any development processes from the new configuration as well.

## Planting activity and the seed library

Each plant ID identifies one sowing. The tracker saves dated counts and the optional packet ID with the existing plant RPC. The wire format appends a versioned JSON record to the notes column. The editor only shows the free text before it. Preserve the trailer when using external tools. Starting another sowing clears the activity. Tray counts are copied explicitly so another sowing of the same packet cannot change the first.

The web server sends all seed and tray reads and writes to PostgREST. If those functions are missing, the app shows the bundled library and tray files in read-only mode. Apply the missing migrations before enabling edits. Avoid the whole-garden import script on an existing installation because it replaces live plants and plans.

## What's here

| Path | What it is |
| --- | --- |
| `projects/site/plan.template.html` | Measured top-down plan (13 beds, dimensions, scan underlay). `__ORTHO__` is replaced with a base64 WebP of the scan. |
| `projects/site/sunmap.template.html` | Interactive sun map: daily sun hours per bed, time-of-day shadows, adjustable tree heights. `__SUNJS__` and `__DSM__` are inlined at build time. |
| `projects/site/walk.template.html` | three.js walkthrough of the scan with live sun and shadows. Loads `scene.json` and the textures in `scan/`. |
| `projects/site/sun.js` | The sun engine shared by every page and script: NOAA solar position (checked against pvlib to 0.01°), US Eastern DST, and ray-marched shadows through the height model. |
| `data/dsm.json` | Height model around the garden at 0.5 m: oaks, back-fence trees, white pines, giant arborvitae, house, shed, greenhouse, borders. Heights are estimates you can change. |
| `data/beds.json` | Bed centers and sizes in the bed-aligned frame (u → SE along the rows, v → NE). |
| `data/*.json` | Computed results: sun hours by bed, time-of-day splits, crop-shading matrix, walkthrough terrain. |
| `scan/` | The Polycam scan, cleaned and compressed: `scene.json` (glTF with embedded geometry) and seven 2048 px WebP textures. `scan/original/` (gitignored) holds the full-quality export `11_5_2026.glb` (same geometry, 4096 px JPEGs). From it, `scripts/scan/ortho.py` renders the plan underlay `docs/ortho_hi.webp` (7200 × 3200, same extent as `docs/ortho_uv.png`). It is re-runnable with `uv run --with …` (see the script). |
| `scripts/` | The processing pipeline (Python + Node). |
| `src/`, `server/` | The main React and Hono app. |
| `projects/proto/` | Standalone prototypes for the plan, sun lab and plant tracker. |
| `projects/unity/` | The separate Unity garden walkthrough. |
| `projects/video/` | Local video project with its own dependencies, when present. |
| `docs/` | Plant list from the Garden Planner, and reference renders. |

## Coordinates

- The scan's own axes are the bed-aligned frame: scan `x` = u (bearing 133°, SE), scan `-z` = v (bearing 43°, NE).
- True north: rotate the scan −43.0° about Y. That was matched to the arborvitae row on aerial imagery, agreeing within 1°.
- Location: 39.932° N, 76.280° W. Frost dates are Apr 28 and Oct 11.

## Rebuilding

```bash
# Python 3.11+ with numpy, scipy, trimesh, opencv-python-headless, matplotlib, pillow
# Node 20+ with playwright (for renders) and three@0.169.0
node scripts/sun/check_solar.js        # sun positions vs known values
python3 scripts/sun/dsm.py             # rebuild the height model -> dsm.json
(cd data && node ../scripts/sun/compute.js)            # sun hours per bed
(cd data && node ../scripts/sun/cropshade.js)          # how much a 6 ft crop in each bed shades its neighbours
```

The scripts were written in a scratch workspace, so some input and output paths (for example `../ground.npy`, `../frame.npy`, `dsm.json`) point at that layout. Adjust them to `data/` when you rerun them.

## Data contract

`data/` is the shared source the web app reads. `data/manifest.json` lists each file with its schema (`data/schema/`), size and SHA-256 under a `contractVersion`.

The web app fetches `data/manifest.json` and the files it lists through its own server, and reads and writes the season plan, plant list, seeds and trays in the PostgREST database at api.elchert.net. See [PostgreSQL setup](#postgresql-setup) above.

```bash
python3 -I scripts/data/build_manifest.py   # validate data/ and rebuild the manifest
```

Run it after any change under `data/`. Photo files stay on this Mac in `media/photos/` (gitignored); `data/photos.json` indexes them.

**One-time imports and helpers.**

| Command | What it does |
| --- | --- |
| `python3 scripts/import/import_garden_planner.py` | Imports the seed library, journal and photos from `~/Git/gardenPlanner/database/garden.db` (reads a copy; `--force` to overwrite) |
| `psql "<owner connection>" -v schema=api -f db/002_seeds_journal_photos.sql` | Adds the seeds, journal and photos tables and functions to the server |
| `python3 scripts/db/push_data.py --library` | Pushes seeds, journal and the photo index to the server |
| `uv run --with numpy --with pillow --with pygltflib python scripts/scan/ortho.py` | Renders `docs/ortho_hi.webp`, the sharp plan underlay, from `scan/original/*.glb` |

## Key findings

- Light comes mostly in the morning from the SE and runs down the rows. After about 2 pm the oaks and the back-fence trees cut most of it.
- Tall crops go in A1, A2, B1 and B2 only, short crops in A3, A4 and R, and tall plants sit on the NW side of each bed.
- Summer gives every bed 6.5–10 h of direct sun. In September the SE end drops to 1.5–3.5 h.

## Open questions

- Is there still a large tree just NE of the shed? It's marked unconfirmed in the model.
- How tall are the trees behind the back fence? The model uses 30 ft.
- What grew in each bed in 2026? That's needed for crop rotation.
