import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, type ServerEnv } from './app'
import { sign, verify } from './session'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TOKEN = 'test-token'
const SECRET = 'test-secret-0123456789'
const PASS = 'open sesame'

const env: ServerEnv = {
  GARDEN_API_URL: 'https://upstream.test',
  GARDEN_API_TOKEN: TOKEN,
  GARDEN_WEB_PASSWORD: PASS,
  GARDEN_SESSION_SECRET: SECRET,
  GARDEN_DATA_DIR: path.join(repoRoot, 'data'),
  GARDEN_SCENE_PATH: path.join(repoRoot, 'scan/scene.json'),
  distDir: path.join(repoRoot, 'web/does-not-exist'),
}

interface Call { url: string; method: string; headers: Headers; body: string | null }

let calls: Call[]
let seen: string[]

function fakeUpstream(respond: () => Response = () => new Response('{"from":"upstream"}', { status: 200, headers: { 'content-type': 'application/json' } })): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init)
    calls.push({ url: req.url, method: req.method, headers: req.headers, body: req.body ? await req.text() : null })
    return respond()
  }) as typeof fetch
}

/** Sends a request and records every header and the body so the token check can see them. */
async function send(app: ReturnType<typeof createApp>, url: string, init: RequestInit = {}): Promise<{ res: Response; body: string }> {
  const res = await app.request(url, init)
  const body = await res.text()
  res.headers.forEach((v, k) => seen.push(`${k}: ${v}`))
  seen.push(body)
  return { res, body }
}

function login(app: ReturnType<typeof createApp>, passphrase: string, ip = '10.0.0.1') {
  return send(app, '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-ip': ip },
    body: JSON.stringify({ passphrase }),
  })
}

function cookieFor(expiresAtMs = Date.now() + 60_000): string {
  return `garden_session=${sign(expiresAtMs, SECRET)}`
}

beforeEach(() => {
  calls = []
  seen = []
})

afterEach(() => {
  for (const s of seen) expect(s).not.toContain(TOKEN)
})

describe('session tokens', () => {
  it('verify what they sign until they expire', () => {
    const t = sign(2_000, SECRET)
    expect(verify(t, SECRET, 1_000)).toBe(true)
    expect(verify(t, SECRET, 2_000)).toBe(false)
    expect(verify(t, 'other-secret', 1_000)).toBe(false)
    expect(verify('garbage', SECRET, 1_000)).toBe(false)
    expect(verify('', SECRET, 1_000)).toBe(false)
  })
})

describe('sign-in', () => {
  it('rejects a wrong passphrase with the exact message', async () => {
    const app = createApp(env, fakeUpstream())
    const { res, body } = await login(app, 'nope')
    expect(res.status).toBe(401)
    expect(JSON.parse(body)).toEqual({ error: "That passphrase didn't work" })
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('answers 429 on the sixth try in a minute', async () => {
    let now = 1_000_000
    const app = createApp(env, fakeUpstream(), { now: () => now, clientIp: c => c.req.header('x-test-ip') ?? '?' })
    for (let i = 0; i < 5; i++) expect((await login(app, 'nope')).res.status).toBe(401)
    const sixth = await login(app, PASS)
    expect(sixth.res.status).toBe(429)
    expect(JSON.parse(sixth.body)).toEqual({ error: 'Too many tries, wait a minute' })
    // another address is not blocked
    expect((await login(app, 'nope', '10.0.0.2')).res.status).toBe(401)
    // a minute later the first address may try again
    now += 60_001
    expect((await login(app, PASS)).res.status).toBe(204)
  })

  it('sets a 30-day HttpOnly SameSite=Lax session cookie for the right passphrase', async () => {
    const app = createApp(env, fakeUpstream())
    const { res } = await login(app, PASS)
    expect(res.status).toBe(204)
    const cookie = res.headers.get('set-cookie')!
    expect(cookie).toContain('garden_session=')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Max-Age=2592000')
    expect(cookie).not.toContain('Secure') // localhost
    const token = cookie.match(/garden_session=([^;]+)/)![1]
    expect(verify(decodeURIComponent(token), SECRET, Date.now())).toBe(true)
  })

  it('marks the cookie Secure over https', async () => {
    const app = createApp(env, fakeUpstream())
    const { res } = await send(app, 'https://garden.example.net/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passphrase: PASS }),
    })
    expect(res.headers.get('set-cookie')).toContain('Secure')
  })

  // A Secure cookie is dropped over plain http, so sign-in on the LAN would never stick.
  it('leaves the cookie non-Secure over plain http on the LAN', async () => {
    const app = createApp(env, fakeUpstream())
    const { res } = await send(app, 'http://192.168.4.50:8787/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passphrase: PASS }),
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('set-cookie')).not.toContain('Secure')
  })

  it('marks the cookie Secure behind a TLS proxy', async () => {
    const app = createApp(env, fakeUpstream())
    const { res } = await send(app, 'http://192.168.4.50:8787/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ passphrase: PASS }),
    })
    expect(res.headers.get('set-cookie')).toContain('Secure')
  })

  it('reports the session and clears it on sign-out', async () => {
    const app = createApp(env, fakeUpstream())
    expect((await send(app, '/auth/me')).res.status).toBe(401)
    const me = await send(app, '/auth/me', { headers: { cookie: cookieFor() } })
    expect(me.res.status).toBe(200)
    expect(JSON.parse(me.body)).toEqual({ ok: true })
    const out = await send(app, '/auth/logout', { method: 'POST', headers: { cookie: cookieFor() } })
    expect(out.res.status).toBe(204)
    expect(out.res.headers.get('set-cookie')).toMatch(/garden_session=;.*Max-Age=0/)
  })
})

describe('RPC proxy', () => {
  it('forwards an allowed GET with the bearer token and passes the body back', async () => {
    const app = createApp(env, fakeUpstream())
    const { res, body } = await send(app, '/api/rpc/garden_planting?year=2027', { headers: { cookie: cookieFor() } })
    expect(res.status).toBe(200)
    expect(body).toBe('{"from":"upstream"}')
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://upstream.test/rpc/garden_planting?year=2027')
    expect(calls[0].method).toBe('GET')
    expect(calls[0].headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(calls[0].headers.get('cookie')).toBeNull()
  })

  it('forwards an allowed POST body and the upstream status', async () => {
    const app = createApp(env, fakeUpstream(() => new Response('{"message":"bad"}', { status: 400 })))
    const { res, body } = await send(app, '/api/rpc/save_planting', {
      method: 'POST',
      headers: { cookie: cookieFor(), 'content-type': 'application/json' },
      body: '{"plan":{"year":2027}}',
    })
    expect(res.status).toBe(400)
    expect(body).toBe('{"message":"bad"}')
    expect(calls[0].url).toBe('https://upstream.test/rpc/save_planting')
    expect(calls[0].method).toBe('POST')
    expect(calls[0].body).toBe('{"plan":{"year":2027}}')
    expect(calls[0].headers.get('content-type')).toBe('application/json')
  })

  it('returns PostgREST errors for missing seed and tray functions without accepting a local save', async () => {
    const error = JSON.stringify({ code: 'PGRST202' })
    const app = createApp(env, fakeUpstream(() => new Response(error, { status: 404 })))
    const cookie = cookieFor()
    for (const kind of ['seeds', 'trays']) {
      const read = await send(app, '/api/rpc/garden_' + kind, { headers: { cookie } })
      const write = await send(app, '/api/rpc/save_' + kind, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: '{"items":[]}',
      })
      for (const result of [read, write]) {
        expect(result.res.status).toBe(404)
        expect(result.body).toBe(error)
      }
    }
    expect(calls).toHaveLength(4)
  })

  it('forwards the seed and tray calls', async () => {
    const app = createApp(env, fakeUpstream())
    const cookie = cookieFor()
    expect((await send(app, '/api/rpc/garden_seeds', { headers: { cookie } })).res.status).toBe(200)
    expect((await send(app, '/api/rpc/garden_trays', { headers: { cookie } })).res.status).toBe(200)
    const save = await send(app, '/api/rpc/save_trays', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{"items":[]}',
    })
    expect(save.res.status).toBe(200)
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
      'GET https://upstream.test/rpc/garden_seeds',
      'GET https://upstream.test/rpc/garden_trays',
      'POST https://upstream.test/rpc/save_trays',
    ])
    const seeds = await send(app, '/api/rpc/save_seeds', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{"items":[]}',
    })
    expect(seeds.res.status).toBe(200)
    expect(calls.at(-1)?.url).toBe('https://upstream.test/rpc/save_seeds')
    // Journal and photo saves stay off.
    expect((await send(app, '/api/rpc/save_journal', { method: 'POST', headers: { cookie } })).res.status).toBe(404)
  })

  it('needs a valid, unexpired session', async () => {
    const app = createApp(env, fakeUpstream())
    expect((await send(app, '/api/rpc/garden_plants')).res.status).toBe(401)
    const good = sign(Date.now() + 60_000, SECRET)
    const i = good.length - 3
    const tampered = good.slice(0, i) + (good[i] === 'A' ? 'B' : 'A') + good.slice(i + 1)
    expect((await send(app, '/api/rpc/garden_plants', { headers: { cookie: `garden_session=${tampered}` } })).res.status).toBe(401)
    expect((await send(app, '/api/rpc/garden_plants', { headers: { cookie: cookieFor(Date.now() - 1) } })).res.status).toBe(401)
    expect(calls).toHaveLength(0)
  })

  it('refuses RPCs and methods off the allow-list without calling upstream', async () => {
    const app = createApp(env, fakeUpstream())
    const cookie = cookieFor()
    expect((await send(app, '/api/rpc/drop_everything', { method: 'POST', headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/api/rpc/save_plants', { method: 'GET', headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/api/rpc/garden_plants', { method: 'POST', headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/api/garden_plants', { headers: { cookie } })).res.status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  it('answers 502 without detail when upstream cannot be reached', async () => {
    const app = createApp(env, (async () => {
      throw new Error(`connect ECONNREFUSED with Authorization: Bearer ${TOKEN}`)
    }) as typeof fetch)
    const { res } = await send(app, '/api/rpc/garden_plants', { headers: { cookie: cookieFor() } })
    expect(res.status).toBe(502)
  })
})

describe('static data', () => {
  it('serves data files and the scene behind the session', async () => {
    const app = createApp(env, fakeUpstream())
    expect((await send(app, '/data/manifest.json')).res.status).toBe(401)
    const m = await send(app, '/data/manifest.json', { headers: { cookie: cookieFor() } })
    expect(m.res.status).toBe(200)
    expect(JSON.parse(m.body).contractVersion).toMatch(/^1\./)
    expect((await send(app, '/data/scene.json')).res.status).toBe(401)
    const scene = await send(app, '/data/scene.json', { headers: { cookie: cookieFor() } })
    expect(scene.res.status).toBe(200)
    expect(() => JSON.parse(scene.body)).not.toThrow()
  })

  it('serves the scan textures next to scene.json, behind the session', async () => {
    const scanDir = mkdtempSync(path.join(tmpdir(), 'garden-scan-'))
    writeFileSync(path.join(scanDir, 'scene.json'), JSON.stringify({ images: [{ uri: 'baseColor_1.webp' }] }))
    writeFileSync(path.join(scanDir, 'baseColor_1.webp'), Buffer.from('RIFF0000WEBPVP8 '))
    writeFileSync(path.join(scanDir, 'notes.txt'), 'not a texture')
    const app = createApp({ ...env, GARDEN_SCENE_PATH: path.join(scanDir, 'scene.json') }, fakeUpstream())
    const cookie = cookieFor()
    expect((await send(app, '/data/baseColor_1.webp')).res.status).toBe(401)
    const tex = await send(app, '/data/baseColor_1.webp', { headers: { cookie } })
    expect(tex.res.status).toBe(200)
    expect(tex.res.headers.get('content-type')).toBe('image/webp')
    expect(tex.body.startsWith('RIFF')).toBe(true)
    // Only textures come from the scan folder; data/ still serves its own files.
    expect((await send(app, '/data/notes.txt', { headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/data/missing.webp', { headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/data/manifest.json', { headers: { cookie } })).res.status).toBe(200)
  })

  it('serves the real scan textures that scene.json names', async () => {
    const app = createApp(env, fakeUpstream())
    const cookie = cookieFor()
    const scene = JSON.parse((await send(app, '/data/scene.json', { headers: { cookie } })).body) as { images: { uri: string }[] }
    expect(scene.images.length).toBeGreaterThan(0)
    for (const img of scene.images) {
      const res = await app.request(`/data/${img.uri}`, { headers: { cookie } })
      expect(res.status).toBe(200)
      await res.arrayBuffer()
    }
  })

  it('does not serve files outside the data folder', async () => {
    const app = createApp(env, fakeUpstream())
    const cookie = cookieFor()
    expect((await send(app, '/data/../db/001_garden.sql', { headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/data/..%2fdb%2f001_garden.sql', { headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/data/%2e%2e/db/001_garden.sql', { headers: { cookie } })).res.status).toBe(404)
    expect((await send(app, '/data/missing.json', { headers: { cookie } })).res.status).toBe(404)
  })
})

describe('the app shell', () => {
  it('serves built files and falls back to index.html for app routes only', async () => {
    const dist = mkdtempSync(path.join(tmpdir(), 'garden-dist-'))
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Garden</title>')
    mkdirSync(path.join(dist, 'assets'))
    writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)')
    const app = createApp({ ...env, distDir: dist }, fakeUpstream())
    const js = await send(app, '/assets/app.js')
    expect(js.res.status).toBe(200)
    expect(js.body).toBe('console.log(1)')
    const route = await send(app, '/season')
    expect(route.res.status).toBe(200)
    expect(route.body).toContain('<title>Garden</title>')
    expect((await send(app, '/')).res.status).toBe(200)
    expect((await send(app, '/data/../db/001_garden.sql')).res.status).toBe(404)
    expect((await send(app, '/assets/missing.js')).res.status).toBe(404)
  })
})
