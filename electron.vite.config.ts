import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// electron-vite builds three bundles, one per Electron process:
//   main     – Node.js: windows, IPC, the agent loops, tools, providers
//   preload  – the tiny bridge that exposes a safe API to the page
//   renderer – the React UI, a normal web page with no Node access
export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  preload: {
    // Sandboxed preload scripts must be CommonJS, even in an ESM project.
    build: { rolldownOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    resolve: {
      alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer/src'), '@book': resolve('book') }
    },
    // The Learn view renders the docs/ folder and real source files (?raw).
    server: { fs: { allow: [resolve('.')] } },
    plugins: [react(), tailwindcss()]
  }
})
