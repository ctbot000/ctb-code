import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The book on the web (src/renderer/book.html): the app's reader and the
// book's figures as a static page. The tutorials site publishes it at
// book/ (scripts/build-pages.mjs); the app never loads it.
export default defineConfig({
  root: resolve('src/renderer'),
  base: './',
  resolve: {
    alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer/src'), '@book': resolve('book') }
  },
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve('out/book'),
    emptyOutDir: true,
    rolldownOptions: {
      input: resolve('src/renderer/book.html'),
      // GitHub Pages runs Jekyll, which leaves out files whose names start
      // with an underscore: name the chunks by their hash alone.
      output: { chunkFileNames: 'assets/c-[hash].js' }
    },
    chunkSizeWarningLimit: 1000
  }
})
