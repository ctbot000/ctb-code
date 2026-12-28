// Stages the site for GitHub Pages:
//   - the book, CTB Code Internal (book/), goes to book/ as the app's own
//     reader, built with Vite, so its figures and tools work on the web:
//     one page per chapter (book/<slug>.html), in the order its contents
//     page lists them (src/shared/book.ts);
//   - each recorded session in docs/sessions/ (scripts/export-session.mjs
//     writes them) becomes a page at sessions/<name>/, shown read-only by
//     the session viewer: the app's own components, built with Vite;
//   - the front page lists both. Jekyll draws that one, and copies the rest;
//   - the addresses that chapters had before they moved into the book
//     (MOVED) lead to where they are now.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseContents } from '../src/shared/book.ts'

// Ten chapters were a guide of their own, at the top of the site, until they
// became part of the book. Links to them are out in the world.
const MOVED = {
  '01-what-is-a-coding-agent': 'what-is-a-coding-agent',
  '02-the-agent-loop': 'the-agent-loop',
  '03-tools': 'tools',
  '04-permissions': 'permissions',
  '05-context-window': 'what-fills-the-window',
  '06-wire-formats': 'wire-formats',
  '07-claude-code-inside': 'inside-claude-code',
  '08-comparing-models': 'comparing-models',
  '09-how-ctb-code-is-built': 'how-ctb-code-is-built',
  '10-scorecard': 'scorecard'
}

const out = process.argv[2] ?? '_pages'
const repo = process.env.GITHUB_REPOSITORY ?? 'ctbot000/ctb-code'
const ref = process.env.GITHUB_SHA ?? 'main'

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const recordings = existsSync('docs/sessions') ? readdirSync('docs/sessions').filter((f) => f.endsWith('.json')).sort().reverse() : []
const sessions = []
if (recordings.length) {
  // One build of the viewer serves every recording: sessions/assets/ holds
  // the code, and each sessions/<name>/ its page and its session.json.
  const { build } = await import('vite')
  await build({ configFile: 'vite.viewer.config.ts', logLevel: 'warn' })
  cpSync('out/viewer/assets', join(out, 'sessions', 'assets'), { recursive: true })
  const page = readFileSync('out/viewer/viewer.html', 'utf8').replaceAll('"./assets/', '"../assets/')
  for (const file of recordings) {
    const name = file.replace(/\.json$/, '')
    const { session } = JSON.parse(readFileSync(join('docs/sessions', file), 'utf8'))
    const dir = join(out, 'sessions', name)
    mkdirSync(dir, { recursive: true })
    cpSync(join('docs/sessions', file), join(dir, 'session.json'))
    writeFileSync(join(dir, 'index.html'), page.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(session.title)} · a CTB Code session</title>`))
    const day = new Date(session.createdAt + 9 * 3600_000).toISOString().slice(0, 10) // the date in KST
    sessions.push(`- [${day} · ${session.title.replace(/([\[\]])/g, '\\$1')}](sessions/${name}/): ${session.lanes.map((lane) => lane.profile.label).join(', ')}`)
  }
}

// The book: one build of its reader, and a page for the contents and for
// each chapter that opens the reader at it. Without JavaScript, a page
// points at the chapter's text on GitHub.
const contents = parseContents(readFileSync('book/index.md', 'utf8'))
{
  const { build } = await import('vite')
  await build({ configFile: 'vite.book.config.ts', logLevel: 'warn' })
  mkdirSync(join(out, 'book'), { recursive: true })
  cpSync('out/book/assets', join(out, 'book', 'assets'), { recursive: true })
  const shell = readFileSync('out/book/book.html', 'utf8')
  const pages = [{ file: 'index.html', slug: 'index', title: contents.title }].concat(
    contents.chapters.map((c) => ({ file: `${c.slug}.html`, slug: c.slug, title: `${c.title} · ${contents.title}` }))
  )
  for (const page of pages) {
    const source = `https://github.com/${repo}/blob/${ref}/book/${page.slug}.md`
    const html = shell
      .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(page.title)}</title>`)
      .replace('<div id="root"></div>', `<div id="root"><noscript><p>This book draws its figures with JavaScript. <a href="${source}">Read this page on GitHub</a> instead.</p></noscript></div>`)
    writeFileSync(join(out, 'book', page.file), html)
  }
}

for (const [old, slug] of Object.entries(MOVED)) {
  const chapter = contents.chapters.find((c) => c.slug === slug)
  if (!chapter) throw new Error(`${old} moved to book/${slug}.md, which the book's contents do not list`)
  writeFileSync(join(out, `${old}.html`), movedPage(`book/${slug}.html`, chapter.title))
}

// The front page: the chapters by part, numbered through the whole book as
// its contents are, and the sessions.
const parts = contents.parts.map((part) => {
  const chapters = part.items.filter((item) => item.kind === 'chapter')
  return `### ${part.title}\n\n${chapters.map((c) => `${c.number}. [${c.title}](book/${c.slug}.html): ${c.summary}`).join('\n')}`
})
writeFileSync(join(out, 'index.md'), `---
title: CTB Code
---

# CTB Code

An [educational desktop app](https://github.com/${repo}) that runs a local
model, GLM and Claude Code side by side on the same task, and shows what
happens inside each agent.

## The book: ${contents.title}

How large language models and AI coding agents work, from the basics up,
written as CTB Code runs real tasks and learns from them, with figures and
tools to try in the page. Start at [its contents](book/), or at any of its
${contents.chapters.length} chapters:

${parts.join('\n\n')}
${sessions.length ? `
## Recorded sessions

Real runs, shown as CTB Code shows them, read-only: open a lane's inspector
for its trace and changes. The [Scorecard](book/scorecard.html) rates them.

${sessions.join('\n')}
` : ''}`)

writeFileSync(join(out, '_config.yml'), `title: CTB Code
description: How large language models and AI coding agents work, chapter by chapter
theme: jekyll-theme-primer
markdown: CommonMarkGhPages
commonmark:
  options: [SMART, FOOTNOTES, UNSAFE]
  extensions: [strikethrough, autolink, table, tagfilter]
`)

console.log(`Staged the book's ${contents.chapters.length} chapters, ${sessions.length} recorded session(s) and ${Object.keys(MOVED).length} moved addresses in ${out}/`)

/** A page that only leads to another one, keeping the heading that its address named. */
function movedPage(to, title) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(title)}</title>
    <link rel="canonical" href="${to}" />
    <script>location.replace(${JSON.stringify(to)} + location.hash)</script>
    <noscript><meta http-equiv="refresh" content="0; url=${to}" /></noscript>
  </head>
  <body>
    <p>This chapter is now part of the book: <a href="${to}">${escapeHtml(title)}</a>.</p>
  </body>
</html>
`
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}
