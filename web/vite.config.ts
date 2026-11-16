import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const server = 'http://localhost:8787'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': server,
      '/auth': server,
      '/data': server,
    },
  },
})
