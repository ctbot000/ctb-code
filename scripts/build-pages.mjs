// Stages docs/ as a Jekyll site for GitHub Pages, leaving docs/ untouched
// (the app's Learn view reads every docs/*.md as a chapter).
//   - links into the source (../src/…, ../test/…) point at GitHub instead,
//     since the site serves only the chapters;
//   - each chapter gets previous / contents / next links;
//   - an index page lists the chapters by their first heading;
//   - each recorded session in docs/sessions/ (scripts/export-session.mjs
//     writes them) becomes a page at sessions/<name>/, shown read-only by
//     the session viewer: the app's own components, built with Vite.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const out = process.argv[2] ?? '_pages'
const repo = process.env.GITHUB_REPOSITORY ?? 'ctbot000/ctb-code'
const ref = process.env.GITHUB_SHA ?? 'main'
const blob = `https://github.com/${repo}/blob/${ref}/`

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const files = readdirSync('docs').filter((f) => /^\d+-.*\.md$/.test(f)).sort()
const titles = files.map((f) => readFileSync(join('docs', f), 'utf8').match(/^# (.+)$/m)?.[1] ?? f)

files.forEach((f, i) => {
  let md = readFileSync(join('docs', f), 'utf8')
  // The app's own "#search text" anchors mean nothing on GitHub: drop them.
  md = md.replace(/\]\(\.\.\/([^)#\s]+)(#[^)\s]*)?\)/g, (_, path) => `](${blob}${path})`)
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

console.log(`Staged ${files.length} chapters and ${sessions.length} recorded session(s) in ${out}/`)

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}
