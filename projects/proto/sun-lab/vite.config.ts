// Standalone dev server for the Sun Lab prototype:
//   npx vite --config projects/proto/sun-lab/vite.config.ts
// Serves the repo's data/ folder as static files, so no API server or sign-in is needed.
import { defineConfig } from 'vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const web = path.resolve(here, '../../..')

export default defineConfig({
  root: here,
  publicDir: path.resolve(web, 'data'),
  // Own dep cache so this server and the app's Vite don't invalidate each other.
  cacheDir: path.resolve(web, 'node_modules/.vite-sun-lab'),
  server: { port: 5174, strictPort: true, fs: { allow: [here, path.join(web, 'src'), path.join(web, 'node_modules'), path.join(web, 'data')] } },
})
