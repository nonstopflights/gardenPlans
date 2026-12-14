# Garden web app

The garden in a browser: **Plan and sun**, **Season**, **Plants** and the 3D **Walkthrough**. This is the garden's main app and the source of truth for every screen. It reads `data/` and saves the season plan, plant list, seed library and trays to the PostgREST database. It runs on a Mac under pm2.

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
| `GARDEN_DATA_DIR` | `../data` | The repo's `data/` folder. |
| `GARDEN_SCENE_PATH` | `../scan/scene.json` | The scan. Its textures (`baseColor_*.webp`) must be in the same folder. |
| `GARDEN_PHOTOS_DIR` | `../media/photos` | Plant photos shown on Plants and Season. Served only to a signed-in session. The photos are not in git. |
| `ANTHROPIC_API_KEY` | unset | Optional. Lets the server read seed packet photos with Claude. |

Relative paths are resolved from the folder you start the server in, which is `web/` for the npm scripts and pm2.

The server loads `web/.env.local` (gitignored) at startup; variables already in the environment win. Copy `.env.example` to `.env.local` and fill it in.

## Develop

Node 22 or later.

```bash
cd web
npm install
cp .env.example .env.local   # then fill it in
npm run dev:server   # the API server on :8787, restarts on change
npm run dev          # Vite on :5173, in a second terminal; open this one
```

Vite forwards `/api`, `/auth` and `/data` to the server on :8787. To run the built app without pm2:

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
cd web
npm run build
pm2 start ecosystem.config.cjs --only garden-web
pm2 save                     # keep it in the list pm2 restores at login (after `pm2 startup` once)
```

After pulling changes, run `npm run build` and `pm2 restart garden-web`. For development, `pm2 start ecosystem.config.cjs --only garden-api,garden-vite`. Don't run `garden-web` and `garden-api` together: both use :8787.

The session cookie is marked `Secure` only when the request came over HTTPS (directly, or through a proxy that sends `X-Forwarded-Proto: https`), so signing in works both at `http://<LAN IP>:8787` and behind a TLS proxy.

**Still open:** where this is hosted and under which domain. Nothing in the app assumes either.

## Planting activity and the seed library

Each plant ID identifies one sowing. The tracker saves dated counts and the optional packet ID with the existing plant RPC. The wire format appends a versioned JSON record to the notes column. The editor only shows the free text before it. Preserve the trailer when using external tools. Starting another sowing clears the activity. Tray counts are copied explicitly so another sowing of the same packet cannot change the first.

The web server sends all seed and tray reads and writes to PostgREST. If those functions are missing, the app shows the bundled library and tray files in read-only mode. Apply the missing migrations before enabling edits. Avoid the whole-garden import script on an existing installation because it replaces live plants and plans.
