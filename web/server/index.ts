import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp, type ServerEnv } from './app.js'

// Runs from server/ (tsx) or dist-server/ (built); the SPA is in ../dist either way.
const here = path.dirname(fileURLToPath(import.meta.url))

// Local development settings (gitignored). Variables already in the environment win.
try {
  process.loadEnvFile(path.resolve(here, '../.env.local'))
} catch {
  // No .env.local: rely on the environment (pm2 or the shell).
}

const required = ['GARDEN_API_TOKEN', 'GARDEN_WEB_PASSWORD', 'GARDEN_SESSION_SECRET'] as const
const missing = required.filter(name => !process.env[name])
if (missing.length > 0) {
  // Names only, never values.
  console.error(`Set ${missing.join(', ')} before starting the garden server.`)
  process.exit(1)
}

const env: ServerEnv = {
  GARDEN_API_URL: process.env.GARDEN_API_URL || 'https://api.elchert.net',
  GARDEN_API_TOKEN: process.env.GARDEN_API_TOKEN!,
  GARDEN_WEB_PASSWORD: process.env.GARDEN_WEB_PASSWORD!,
  GARDEN_SESSION_SECRET: process.env.GARDEN_SESSION_SECRET!,
  GARDEN_DATA_DIR: path.resolve(process.env.GARDEN_DATA_DIR || '../data'),
  GARDEN_SCENE_PATH: path.resolve(process.env.GARDEN_SCENE_PATH || '../scan/scene.json'),
  GARDEN_PHOTOS_DIR: path.resolve(process.env.GARDEN_PHOTOS_DIR || '../media/photos'),
  distDir: path.resolve(here, '../dist'),
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || undefined,
}
const port = Number(process.env.PORT || 8787)

serve({ fetch: createApp(env).fetch, port }, info => {
  console.log(`Garden web server listening on http://localhost:${info.port}`)
})
