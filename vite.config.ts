import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Relative asset paths so the built site works both in local dev and when
  // served from a GitHub Pages project subpath (/<repo>/).
  base: './',
})
