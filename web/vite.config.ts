import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// GARDEN_API_ORIGIN points a second dev Vite at a second API server, beside the pm2 pair.
const server = process.env.GARDEN_API_ORIGIN || 'http://localhost:8787'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    proxy: {
      '/api': server,
      '/auth': server,
      '/data': server,
      '/media': server,
    },
  },
})
