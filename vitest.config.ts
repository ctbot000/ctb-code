import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import { pageScript } from './vite.page-script.ts'

export default defineConfig({
  plugins: [pageScript()],
  resolve: { alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer/src'), '@book': resolve('book') } },
  test: { include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 20000 }
})
