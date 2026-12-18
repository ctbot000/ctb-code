// The book's contents: book/index.md, read for its parts and their chapters
// in reading order. index.md is written for readers, on GitHub, the
// tutorials site and in the app alike; this reads the same page for the
// app's list of chapters and for the site's previous and next links, so
// the order is written down once.
//
// Under "## Contents", each "### " heading is a part. In a part, a list item
// that links to a page of the book ([Title](slug.md)) is a chapter, and the
// rest of its line says what the chapter is about; an item with no such link
// is a chapter still to come. Numbered items are numbered in reading order.
//
// It imports nothing, so scripts/build-pages.mjs can import it as it is.

export interface BookChapter {
  /** The page's file name in book/, without .md. */
  slug: string
  title: string
  /** What follows the link on its line. */
  summary: string
  /** Its place in reading order, from 1. */
  number: number
}

/** A chapter in the contents that is not written yet. */
export interface PlannedChapter {
  title: string
  summary: string
}

export type ContentsItem = ({ kind: 'chapter' } & BookChapter) | ({ kind: 'planned' } & PlannedChapter)

export interface BookPart {
  title: string
  items: ContentsItem[]
}

export interface BookContents {
  title: string
  parts: BookPart[]
  /** Every chapter written so far, in reading order. */
  chapters: BookChapter[]
  /** Numbered items whose number is not their place in reading order. */
  misnumbered: string[]
}

const LINK = /\[([^\]]+)\]\(([\w-]+)\.md\)/

export function parseContents(markdown: string): BookContents {
  const title = /^#\s+(.+)$/m.exec(markdown)?.[1]?.trim() ?? 'Book'
  const parts: BookPart[] = []
  const chapters: BookChapter[] = []
  const misnumbered: string[] = []
  let inContents = false
  let part: BookPart | null = null
  let item: { text: string; number: number | null } | null = null

  const flush = (): void => {
    if (!item || !part) {
      item = null
      return
    }
    const text = item.text.replace(/\s+/g, ' ').trim()
    const link = LINK.exec(text)
    if (link) {
      const chapter: BookChapter = {
        slug: link[2]!,
        title: link[1]!,
        summary: tidy(text.slice(link.index + link[0].length)),
        number: chapters.length + 1
      }
      if (item.number !== null && item.number !== chapter.number) misnumbered.push(`${item.number}. ${chapter.title} is chapter ${chapter.number}`)
      chapters.push(chapter)
      part.items.push({ kind: 'chapter', ...chapter })
    } else {
      const named = /^\*\*(.+?)\*\*(.*)$/.exec(text) ?? /^([^:]+)(:.*)?$/.exec(text)
      part.items.push({ kind: 'planned', title: named?.[1]?.trim() ?? text, summary: tidy(named?.[2] ?? '') })
    }
    item = null
  }

  for (const line of markdown.split('\n')) {
    if (/^##\s/.test(line)) {
      flush()
      inContents = /^##\s+Contents\s*$/.test(line)
      part = null
      continue
    }
    if (!inContents) continue
    const heading = /^###\s+(.+)$/.exec(line)
    if (heading) {
      flush()
      part = { title: heading[1]!.trim(), items: [] }
      parts.push(part)
      continue
    }
    const listItem = /^(?:(\d+)\.|[-*])\s+(.*)$/.exec(line)
    if (listItem) {
      flush()
      item = { text: listItem[2]!, number: listItem[1] ? Number(listItem[1]) : null }
      continue
    }
    if (item && /^\s+\S/.test(line)) {
      item.text += ' ' + line.trim()
      continue
    }
    flush()
  }
  flush()
  return { title, parts, chapters, misnumbered }
}

/** ": what it is *about*" → "What it is about": plain text, for a tooltip. */
function tidy(text: string): string {
  const plain = text
    .replace(/^\s*[:—–-]\s*/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
  return plain ? plain[0]!.toUpperCase() + plain.slice(1) : ''
}
