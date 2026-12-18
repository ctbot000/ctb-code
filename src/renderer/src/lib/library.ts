import { parseContents, type BookContents } from '@shared/book'

// What the app has to read: the guide's chapters (docs/) and the book, CTB
// Code Internal (book/). Both are bundled at build time (Vite's
// import.meta.glob), so what you read is what this build was made from.

export type Shelf = 'guide' | 'book'

export interface Page {
  slug: string
  title: string
  markdown: string
}

const GUIDE = import.meta.glob('../../../../docs/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const BOOK = import.meta.glob('../../../../book/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

function pages(files: Record<string, string>): Page[] {
  return Object.entries(files)
    .map(([path, markdown]) => ({
      slug: path.split('/').pop()!.replace(/\.md$/, ''),
      title: /^#\s+(.+)$/m.exec(markdown)?.[1] ?? path,
      markdown
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug))
}

/** The guide's chapters, in the order of their numbered file names. */
export const guide: Page[] = pages(GUIDE)

const bookPages = pages(BOOK)

/** The book's contents page (book/index.md). */
export const bookIndex: Page | undefined = bookPages.find((p) => p.slug === 'index')

/** Its parts and chapters, in reading order, as index.md lists them. */
export const bookContents: BookContents = parseContents(bookIndex?.markdown ?? '')

/** A page of the book by its slug ('index' for the contents). */
export function bookPage(slug: string): Page | undefined {
  return bookPages.find((p) => p.slug === slug)
}

/**
 * Where a link in a page goes when it names another page: a chapter of the
 * guide or of the book. A link without a folder stays on the shelf it is
 * on; ../docs/ and ../book/ cross to the other one.
 */
export function pageLink(href: string, from: Shelf): { shelf: Shelf; slug: string } | null {
  const path = href.split('#')[0] ?? ''
  const match = /^(?:\.\.\/)?(?:(docs|book)\/)?([\w-]+)\.md$/.exec(path)
  if (!match) return null
  const shelf: Shelf = match[1] === 'docs' ? 'guide' : match[1] === 'book' ? 'book' : from
  const slug = match[2]!
  const found = shelf === 'guide' ? guide.some((p) => p.slug === slug) : Boolean(bookPage(slug))
  return found ? { shelf, slug } : null
}
