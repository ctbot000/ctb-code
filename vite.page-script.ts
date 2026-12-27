import { build, type Plugin, type Rolldown } from 'vite'

/**
 * `import code from './page-user.js?page'` gives a script for a page that CTB
 * Code opens (src/main/open-page.ts) as text, with all that it imports.
 */
export function pageScript(): Plugin {
  return {
    name: 'page-script',
    async load(id) {
      const entry = /^(.+)\?page$/.exec(id)?.[1]
      if (!entry) return null
      this.addWatchFile(entry)
      const [bundle] = (await build({
        configFile: false,
        logLevel: 'warn',
        define: { 'process.env.NODE_ENV': '"production"' },
        build: { write: false, lib: { entry, formats: ['iife'], name: 'page' } }
      })) as Rolldown.RolldownOutput[]
      return `export default ${JSON.stringify(bundle!.output[0].code)}`
    }
  }
}
