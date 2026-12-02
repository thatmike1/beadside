import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const here = fileURLToPath(new URL('.', import.meta.url))

// root is ui/, /api and /img go to the prototype server on 4441
export default defineConfig({
  root: here,
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
    proxy: { '/api': { target: 'http://127.0.0.1:4441', changeOrigin: false }, '/img': { target: 'http://127.0.0.1:4441', changeOrigin: false } },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
