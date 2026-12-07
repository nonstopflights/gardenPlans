# Garden web app

The garden in a browser: **Plan and sun**, **Season**, **Plants** and the 3D **Walkthrough**. It works alongside the Mac app in `app/`. Both read `data/` and save the season plan and plant list to the same PostgREST database.

The app has two parts:

- a Vite + React single-page app in `src/`
- a small Hono server in `server/`

The browser only talks to the server. The server does four jobs:

- serves the built app
- serves `data/` and the scan (`scan/scene.json` and its WebP textures) under `/data/`
- checks the sign-in cookie
- forwards seven PostgREST calls, adding the API token: `garden_plants`, `garden_planting`, `garden_seeds`, `garden_trays`, `save_plants`, `save_planting` and `save_trays` (the tray calls need `db/003_trays.sql`)

The token never reaches the browser.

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
| `GARDEN_PHOTOS_DIR` | `../media/photos` | Plant photos shown on Plants and Season. Served only to a signed-in session. The photos are not in git; in Docker the image expects them mounted at `/app/media/photos` (`-v /path/to/media/photos:/app/media/photos:ro`). |

Relative paths are resolved from the folder you start the server in, which is `web/` for the npm scripts.

## Develop

Node 22 or later.

```bash
cd web
npm install
export GARDEN_API_TOKEN=… GARDEN_WEB_PASSWORD=… GARDEN_SESSION_SECRET=…
npm run dev:server   # the API server on :8787, restarts on change
npm run dev          # Vite on :5173, in a second terminal; open this one
```

Vite forwards `/api`, `/auth` and `/data` to the server on :8787. To run the built app the way it is deployed:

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

## Deploy with Docker

The image needs `data/` and `scan/`, so build it from the **repo root**:

```bash
docker build -f web/Dockerfile -t garden-web .
docker run -p 8787:8787 \
  -e GARDEN_API_TOKEN=… -e GARDEN_WEB_PASSWORD=… -e GARDEN_SESSION_SECRET=… \
  garden-web
```

- The image is built in stages on `node:22-alpine`.
- It runs `node dist-server/index.js` as the unprivileged `node` user.
- It includes `data/`, `scan/scene.json` and the scan's textures.
- `web/Dockerfile.dockerignore` keeps the rest of the repo out of the build context.

When the server isn't on localhost, the session cookie is marked `Secure`, so serve the app over HTTPS, for example behind a reverse proxy that terminates TLS.

**Still open:** where this is hosted and under which domain. Nothing in the app assumes either.
