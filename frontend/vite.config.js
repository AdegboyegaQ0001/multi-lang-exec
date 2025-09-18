// frontend/vite.config.js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      // browser -> (vite dev server in frontend container) -> http://api:3001
      '/api': {
        target: 'http://api:3001',
        changeOrigin: true,
        secure: false,
        ws: false,
      },
    },
  },
})
