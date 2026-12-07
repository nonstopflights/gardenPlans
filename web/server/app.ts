import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { serveStatic } from '@hono/node-server/serve-static'
import { getConnInfo } from '@hono/node-server/conninfo'
import { sameSecret, sign, verify } from './session.js'
import {
  claudePhotoReader,
  defaultLookup,
  LinkError,
  PHOTO_MAX_CHARS,
  PHOTO_MEDIA_TYPES,
  readLink,
  type Lookup,
  type PhotoMediaType,
  type PhotoReader,
} from './packet.js'

export interface ServerEnv {
  GARDEN_API_URL: string
  /** Read only here and sent only to GARDEN_API_URL; never logged or returned. */
  GARDEN_API_TOKEN: string
  GARDEN_WEB_PASSWORD: string
  GARDEN_SESSION_SECRET: string
  /** Absolute path of the repo's data/ folder. */
  GARDEN_DATA_DIR: string
  /** Absolute path of scan/scene.json. */
  GARDEN_SCENE_PATH: string
  /** Absolute path of media/photos (plant photos, gitignored). Optional: without it photos 404. */
  GARDEN_PHOTOS_DIR?: string
  /** Absolute path of the built SPA (web/dist). */
  distDir: string
  /** Optional: turns on reading seed packet photos. Sent only to the Claude API. */
  ANTHROPIC_API_KEY?: string
}

export interface AppOptions {
  now?: () => number
  /** The address sign-in failures are counted against. */
  clientIp?: (c: Context) => string
  /** Resolves a host name for the packet link reader (tests pass a fake). */
  lookup?: Lookup
  /** Reads a packet photo; defaults to Claude when ANTHROPIC_API_KEY is set. */
  photoReader?: PhotoReader | null
}

export const SESSION_COOKIE = 'garden_session'
export const SESSION_SECONDS = 30 * 24 * 60 * 60
const MAX_FAILURES = 5
const FAILURE_WINDOW_MS = 60_000

/** The PostgREST RPCs the app may call, with their methods. */
const ALLOWED_RPC: Record<string, 'GET' | 'POST'> = {
  garden_plants: 'GET',
  garden_planting: 'GET',
  garden_seeds: 'GET',
  garden_trays: 'GET',
  save_plants: 'POST',
  save_planting: 'POST',
  save_trays: 'POST',
  save_seeds: 'POST',
}

// Secure only when the browser reached us over HTTPS (directly or via a TLS proxy).
// Browsers drop Secure cookies on plain http, which broke sign-in at http://<LAN IP>.
function overHttps(c: Context): boolean {
  if (new URL(c.req.url).protocol === 'https:') return true
  const forwarded = c.req.header('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  return forwarded === 'https'
}

function defaultClientIp(c: Context): string {
  try {
    return getConnInfo(c).remote.address ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

export function createApp(env: ServerEnv, fetchFn: typeof fetch = fetch, opts: AppOptions = {}) {
  const now = opts.now ?? Date.now
  const clientIp = opts.clientIp ?? defaultClientIp
  const failures = new Map<string, number[]>()
  const lookup = opts.lookup ?? defaultLookup
  const photoReader =
    opts.photoReader !== undefined ? opts.photoReader : env.ANTHROPIC_API_KEY ? claudePhotoReader(env.ANTHROPIC_API_KEY) : null
  const app = new Hono()

  const signedIn = (c: Context): boolean => {
    const token = getCookie(c, SESSION_COOKIE)
    return token !== undefined && verify(token, env.GARDEN_SESSION_SECRET, now())
  }
  const notFound = (c: Context) => c.json({ error: 'Not found' }, 404)

  // ---------- sign-in ----------

  app.post('/auth/login', async c => {
    const ip = clientIp(c)
    const t = now()
    const recent = (failures.get(ip) ?? []).filter(at => t - at < FAILURE_WINDOW_MS)
    failures.set(ip, recent)
    if (recent.length >= MAX_FAILURES) return c.json({ error: 'Too many tries, wait a minute' }, 429)

    let passphrase = ''
    try {
      const body = (await c.req.json()) as { passphrase?: unknown }
      if (typeof body.passphrase === 'string') passphrase = body.passphrase
    } catch {
      // not JSON: treated as a wrong passphrase
    }
    if (!env.GARDEN_WEB_PASSWORD || !sameSecret(passphrase, env.GARDEN_WEB_PASSWORD)) {
      recent.push(t)
      return c.json({ error: "That passphrase didn't work" }, 401)
    }
    failures.delete(ip)
    setCookie(c, SESSION_COOKIE, sign(t + SESSION_SECONDS * 1000, env.GARDEN_SESSION_SECRET), {
      httpOnly: true,
      sameSite: 'Lax',
      secure: overHttps(c),
      path: '/',
      maxAge: SESSION_SECONDS,
    })
    return c.body(null, 204)
  })

  app.post('/auth/logout', c => {
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.body(null, 204)
  })

  app.get('/auth/me', c => (signedIn(c) ? c.json({ ok: true }) : c.json({ error: 'Sign in first' }, 401)))

  // ---------- everything under /api and /data needs a session ----------

  const requireSession = async (c: Context, next: () => Promise<void>) => {
    if (!signedIn(c)) return c.json({ error: 'Sign in first' }, 401)
    await next()
  }
  app.use('/api/*', requireSession)
  app.use('/data/*', requireSession)
  app.use('/media/*', requireSession)

  app.all('/api/rpc/:name', async c => {
    const name = c.req.param('name')
    const method = ALLOWED_RPC[name]
    if (!method || c.req.method !== method) return notFound(c)
    const search = new URL(c.req.url).search
    const headers: Record<string, string> = {
      Authorization: `Bearer ${env.GARDEN_API_TOKEN}`,
      Accept: 'application/json',
    }
    let body: string | undefined
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json'
      body = await c.req.text()
    }
    let upstream: Response
    try {
      upstream = await fetchFn(`${env.GARDEN_API_URL.replace(/\/+$/, '')}/rpc/${name}${search}`, { method, headers, body })
    } catch {
      return c.json({ error: 'The garden server could not be reached' }, 502)
    }
    const text = await upstream.text()
    const nullBody = upstream.status === 204 || upstream.status === 205 || upstream.status === 304
    return new Response(nullBody ? null : text, {
      status: upstream.status,
      headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json' },
    })
  })

  // ---------- seed packets ----------

  app.get('/api/packet/status', c => c.json({ photo: photoReader !== null }))

  app.post('/api/packet/link', async c => {
    let url = ''
    try {
      const body = (await c.req.json()) as { url?: unknown }
      if (typeof body.url === 'string') url = body.url.trim()
    } catch {
      // Falls through to the empty-link answer.
    }
    if (url === '') return c.json({ error: 'Paste a link to the seed’s shop page' }, 400)
    try {
      return c.json(await readLink(url, fetchFn, lookup))
    } catch (err) {
      if (err instanceof LinkError) return c.json({ error: err.message }, err.status)
      return c.json({ error: 'That page could not be read' }, 502)
    }
  })

  app.post('/api/packet/photo', async c => {
    if (photoReader === null) return c.json({ error: 'Photo reading is off on this server' }, 501)
    let image = ''
    let mediaType = ''
    try {
      const body = (await c.req.json()) as { image?: unknown; mediaType?: unknown }
      if (typeof body.image === 'string') image = body.image
      if (typeof body.mediaType === 'string') mediaType = body.mediaType
    } catch {
      // Falls through to the missing-photo answer.
    }
    if (image === '' || !(PHOTO_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
      return c.json({ error: 'Send a JPEG, PNG, WebP or GIF photo' }, 400)
    }
    if (image.length > PHOTO_MAX_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
      return c.json({ error: 'That photo is too large or not an image' }, 400)
    }
    try {
      const fields = await photoReader(image, mediaType as PhotoMediaType)
      if (fields === null) return c.json({ error: 'That photo could not be read as a seed packet' }, 422)
      return c.json(fields)
    } catch {
      // The reason stays on the server: it may name the key or the account.
      return c.json({ error: 'The photo reader is not answering, try again or type it in' }, 502)
    }
  })

  app.all('/api/*', notFound)

  app.get('/data/scene.json', serveStatic({ path: env.GARDEN_SCENE_PATH }))
  // scene.json names its textures by bare file name (baseColor_1.webp), so the loader asks for
  // /data/<name>.webp; those come from the scan folder beside scene.json, not from data/.
  const sceneDir = path.dirname(env.GARDEN_SCENE_PATH)
  app.get('/data/:texture{[A-Za-z0-9_-]+\\.webp}', async (c, next) => {
    const file = path.join(sceneDir, c.req.param('texture'))
    if (!existsSync(file)) return notFound(c)
    return serveStatic({ path: file })(c, next)
  })
  // The optional Gaussian splat of the garden (scripts/scan/splat.py or a photo-trained export), beside scene.json.
  app.on(['GET', 'HEAD'], '/data/:splat{scan\\.(?:splat|ksplat|ply)}', async (c, next) => {
    const file = path.join(sceneDir, c.req.param('splat'))
    if (!existsSync(file)) return notFound(c)
    return serveStatic({ path: file })(c, next)
  })
  // Plant photos: one plain file name (no folders, no dot-dot), image types only.
  app.get('/media/photos/:file{[A-Za-z0-9][A-Za-z0-9._-]*\\.(?:jpe?g|png|webp|heic)}', async (c, next) => {
    if (!env.GARDEN_PHOTOS_DIR) return c.json({ error: 'Photos are not set up' }, 404)
    const file = path.join(env.GARDEN_PHOTOS_DIR, c.req.param('file'))
    c.header('Cache-Control', 'private, max-age=86400')
    return serveStatic({ path: file })(c, next)
  })
  app.get('/media/*', c => c.json({ error: 'Not found' }, 404))
  app.get('/data/*', serveStatic({ root: env.GARDEN_DATA_DIR, rewriteRequestPath: p => p.replace(/^\/data/, '') }))
  app.all('/data/*', notFound)

  // ---------- the app shell ----------

  if (existsSync(env.distDir)) {
    const indexPath = path.join(env.distDir, 'index.html')
    app.get('*', serveStatic({ root: env.distDir }))
    app.get('*', async c => {
      // App routes have no extension; a missing file with one is a real 404.
      if (path.extname(c.req.path) !== '') return notFound(c)
      return c.html(await readFile(indexPath, 'utf8'))
    })
  }
  app.all('*', notFound)

  return app
}
