import { parseContents, type BookContents } from '@shared/book'

// What the app has to read: the book, CTB Code Internal (book/). It is
// bundled at build time (Vite's import.meta.glob), and so is the source that
// its chapters link into (sources.ts).

export interface Page {
  slug: string
  title: string
  markdown: string
}

const BOOK = import.meta.glob('../../../../book/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

const pages: Page[] = Object.entries(BOOK).map(([path, markdown]) => ({
  slug: path.split('/').pop()!.replace(/\.md$/, ''),
  title: /^#\s+(.+)$/m.exec(markdown)?.[1] ?? path,
  markdown
}))

/** The book's contents page (book/index.md). */
export const bookIndex: Page | undefined = pages.find((p) => p.slug === 'index')

/** Its parts and chapters, in reading order, as index.md lists them. */
export const bookContents: BookContents = parseContents(bookIndex?.markdown ?? '')

/** A page of the book by its slug ('index' for the contents). */
export function bookPage(slug: string): Page | undefined {
  return pages.find((p) => p.slug === slug)
}

/** Where a link in a page goes when it names a page of the book (tools.md, scorecard.md#adding-a-run) or a heading of its own page (#adding-a-run). */
export function pageLink(href: string, from: string): { slug: string; heading: string | null } | null {
  const match = /^(?:([\w-]+)\.md)?(?:#(.+))?$/.exec(href)
  const slug = match?.[1] ?? from
  if (!match || !href || !bookPage(slug)) return null
  return { slug, heading: match[2] ? decodeURIComponent(match[2]) : null }
}
