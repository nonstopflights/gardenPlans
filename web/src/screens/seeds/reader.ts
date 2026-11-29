import type { Height } from '../../data/types'
import { parsePacket, type PacketFields } from './packet'
import type { Sun } from './sunFit'

/** What the server's photo reader returns: every field, null when the packet doesn't say. */
interface PhotoReading {
  name: string
  variety: string
  family: string
  height: Height | null
  days: number | null
  source: string | null
  spacing: string | null
  depth: string | null
  startIndoors: string | null
  sun: Sun | null
}

export class ReadError extends Error {}

async function postJson(fetchFn: typeof fetch, path: string, body: unknown): Promise<Response> {
  try {
    return await fetchFn(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new ReadError("Can't reach the garden server")
  }
}

async function errorText(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown }
    return typeof body.error === 'string' ? body.error : fallback
  } catch {
    return fallback
  }
}

/** True when the server can read packet photos (it has an API key). */
export async function photoReading(fetchFn: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchFn('/api/packet/status', { credentials: 'same-origin' })
    if (!res.ok) return false
    return ((await res.json()) as { photo?: unknown }).photo === true
  } catch {
    return false
  }
}

/** Reads a shop page through the server and parses its words. */
export async function readLink(url: string, fetchFn: typeof fetch = fetch): Promise<PacketFields> {
  const res = await postJson(fetchFn, '/api/packet/link', { url })
  if (!res.ok) throw new ReadError(await errorText(res, 'That page could not be read'))
  const page = (await res.json()) as { text: string }
  return parsePacket(page.text)
}

/** Sends a photo (base64, no data: prefix) to the server's reader. */
export async function readPhoto(image: string, mediaType: string, fetchFn: typeof fetch = fetch): Promise<PacketFields> {
  const res = await postJson(fetchFn, '/api/packet/photo', { image, mediaType })
  if (res.status === 501) throw new ReadError('Photo reading is off on this server. Paste the link or type the packet instead.')
  if (res.status === 422) throw new ReadError("That photo doesn't read as a seed packet. Try the front of the packet, flat and in good light.")
  if (!res.ok) throw new ReadError(await errorText(res, 'The photo could not be read'))
  const r = (await res.json()) as PhotoReading
  const fields: PacketFields = { name: r.name, variety: r.variety, family: r.family }
  if (r.height) fields.height = r.height
  if (r.days) fields.days = r.days
  if (r.source) fields.source = r.source
  if (r.spacing) fields.spacing = r.spacing
  if (r.depth) fields.depth = r.depth
  if (r.startIndoors) fields.startIndoors = r.startIndoors
  if (r.sun) fields.sun = r.sun
  return fields
}

/** The longest side the reader needs; larger photos only cost upload time. */
const MAX_SIDE = 1568

/** Shrinks a camera photo to a JPEG the reader takes, as base64 without the data: prefix. */
export async function photoToJpeg(file: File): Promise<{ image: string; mediaType: 'image/jpeg' }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new ReadError('This browser cannot prepare the photo')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const url = canvas.toDataURL('image/jpeg', 0.85)
  return { image: url.slice(url.indexOf(',') + 1), mediaType: 'image/jpeg' }
}
