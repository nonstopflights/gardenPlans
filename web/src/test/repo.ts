import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/** The repository root (two levels above web/src/test). */
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const dataDir = path.join(repoRoot, 'data')

export function readRepoJSON<T = unknown>(rel: string): T {
  return JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8')) as T
}

/**
 * A fetch that serves `/data/<file>` from the repo's data/ folder, with optional
 * per-path overrides (a JSON value to return instead of the file).
 */
export function dataFetch(overrides: Record<string, unknown> = {}): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
    const rel = url.replace(/^\/data\//, '')
    if (rel in overrides) return new Response(JSON.stringify(overrides[rel]), { status: 200 })
    try {
      return new Response(readFileSync(path.join(dataDir, rel)), { status: 200 })
    } catch {
      return new Response('not found', { status: 404 })
    }
  }) as typeof fetch
}
