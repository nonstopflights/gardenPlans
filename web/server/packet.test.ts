import { describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, type ServerEnv } from './app'
import { sign } from './session'
import { checkPublicUrl, isPrivateAddress, pageText, type PacketReading } from './packet'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SECRET = 'test-secret-0123456789'
const env: ServerEnv = {
  GARDEN_API_URL: 'https://upstream.test',
  GARDEN_API_TOKEN: 'test-token',
  GARDEN_WEB_PASSWORD: 'pass',
  GARDEN_SESSION_SECRET: SECRET,
  GARDEN_DATA_DIR: path.join(repoRoot, 'data'),
  GARDEN_SCENE_PATH: path.join(repoRoot, 'scan/scene.json'),
  distDir: path.join(repoRoot, 'web/does-not-exist'),
}
const cookie = () => `garden_session=${sign(Date.now() + 60_000, SECRET)}`
const publicDns = async () => ['93.184.216.34']

const SHOP_PAGE = `<!doctype html><html><head>
<title>Cherokee Purple Tomato – Baker Creek</title>
<meta property="og:site_name" content="Baker Creek Heirloom Seeds">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BreadcrumbList"},{"@type":"Product","name":"Tomato, Cherokee Purple","description":"80 days. Indeterminate. An old Tennessee heirloom &amp; a favourite."}]}</script>
</head><body><nav>Shop Vegetables</nav><main><h1>Tomato, Cherokee Purple</h1><p>Start indoors 6-8 weeks before last frost.</p><p>Spacing: 24&quot;</p></main><footer>© shop</footer></body></html>`

function post(app: ReturnType<typeof createApp>, url: string, body: unknown) {
  return app.request(url, { method: 'POST', headers: { cookie: cookie(), 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

describe('link guard', () => {
  it('knows private addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.5', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
    for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false)
  })

  it('refuses local, private and non-http links', async () => {
    await expect(checkPublicUrl('file:///etc/passwd', publicDns)).rejects.toThrow('Only http and https')
    await expect(checkPublicUrl('http://localhost:8787/api', publicDns)).rejects.toThrow('public shop pages')
    await expect(checkPublicUrl('http://169.254.169.254/latest', publicDns)).rejects.toThrow('public shop pages')
    await expect(checkPublicUrl('https://shop.test/x', async () => ['10.0.0.8'])).rejects.toThrow('public shop pages')
    await expect(checkPublicUrl('https://user:pw@shop.test/x', publicDns)).rejects.toThrow('user name')
    await expect(checkPublicUrl('https://shop.test/x', publicDns)).resolves.toBeInstanceOf(URL)
  })
})

describe('pageText', () => {
  it('puts the product name first, then its description and the visible words', () => {
    const page = pageText(SHOP_PAGE, new URL('https://www.rareseeds.com/tomato-cherokee-purple'))
    expect(page.title).toBe('Tomato, Cherokee Purple')
    expect(page.siteName).toBe('Baker Creek Heirloom Seeds')
    const lines = page.text.split('\n')
    expect(lines[0]).toBe('Tomato, Cherokee Purple')
    expect(page.text).toContain('80 days. Indeterminate. An old Tennessee heirloom & a favourite.')
    expect(page.text).toContain('Spacing: 24"')
    expect(page.text).not.toContain('Shop Vegetables')
  })
})

describe('POST /api/packet/link', () => {
  it('needs a session', async () => {
    const app = createApp(env, vi.fn() as unknown as typeof fetch, { lookup: publicDns })
    const res = await app.request('/api/packet/link', { method: 'POST', body: '{}' })
    expect(res.status).toBe(401)
  })

  it('reads a shop page, following a checked redirect', async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === 'https://shop.test/p') return new Response(null, { status: 301, headers: { location: '/product' } })
      return new Response(SHOP_PAGE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
    })
    const app = createApp(env, fetchFn as unknown as typeof fetch, { lookup: publicDns })
    const res = await post(app, '/api/packet/link', { url: 'https://shop.test/p' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { title: string; text: string }
    expect(body.title).toBe('Tomato, Cherokee Purple')
    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(String(fetchFn.mock.calls[1][0])).toBe('https://shop.test/product')
  })

  it('refuses a redirect into the private network', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8787/api/rpc/garden_plants' } }))
    const app = createApp(env, fetchFn as unknown as typeof fetch, { lookup: publicDns })
    const res = await post(app, '/api/packet/link', { url: 'https://shop.test/p' })
    expect(res.status).toBe(400)
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('answers 400 for an empty link and 502 when the page fails', async () => {
    const fetchFn = vi.fn(async () => new Response('gone', { status: 404 }))
    const app = createApp(env, fetchFn as unknown as typeof fetch, { lookup: publicDns })
    expect((await post(app, '/api/packet/link', { url: ' ' })).status).toBe(400)
    const res = await post(app, '/api/packet/link', { url: 'https://shop.test/p' })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'That page answered 404' })
  })
})

describe('POST /api/packet/photo', () => {
  const READING: PacketReading = {
    name: 'Pepper',
    variety: 'Jimmy Nardello',
    family: 'pepper',
    height: 'medium',
    days: 75,
    source: 'Seed Savers Exchange',
    spacing: '18 in',
    depth: '1/4 in',
    startIndoors: '8-10 weeks before last frost',
    sun: 'full',
    readable: true,
  }

  it('is off without a key', async () => {
    const app = createApp(env, vi.fn() as unknown as typeof fetch)
    expect(await (await app.request('/api/packet/status', { headers: { cookie: cookie() } })).json()).toEqual({ photo: false })
    const res = await post(app, '/api/packet/photo', { image: 'aGVsbG8=', mediaType: 'image/jpeg' })
    expect(res.status).toBe(501)
  })

  it('hands the photo to the reader and returns its fields', async () => {
    const reader = vi.fn(async () => READING)
    const app = createApp(env, vi.fn() as unknown as typeof fetch, { photoReader: reader })
    expect(await (await app.request('/api/packet/status', { headers: { cookie: cookie() } })).json()).toEqual({ photo: true })
    const res = await post(app, '/api/packet/photo', { image: 'aGVsbG8=', mediaType: 'image/jpeg' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(READING)
    expect(reader).toHaveBeenCalledWith('aGVsbG8=', 'image/jpeg')
  })

  it('checks the photo and hides reader errors', async () => {
    const reader = vi.fn(async () => {
      throw new Error('invalid x-api-key sk-ant-secret')
    })
    const app = createApp(env, vi.fn() as unknown as typeof fetch, { photoReader: reader })
    expect((await post(app, '/api/packet/photo', { image: 'aGVsbG8=', mediaType: 'image/tiff' })).status).toBe(400)
    expect((await post(app, '/api/packet/photo', { image: 'not base64!', mediaType: 'image/png' })).status).toBe(400)
    const res = await post(app, '/api/packet/photo', { image: 'aGVsbG8=', mediaType: 'image/png' })
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain('sk-ant')
  })

  it('answers 422 when the photo is not a packet', async () => {
    const app = createApp(env, vi.fn() as unknown as typeof fetch, { photoReader: async () => null })
    expect((await post(app, '/api/packet/photo', { image: 'aGVsbG8=', mediaType: 'image/png' })).status).toBe(422)
  })
})
