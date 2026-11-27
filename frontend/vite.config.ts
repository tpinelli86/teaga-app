import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      // A raiz leva ao portfólio por enquanto; a área com login (entregas 2 a 4) entra depois na raiz.
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        portfolio: fileURLToPath(new URL('./portfolio/index.html', import.meta.url)),
      },
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/api': `http://127.0.0.1:${process.env.API_PORT ?? '8010'}`,
    },
  },
})
