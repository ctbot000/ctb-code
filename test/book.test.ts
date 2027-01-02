import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import { describe, expect, it } from 'vitest'
import { pageLink } from '../src/renderer/src/lib/library'
import { sourceLink } from '../src/renderer/src/lib/sources'
import { parseContents } from '../src/shared/book'

// The book (book/) is read in the app, on GitHub and on the web, and it
// grows a run at a time. These keep its contents in step with its pages,
// and every link pointing at a page, a heading, a file or a line that is
// still there, and that the reader can open.

const root = join(__dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

describe('parseContents', () => {
  const contents = parseContents(`# A Book

Some words, and a [link](elsewhere.md) outside the contents.

## Contents

### Part I · Basics

1. [Tokens](tokens.md): what a model reads, and
   *why* it is counted
2. [The next token](the-next-token.md)

- **Attention**: still to come
- Training

### Part II · Agents

3. [Tools](tools.md): the [loop](the-agent-loop.md) and \`Read\`

## Afterword

- [Not a chapter](afterword.md)
`)

  it('reads the parts, the chapters in order, and the chapters still to come', () => {
    expect(contents.title).toBe('A Book')
    expect(contents.parts.map((p) => p.title)).toEqual(['Part I · Basics', 'Part II · Agents'])
    expect(contents.chapters.map((c) => [c.number, c.slug, c.title])).toEqual([
      [1, 'tokens', 'Tokens'],
      [2, 'the-next-token', 'The next token'],
      [3, 'tools', 'Tools']
    ])
    expect(contents.parts[0]!.items.filter((i) => i.kind === 'planned').map((i) => i.title)).toEqual(['Attention', 'Training'])
    expect(contents.misnumbered).toEqual([])
  })

  it('keeps a summary as plain text, over wrapped lines', () => {
    expect(contents.chapters[0]!.summary).toBe('What a model reads, and why it is counted')
    expect(contents.chapters[1]!.summary).toBe('')
    expect(contents.chapters[2]!.summary).toBe('The loop and Read')
  })

  it('says when a written number is not the place in reading order', () => {
    expect(parseContents('## Contents\n\n### P\n\n1. [A](a.md)\n3. [B](b.md)\n').misnumbered).toEqual(['3. B is chapter 2'])
  })
})

describe('the book', () => {
  const contents = parseContents(read('book/index.md'))
  const pages = readdirSync(join(root, 'book')).filter((f) => f.endsWith('.md'))

  it('has a page for every chapter in its contents, and no page left out of them', () => {
    expect(contents.title).toBe('CTB Code Internal')
    expect(contents.chapters.length).toBeGreaterThan(0)
    const listed = contents.chapters.map((c) => `${c.slug}.md`)
    for (const file of listed) expect(pages, file).toContain(file)
    expect(pages.filter((f) => f !== 'index.md').sort()).toEqual([...listed].sort())
    expect(new Set(listed).size).toBe(listed.length)
  })

  it('numbers its chapters in reading order, each titled as its page is', () => {
    expect(contents.misnumbered).toEqual([])
    for (const chapter of contents.chapters) {
      expect(/^#\s+(.+)$/m.exec(read(`book/${chapter.slug}.md`))?.[1], chapter.slug).toBe(chapter.title)
      expect(chapter.summary, chapter.slug).not.toBe('')
    }
  })
})

describe('the tables in the book', () => {
  it('have as many cells in every row as in their head', () => {
    for (const file of readdirSync(join(root, 'book')).filter((f) => f.endsWith('.md'))) {
      let head = 0
      for (const [i, line] of read(`book/${file}`).replace(/^```[\s\S]*?^```/gm, (block) => block.replace(/[^\n]/g, '')).split('\n').entries()) {
        // A bar in code, or after a backslash, ends no cell.
        const cells = line.startsWith('|') ? line.replace(/`[^`]*`|\\\|/g, '').split('|').length - 2 : 0
        if (head && cells) expect(cells, `${file}:${i + 1}`).toBe(head)
        head = cells && (head || cells)
      }
    }
  })
})

describe('links in the book', () => {
  const files = readdirSync(join(root, 'book')).filter((f) => f.endsWith('.md')).map((f) => `book/${f}`)

  // [text](target): every link that stays in the repository.
  const links = files.flatMap((file) =>
    [...read(file).matchAll(/\]\(([^)\s]+)\)/g)]
      .map((m) => m[1]!)
      .filter((target) => !/^(https?:|mailto:)/.test(target))
      .map((target) => ({ file, slug: file.slice('book/'.length, -'.md'.length), target }))
  )

  /** The ids of a page's headings, as the reader gives them. */
  const headings = new Map(
    files.map((file) => {
      const html = renderToStaticMarkup(createElement(ReactMarkdown, { rehypePlugins: [rehypeSlug] }, read(file)))
      return [file.slice('book/'.length, -'.md'.length), [...html.matchAll(/<h[1-6] id="([^"]+)"/g)].map((m) => m[1]!)]
    })
  )

  it('point at pages and files that exist', () => {
    expect(links.length).toBeGreaterThan(50)
    for (const { file, target } of links) {
      if (target.startsWith('#')) continue
      const path = normalize(join(dirname(file), decodeURIComponent(target.split('#')[0]!)))
      expect(existsSync(join(root, path)), `${file} → ${target}`).toBe(true)
    }
  })

  it('all open in the reader: a page of the book, at a heading it has, or a source file', () => {
    for (const { file, slug, target } of links) {
      const page = pageLink(target, slug)
      expect(page ?? sourceLink(target), `${file} → ${target}`).not.toBeNull()
      if (page?.heading) expect(headings.get(page.slug), `${file} → ${target}`).toContain(page.heading)
    }
  })

  it('into the source, name a line that is still there', () => {
    for (const { file, target } of links) {
      const [path, anchor] = target.split('#')
      if (!anchor || !/\.(ts|tsx|js|mjs)$/.test(path!)) continue
      const text = decodeURIComponent(anchor)
      const source = read(normalize(join(dirname(file), path!)))
      const line = /^L(\d+)$/.exec(text)
      if (line) expect(Number(line[1]), `${file} → ${target}`).toBeLessThanOrEqual(source.split('\n').length)
      else expect(source.includes(text), `${file} → ${target}`).toBe(true)
    }
  })
})

describe('the book’s figures', () => {
  const pages = readdirSync(join(root, 'book')).filter((f) => f.endsWith('.md'))
  const used = pages.flatMap((page) => [...read(`book/${page}`).matchAll(/^```widget[ \t]+(\S+)/gm)].map((m) => ({ page, name: m[1]! })))

  it('names only figures that exist, and uses every one', async () => {
    const { WIDGET_NAMES, isWidgetName } = await import('../src/renderer/src/book/names')
    expect(used.filter((u) => !isWidgetName(u.name))).toEqual([])
    expect(WIDGET_NAMES.filter((name) => !used.some((u) => u.name === name))).toEqual([])
    for (const name of WIDGET_NAMES) expect(existsSync(join(root, 'src/renderer/src/book/widgets', `${widgetFile(name)}.tsx`)), name).toBe(true)
  })

  it('gives every figure a caption', () => {
    for (const page of pages) {
      for (const m of read(`book/${page}`).matchAll(/^```widget[ \t]+(\S+)\n([\s\S]*?)^```/gm)) expect(m[2]!.trim(), `${page}: ${m[1]}`).not.toBe('')
    }
  })

  it('publishes no path from the computer it was recorded on', () => {
    for (const file of readdirSync(join(root, 'book/data'))) expect(read(`book/data/${file}`), file).not.toMatch(/\/(Users|home|private\/var)\//)
  })

  it('draws from data that still matches the recorded sessions', async () => {
    // @ts-expect-error: a plain script, with no types of its own
    const { extractRun } = await import('../scripts/book-data.mjs')
    const runs = readdirSync(join(root, 'book/data')).filter((f) => existsSync(join(root, 'docs/sessions', f)))
    expect(runs).toEqual([
      '2026-12-16-daily-reward.json',
      '2026-12-22-streak-stickers.json',
      '2026-12-24-spelling-words.json',
      '2026-12-25-addition-speed-game.json',
      '2026-12-27-addition-speed-game.json',
      '2026-12-28-addition-speed-game.json',
      '2026-12-29-addition-speed-game.json',
      '2026-12-30-addition-speed-game-2.json',
      '2027-01-02-addition-speed-game.json'
    ])
    for (const run of runs) {
      const recording = JSON.parse(read(`docs/sessions/${run}`))
      expect(JSON.parse(read(`book/data/${run}`)), run).toEqual(JSON.parse(JSON.stringify(extractRun(recording))))
    }
  })

  it('has the messages of Claude Code as the recorded session has them', async () => {
    // @ts-expect-error: a plain script, with no types of its own
    const { extractProtocol } = await import('../scripts/book-protocol.mjs')
    const protocol = JSON.parse(read('book/data/protocol.json'))
    expect(protocol).toEqual(JSON.parse(JSON.stringify(extractProtocol(JSON.parse(read(`docs/sessions/${protocol.session}.json`))))))
  })
})

/** token-stream → TokenStream */
function widgetFile(name: string): string {
  return name.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase())
}
