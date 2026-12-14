export interface Auth {
  /** True when the session cookie is valid; false on 401. Throws when the server can't be reached. */
  me(): Promise<boolean>
  /** null on success, else the message to show. */
  login(passphrase: string): Promise<string | null>
  logout(): Promise<void>
}

const WRONG = "That passphrase didn't work"

export function createAuth(fetchFn: typeof fetch): Auth {
  return {
    async me() {
      const res = await fetchFn('/auth/me', { credentials: 'same-origin' })
      if (res.status === 401) return false
      return res.ok
    },
    async login(passphrase) {
      let res: Response
      try {
        res = await fetchFn('/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passphrase }),
        })
      } catch {
        return "Can't reach the garden server"
      }
      if (res.ok) return null
      try {
        const body = (await res.json()) as { error?: unknown }
        if (typeof body.error === 'string' && body.error !== '') return body.error
      } catch {
        // not JSON
      }
      return res.status === 401 ? WRONG : "Can't reach the garden server"
    },
    async logout() {
      try {
        await fetchFn('/auth/logout', { method: 'POST', credentials: 'same-origin' })
      } catch {
        // Signed out locally either way; the cookie expires on its own.
      }
    },
  }
}
