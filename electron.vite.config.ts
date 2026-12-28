import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { pageScript } from './vite.page-script.ts'

/** The commit this build is made from, for the app to say which code it runs (src/main/build.ts). Null outside git. */
function buildInfo() {
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try {
    const [commit, date] = git('log', '-1', '--abbrev=7', '--format=%h %cI').split(' ')
    const changed = git('status', '--porcelain', '--', 'src', 'package.json', 'electron.vite.config.ts', 'vite.page-script.ts') !== ''
    return { commit, date, ...(changed ? { changed } : {}) }
  } catch {
    return null
  }
}

// electron-vite builds three bundles, one per Electron process:
//   main     – Node.js: windows, IPC, the agent loops, tools, providers
//   preload  – the tiny bridge that exposes a safe API to the page
//   renderer – the React UI, a normal web page with no Node access
export default defineConfig({
  main: {
    resolve: { alias: { '@shared': resolve('src/shared') } },
    define: { __CTB_BUILD__: JSON.stringify(buildInfo()) },
    plugins: [pageScript()]
  },
  preload: {
    // Sandboxed preload scripts must be CommonJS, even in an ESM project.
    build: { rolldownOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  },
  renderer: {
    resolve: {
      alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer/src'), '@book': resolve('book') }
    },
    // The book's reader shows book/ and real source files (?raw), which are outside the renderer's folder.
    server: { fs: { allow: [resolve('.')] } },
    plugins: [react(), tailwindcss()]
  }
})
