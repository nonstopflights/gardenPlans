import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'

// ---------- reading a shop page ----------

export type Lookup = (host: string) => Promise<string[]>

export const defaultLookup: Lookup = async host => (await dnsLookup(host, { all: true })).map(a => a.address)

export const LINK_TIMEOUT_MS = 8_000
export const LINK_MAX_BYTES = 2_000_000
const MAX_REDIRECTS = 3
const MAX_TEXT = 6_000

export class LinkError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 502,
  ) {
    super(message)
  }
}

/** True for loopback, private, link-local, carrier-grade NAT and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  const v4 = ip.startsWith('::ffff:') ? ip.slice(7) : ip
  if (isIP(v4) === 4) {
    const [a, b] = v4.split('.').map(Number)
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    )
  }
  const v6 = ip.toLowerCase()
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff')
}

/** Checks a URL is a public http(s) address before the server fetches it. */
export async function checkPublicUrl(raw: string, lookup: Lookup): Promise<URL> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new LinkError('That is not a web address', 400)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new LinkError('Only http and https links can be read', 400)
  if (url.username || url.password) throw new LinkError('Links with a user name or password are not read', 400)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new LinkError('Only public shop pages can be read', 400)
  }
  let addresses: string[]
  try {
    addresses = isIP(host) ? [host] : await lookup(host)
  } catch {
    throw new LinkError('That site could not be found', 502)
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new LinkError('Only public shop pages can be read', 400)
  return url
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      break
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', deg: '°', frac12: '½', frac14: '¼', frac34: '¾' }

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

function metaContent(html: string, key: string): string | undefined {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? []
  for (const tag of tags) {
    const name = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    if (name?.toLowerCase() !== key) continue
    const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(tag)
    const value = content?.[1] ?? content?.[2]
    if (value) return decodeEntities(value).trim()
  }
  return undefined
}

interface LdProduct {
  name?: string
  description?: string
}

function findProduct(node: unknown): LdProduct | undefined {
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = findProduct(n)
      if (found) return found
    }
    return undefined
  }
  if (node === null || typeof node !== 'object') return undefined
  const o = node as Record<string, unknown>
  const type = o['@type']
  if (type === 'Product' || (Array.isArray(type) && type.includes('Product'))) {
    return {
      name: typeof o.name === 'string' ? o.name : undefined,
      description: typeof o.description === 'string' ? o.description : undefined,
    }
  }
  return findProduct(o['@graph'])
}

function jsonLdProduct(html: string): LdProduct | undefined {
  const scripts = html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
  for (const [, body] of scripts) {
    try {
      const found = findProduct(JSON.parse(body))
      if (found) return found
    } catch {
      // A broken block: try the next.
    }
  }
  return undefined
}

/** The page's visible words, one block per line, without scripts, styles, navigation or footers. */
export function visibleText(html: string): string {
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html
  return decodeEntities(
    body
      .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/dt|\/dd|\/section|\/td|\/th)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(l => l !== '')
    .join('\n')
}

export interface PageText {
  title: string
  siteName: string
  /** The title line first, then the product description, then the page's own words. */
  text: string
}

/** Pulls the packet facts out of a shop page: JSON-LD product, og: tags, then the visible text. */
export function pageText(html: string, url: URL): PageText {
  const product = jsonLdProduct(html)
  const docTitle = decodeEntities(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim()
  const title = (product?.name ?? metaContent(html, 'og:title') ?? docTitle).trim()
  const siteName = metaContent(html, 'og:site_name') ?? url.hostname.replace(/^www\./, '')
  const description = product?.description ?? metaContent(html, 'og:description') ?? metaContent(html, 'description') ?? ''
  const text = [title, siteName, url.hostname, decodeEntities(description).replace(/<[^>]+>/g, ' '), visibleText(html)]
    .filter(s => s !== '')
    .join('\n')
    .slice(0, MAX_TEXT)
  return { title, siteName, text }
}

/** Fetches a public shop page (following up to three redirects, each checked) and returns its text. */
export async function readLink(raw: string, fetchFn: typeof fetch, lookup: Lookup): Promise<PageText> {
  let url = await checkPublicUrl(raw, lookup)
  for (let hop = 0; ; hop++) {
    let res: Response
    try {
      res = await fetchFn(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(LINK_TIMEOUT_MS),
        headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'GardenPlanner/1.0 (seed packet reader)' },
      })
    } catch {
      throw new LinkError('That page could not be reached', 502)
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location')
      if (!next || hop >= MAX_REDIRECTS) throw new LinkError('That page redirects too many times', 502)
      url = await checkPublicUrl(new URL(next, url).toString(), lookup)
      continue
    }
    if (!res.ok) throw new LinkError(`That page answered ${res.status}`, 502)
    const type = res.headers.get('content-type') ?? ''
    if (type !== '' && !/html|xml|text\/plain/i.test(type)) throw new LinkError('That link is not a web page', 400)
    return pageText(await readCapped(res, LINK_MAX_BYTES), url)
  }
}

// ---------- reading a packet photo ----------

export const PHOTO_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
export type PhotoMediaType = (typeof PHOTO_MEDIA_TYPES)[number]
/** Base64 characters: about 4.5 MB of image, under the API's 5 MB per image. */
export const PHOTO_MAX_CHARS = 6_000_000

export const PacketSchema = z.object({
  name: z.string().describe('The crop in a word or two, capitalised, e.g. "Tomato", "Pepper", "Kale", "Zinnia"'),
  variety: z.string().describe('The variety name as printed, without the crop word, e.g. "Cherokee Purple". Empty when none.'),
  family: z.enum(['artichoke', 'bean', 'brassica', 'flower', 'greens', 'herb', 'lettuce', 'melon', 'onion', 'pepper', 'root', 'squash', 'tomato', 'other']),
  height: z.enum(['tall', 'medium', 'short']).nullable().describe('tall: over 4 ft or trellised (pole, indeterminate, vining); medium: 2-4 ft; short: under 2 ft'),
  days: z.number().int().nullable().describe('Days to maturity or bloom; the first number of a range'),
  source: z.string().nullable().describe('The seed company'),
  spacing: z.string().nullable().describe('Plant spacing as printed, e.g. "18-24 in"'),
  depth: z.string().nullable().describe('Sowing depth as printed, e.g. "1/4 in"'),
  startIndoors: z.string().nullable().describe('When to start indoors, e.g. "6-8 weeks before last frost"'),
  sun: z.enum(['full', 'part', 'shade']).nullable(),
  readable: z.boolean().describe('False when the photo is not a seed packet or cannot be read'),
})

export type PacketReading = z.infer<typeof PacketSchema>

/** Reads one packet photo. Resolves null when the photo can't be read as a packet. */
export type PhotoReader = (image: string, mediaType: PhotoMediaType) => Promise<PacketReading | null>

const PHOTO_PROMPT = `This is a photo of a seed packet (front or back) for a home vegetable garden.
Read what is printed on it and fill in the fields. Copy measurements as printed; do not guess values that are not on the packet (use null).
Set readable to false if this is not a seed packet or the text cannot be made out.`

export function claudePhotoReader(apiKey: string): PhotoReader {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 60_000 })
  return async (image, mediaType) => {
    const response = await client.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: PHOTO_PROMPT },
          ],
        },
      ],
      output_config: { format: zodOutputFormat(PacketSchema) },
    })
    if (response.stop_reason === 'refusal') return null
    const parsed = response.parsed_output
    return parsed && parsed.readable ? parsed : null
  }
}
