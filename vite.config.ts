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
    // Keep private backups, local tooling and separate projects out of the dev server.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.garden-private/**', '**/.claude/**', '**/.codex/**', '**/.playwright-mcp/**', '**/.impeccable/**', '**/projects/**', '**/scan/**', '**/db/**'] },
    watch: { ignored: ['**/.garden-private/**', '**/.claude/**', '**/projects/**', '**/scan/**'] },
    proxy: {
      '/api': server,
      '/auth': server,
      '/data': server,
      '/media': server,
    },
  },
})
