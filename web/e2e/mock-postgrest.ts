// An in-process stand-in for PostgREST: the garden RPCs (plants, planting, seeds, trays), with saves kept in memory.
// The garden server is pointed at it with GARDEN_API_URL; stop() and start() simulate an outage.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data')

export const MOCK_TOKEN = 'e2e-token'
/** Where the e2e mock listens; playwright.config.ts points the garden server here. */
export const MOCK_PORT = 54321
/** The passphrase the e2e garden server is started with. */
export const E2E_PASSWORD = 'e2e-passphrase'

export interface SaveCall {
  rpc: 'save_plants' | 'save_planting' | 'save_trays' | 'save_seeds'
  body: unknown
}

export interface MockPostgrest {
  readonly url: string
  /** Every save the mock accepted, oldest first. */
  readonly saves: SaveCall[]
  plants: unknown[]
  /** null until the first save_planting, like a fresh database. */
  planting: unknown
  /** Seed trays; empty until the first save_trays. */
  trays: unknown[]
  start(): Promise<void>
  stop(): Promise<void>
  /** Back to the starting data: plants from data/plants.json, no season plan. */
  reset(): void
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = ''
    req.setEncoding('utf8')
    req.on('data', c => (s += c))
    req.on('end', () => resolve(s))
    req.on('error', reject)
  })
}

export function createMockPostgrest(port: number): MockPostgrest {
  let server: Server | null = null
  let seeds: unknown[] = []
  const sockets = new Set<import('node:net').Socket>()

  const mock: MockPostgrest = {
    url: `http://127.0.0.1:${port}`,
    saves: [],
    plants: [],
    planting: null,
    trays: [],
    reset() {
      mock.saves.length = 0
      mock.plants = JSON.parse(readFileSync(path.join(dataDir, 'plants.json'), 'utf8')) as unknown[]
      mock.planting = null
      mock.trays = []
      seeds = JSON.parse(readFileSync(path.join(dataDir, 'seeds.json'), 'utf8')) as unknown[]
    },
    start() {
      return new Promise((resolve, reject) => {
        const s = createServer((req, res) => void handle(req, res))
        s.on('connection', sock => {
          sockets.add(sock)
          sock.on('close', () => sockets.delete(sock))
        })
        s.once('error', reject)
        s.listen(port, '127.0.0.1', () => {
          server = s
          resolve()
        })
      })
    },
    stop() {
      return new Promise(resolve => {
        const s = server
        server = null
        if (!s) return resolve()
        // Drop keep-alive connections too, so the next request really fails.
        for (const sock of sockets) sock.destroy()
        s.close(() => resolve())
      })
    },
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (req.headers.authorization !== `Bearer ${MOCK_TOKEN}`) return send(401, { message: 'JWT invalid' })
    const url = new URL(req.url ?? '/', mock.url)
    const route = `${req.method} ${url.pathname}`
    if (route === 'GET /rpc/garden_plants') return send(200, mock.plants)
    if (route === 'GET /rpc/garden_planting') return send(200, mock.planting)
    if (route === 'GET /rpc/garden_seeds') return send(200, seeds)
    if (route === 'GET /rpc/garden_trays') return send(200, mock.trays)
    if (route === 'POST /rpc/save_trays') {
      let body: { items?: unknown }
      try {
        body = JSON.parse(await readBody(req)) as typeof body
      } catch {
        return send(400, { message: 'Body is not JSON' })
      }
      if (!Array.isArray(body.items)) return send(400, { message: 'items must be a JSON array of trays' })
      mock.trays = body.items
      mock.saves.push({ rpc: 'save_trays', body })
      return send(200, mock.trays)
    }
    if (route === 'POST /rpc/save_seeds') {
      let body: { items?: unknown }
      try {
        body = JSON.parse(await readBody(req)) as typeof body
      } catch {
        return send(400, { message: 'Body is not JSON' })
      }
      if (!Array.isArray(body.items)) return send(400, { message: 'items must be a JSON array of seeds' })
      seeds = body.items
      mock.saves.push({ rpc: 'save_seeds', body })
      return send(200, seeds)
    }
    if (route === 'POST /rpc/save_plants' || route === 'POST /rpc/save_planting') {
      let body: { items?: unknown; plan?: unknown }
      try {
        body = JSON.parse(await readBody(req)) as typeof body
      } catch {
        return send(400, { message: 'Body is not JSON' })
      }
      if (route === 'POST /rpc/save_plants') {
        if (!Array.isArray(body.items)) return send(400, { message: 'items must be a JSON array of plants' })
        mock.plants = body.items
        mock.saves.push({ rpc: 'save_plants', body })
        return send(200, mock.plants)
      }
      if (!body.plan || typeof body.plan !== 'object') return send(400, { message: 'plan needs a year and a beds array' })
      mock.planting = body.plan
      mock.saves.push({ rpc: 'save_planting', body })
      return send(200, mock.planting)
    }
    send(404, { message: `No route ${route}` })
  }

  mock.reset()
  return mock
}
