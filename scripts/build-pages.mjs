// Stages docs/ as a Jekyll site for GitHub Pages, leaving docs/ untouched
// (the app's Learn view reads every docs/*.md as a chapter).
//   - links into the source (../src/…, ../test/…) point at GitHub instead,
//     since the site serves only the chapters;
//   - each chapter gets previous / contents / next links;
//   - an index page lists the chapters by their first heading.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
`)

writeFileSync(join(out, '_config.yml'), `title: CTB Code tutorials
description: How coding agents work, chapter by chapter
theme: jekyll-theme-primer
markdown: CommonMarkGhPages
commonmark:
  options: [SMART, FOOTNOTES, UNSAFE]
  extensions: [strikethrough, autolink, table, tagfilter]
`)

console.log(`Staged ${files.length} chapters in ${out}/`)
