import { createHmac, timingSafeEqual } from 'node:crypto'

// A session token is "<expiresAtMs>.<base64url HMAC-SHA256 of expiresAtMs>".

function mac(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

export function sign(expiresAtMs: number, secret: string): string {
  const payload = String(Math.floor(expiresAtMs))
  return `${payload}.${mac(payload, secret)}`
}

export function verify(token: string, secret: string, nowMs: number): boolean {
  if (!token || !secret) return false
  const dot = token.indexOf('.')
  if (dot <= 0) return false
  const payload = token.slice(0, dot)
  if (!/^\d+$/.test(payload)) return false
  const given = Buffer.from(token.slice(dot + 1))
  const expected = Buffer.from(mac(payload, secret))
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false
  return Number(payload) > nowMs
}

/** Constant-time comparison of two secrets of any length. */
export function sameSecret(a: string, b: string): boolean {
  const ha = createHmac('sha256', 'compare').update(a).digest()
  const hb = createHmac('sha256', 'compare').update(b).digest()
  return timingSafeEqual(ha, hb)
}
