import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The session viewer (src/renderer/viewer.html): the renderer's components as
// a static web page that shows a recorded session read-only. The tutorials
// site publishes it (scripts/build-pages.mjs); the app never loads it.
export default defineConfig({
  root: resolve('src/renderer'),
  base: './',
  resolve: {
    alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer/src'), '@book': resolve('book') }
  },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve('out/viewer'),
    emptyOutDir: true,
    rolldownOptions: { input: resolve('src/renderer/viewer.html') },
    // React, Markdown and highlighting in one chunk, as in the app.
    chunkSizeWarningLimit: 1000
  }
})
