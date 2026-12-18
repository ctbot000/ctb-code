// Stages docs/ as a Jekyll site for GitHub Pages, leaving docs/ untouched
// (the app's Learn view reads every docs/*.md as a chapter).
//   - links into the source (../src/…, ../test/…) point at GitHub instead,
//     since the site serves only the chapters;
//   - each chapter gets previous / contents / next links;
//   - an index page lists the chapters by their first heading;
//   - each recorded session in docs/sessions/ (scripts/export-session.mjs
//     writes them) becomes a page at sessions/<name>/, shown read-only by
//     the session viewer: the app's own components, built with Vite;
//   - the book, CTB Code Internal (book/), goes to book/, its chapters in
//     the order its contents page lists them (src/shared/book.ts), each with
//     previous / contents / next links.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseContents } from '../src/shared/book.ts'

const out = process.argv[2] ?? '_pages'
const repo = process.env.GITHUB_REPOSITORY ?? 'ctbot000/ctb-code'
const ref = process.env.GITHUB_SHA ?? 'main'
const blob = `https://github.com/${repo}/blob/${ref}/`

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const files = readdirSync('docs').filter((f) => /^\d+-.*\.md$/.test(f)).sort()
const titles = files.map((f) => readFileSync(join('docs', f), 'utf8').match(/^# (.+)$/m)?.[1] ?? f)

// Links into the source (../src/…, ../test/…) go to GitHub; links between
// the guide (docs/) and the book (book/) stay on the site. The app's own
// "#search text" anchors mean nothing on GitHub: drop them.
const toSource = (md) => md.replace(/\]\(\.\.\/(?!docs\/|book\/)([^)#\s]+)(#[^)\s]*)?\)/g, (_, path) => `](${blob}${path})`)

files.forEach((f, i) => {
  let md = readFileSync(join('docs', f), 'utf8')
  // A link into the book: the book is at book/ on the site.
  md = toSource(md).replace(/\]\(\.\.\/book\//g, '](book/')
  const nav = [
    i > 0 ? `[← ${titles[i - 1]}](${files[i - 1]})` : null,
    '[Contents](./)',
    i < files.length - 1 ? `[${titles[i + 1]} →](${files[i + 1]})` : null,
  ].filter(Boolean).join(' · ')
  writeFileSync(join(out, f), `${md.trimEnd()}\n\n---\n\n${nav}\n`)
})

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

// The book: its pages at book/, a link to the guide one folder up (the
// guide's chapters are at the site's root), and the chapters in the order
// its contents page lists them.
const contents = parseContents(readFileSync('book/index.md', 'utf8'))
const fromBook = (md) => toSource(md).replace(/\]\(\.\.\/docs\//g, '](../')
mkdirSync(join(out, 'book'), { recursive: true })
writeFileSync(join(out, 'book', 'index.md'), `---\ntitle: ${contents.title}\n---\n\n${fromBook(readFileSync('book/index.md', 'utf8')).trimEnd()}\n`)
contents.chapters.forEach((chapter, i) => {
  const before = contents.chapters[i - 1]
  const after = contents.chapters[i + 1]
  const nav = [
    before ? `[← ${before.title}](${before.slug}.md)` : null,
    '[Contents](./)',
    after ? `[${after.title} →](${after.slug}.md)` : null,
  ].filter(Boolean).join(' · ')
  const md = fromBook(readFileSync(join('book', `${chapter.slug}.md`), 'utf8'))
  writeFileSync(join(out, 'book', `${chapter.slug}.md`), `${md.trimEnd()}\n\n---\n\n${nav}\n`)
})

const list = files.map((f, i) => `${i + 1}. [${titles[i]}](${f})`).join('\n')
writeFileSync(join(out, 'index.md'), `---
title: CTB Code tutorials
---

# How coding agents work

${files.length} chapters from [CTB Code](https://github.com/${repo}), an
educational desktop app that runs a local model, GLM and Claude Code side by
side and shows what happens inside each agent. Inside the app, the same
chapters link straight into the source it runs.

${list}

## The book: ${contents.title}

How large language models and AI coding agents work, from the basics up,
written as CTB Code runs real tasks and learns from them:
[${contents.chapters.length} chapters so far](book/), from
[${contents.chapters[0]?.title ?? 'the start'}](book/${contents.chapters[0]?.slug ?? ''}.md) on.
${sessions.length ? `
## Recorded sessions

Real runs, shown as CTB Code shows them, read-only: open a lane's inspector
for its trace and changes. The [Scorecard](10-scorecard.md) rates them.

${sessions.join('\n')}
` : ''}`)

writeFileSync(join(out, '_config.yml'), `title: CTB Code tutorials
description: How coding agents work, chapter by chapter
theme: jekyll-theme-primer
markdown: CommonMarkGhPages
commonmark:
  options: [SMART, FOOTNOTES, UNSAFE]
  extensions: [strikethrough, autolink, table, tagfilter]
`)

console.log(`Staged ${files.length} chapters, ${contents.chapters.length} chapters of the book and ${sessions.length} recorded session(s) in ${out}/`)

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}
