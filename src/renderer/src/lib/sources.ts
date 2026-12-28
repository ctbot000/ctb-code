// The source that the book's chapters link into, bundled at build time as
// text, so what you read is exactly the code that is running. In a file of
// its own, since a glob leaves out the file it is in.

const SOURCES = import.meta.glob(
  [
    '../../../main/**/*.{ts,js}',
    '../../../shared/*.ts',
    '../../../preload/*.ts',
    '../*.tsx',
    '../state/*.ts',
    './*.ts',
    '../components/*.tsx',
    '../book/**/*.{ts,tsx}',
    '../../../../test/*.ts',
    '../../../../scripts/*.mjs'
  ],
  { query: '?raw', import: 'default' }
) as Record<string, () => Promise<string>>

/** The same files by their path in the repository: src/main/agent/loop.ts. */
const sources = new Map(Object.entries(SOURCES).map(([key, load]) => [new URL(key, 'file:///src/renderer/src/lib/').pathname.slice(1), load]))

/** Where a link goes when it names a source file the app has (../src/main/agent/loop.ts#runTurn): its path in the repository, and the text or line (#L42) to show in it. */
export function sourceLink(href: string): { path: string; anchor?: string } | null {
  const [link, anchor] = href.split('#')
  const path = (link ?? '').replace(/^(\.\.\/)+/, '')
  return sources.has(path) ? { path, anchor: anchor ? decodeURIComponent(anchor) : undefined } : null
}

/** The text of a file that sourceLink() found. */
export async function loadSource(path: string): Promise<string> {
  const load = sources.get(path)
  if (!load) throw new Error(`${path} is not among the sources in this build`)
  return load()
}
