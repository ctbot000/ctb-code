import clsx from 'clsx'
import hljs from 'highlight.js/lib/core'
import typescript from 'highlight.js/lib/languages/typescript'
import { BookOpen, FileCode, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { Markdown } from './Markdown'
import { IconButton, Spinner } from './ui'

// Learn: the chapters in docs/, with links straight into the real source.
// Both are bundled into the app at build time (Vite's import.meta.glob), so
// what you read is exactly the code that is running.

hljs.registerLanguage('typescript', typescript)

const CHAPTERS = import.meta.glob('../../../../docs/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const SOURCES = import.meta.glob(
  ['../../../main/**/*.ts', '../../../shared/*.ts', '../../../preload/*.ts', '../*.tsx', '../state/*.ts', '../lib/*.ts', './*.tsx', '../../../../test/*.ts', '../../../../scripts/*.mjs'],
  {
    query: '?raw',
    import: 'default'
  }
) as Record<string, () => Promise<string>>

interface Chapter {
  slug: string
  title: string
  markdown: string
}

const chapters: Chapter[] = Object.entries(CHAPTERS)
  .map(([path, markdown]) => ({
    slug: path.split('/').pop()!.replace(/\.md$/, ''),
    title: /^#\s+(.+)$/m.exec(markdown)?.[1] ?? path,
    markdown
  }))
  .sort((a, b) => a.slug.localeCompare(b.slug))

/** "src/main/agent/loop.ts" → the glob key that loads it. */
function sourceKey(repoPath: string): string | undefined {
  const clean = repoPath.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '')
  return Object.keys(SOURCES).find((key) => {
    const asRepo = key.startsWith('../../../../')
      ? key.slice('../../../../'.length)
      : key.startsWith('../../../')
        ? 'src/' + key.slice('../../../'.length)
        : key.startsWith('../')
          ? 'src/renderer/src/' + key.slice('../'.length)
          : 'src/renderer/src/components/' + key.slice(2)
    return asRepo === clean
  })
}

export function Learn() {
  const chapterSlug = useStore((s) => s.learnChapter)
  const openLearn = useStore((s) => s.openLearn)
  const chapter = chapters.find((c) => c.slug === chapterSlug) ?? chapters[0]
  const [source, setSource] = useState<{ path: string; anchor?: string } | null>(null)
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    content.current?.scrollTo({ top: 0 })
  }, [chapter?.slug])

  const onLink = (href: string): boolean => {
    const [path, anchor] = href.split('#')
    if (!path) return false
    if (path.endsWith('.md')) {
      const slug = path.split('/').pop()!.replace(/\.md$/, '')
      if (chapters.some((c) => c.slug === slug)) {
        openLearn(slug)
        setSource(null)
        return true
      }
    }
    if (/\.(ts|tsx|mjs)$/.test(path) && sourceKey(path)) {
      setSource({ path: path.replace(/^(\.\.\/)+/, ''), anchor: anchor ? decodeURIComponent(anchor) : undefined })
      return true
    }
    return false
  }

  if (!chapter) return <div className="p-8 text-muted">No chapters found in docs/.</div>

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="drag flex h-12 shrink-0 items-center gap-2 border-b border-line px-5">
        <BookOpen size={16} className="text-muted" />
        <span className="text-[14px] font-semibold">Learn how a coding agent works</span>
      </div>
      <div className="flex min-h-0 flex-1">
        <nav className="w-60 shrink-0 overflow-y-auto border-r border-line p-3">
          {chapters.map((c, i) => (
            <button
              key={c.slug}
              onClick={() => {
                openLearn(c.slug)
                setSource(null)
              }}
              className={clsx('mb-0.5 flex w-full gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-hover', c.slug === chapter.slug ? 'bg-hover font-medium' : 'text-muted')}
            >
              <span className="w-4 shrink-0 text-right text-faint">{i + 1}</span>
              <span>{c.title}</span>
            </button>
          ))}
        </nav>
        <div ref={content} className={clsx('min-w-0 overflow-y-auto', source ? 'w-1/2 border-r border-line' : 'flex-1')}>
          <article className="mx-auto max-w-3xl px-8 py-8 text-[14.5px]">
            <Markdown text={chapter.markdown} onLink={onLink} />
            <ChapterNav current={chapter.slug} />
          </article>
        </div>
        {source && <SourceViewer path={source.path} anchor={source.anchor} onClose={() => setSource(null)} />}
      </div>
    </div>
  )
}

function ChapterNav({ current }: { current: string }) {
  const openLearn = useStore((s) => s.openLearn)
  const i = chapters.findIndex((c) => c.slug === current)
  const next = chapters[i + 1]
  if (!next) return null
  return (
    <button onClick={() => openLearn(next.slug)} className="mt-10 w-full rounded-xl border border-line p-4 text-left hover:bg-hover">
      <div className="text-[12px] text-muted">Next</div>
      <div className="text-[15px] font-medium">{next.title} →</div>
    </button>
  )
}

function SourceViewer({ path, anchor, onClose }: { path: string; anchor?: string; onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setCode(null)
    const key = sourceKey(path)
    if (key) void SOURCES[key]!().then(setCode)
  }, [path])

  const html = useMemo(() => (code === null ? [] : splitLines(hljs.highlight(code, { language: 'typescript' }).value)), [code])

  // #L42 jumps to a line; #someName jumps to the first line that mentions it.
  const target = useMemo(() => {
    if (!code || !anchor) return -1
    const line = /^L(\d+)$/.exec(anchor)
    if (line) return Number(line[1]) - 1
    return code.split('\n').findIndex((l) => l.includes(anchor))
  }, [code, anchor])

  useEffect(() => {
    if (target < 0) return
    scroller.current?.querySelector(`[data-line="${target}"]`)?.scrollIntoView({ block: 'center' })
  }, [target, html])

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <FileCode size={14} className="text-muted" />
        <span className="truncate font-mono text-[12px]">{path}</span>
        <IconButton title="Close source" onClick={onClose} className="ml-auto">
          <X size={14} />
        </IconButton>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto bg-code">
        {code === null ? (
          <div className="flex items-center gap-2 p-4 text-muted">
            <Spinner /> Loading…
          </div>
        ) : (
          <pre className="min-w-max py-2 font-mono text-[12px] leading-[1.55]">
            {html.map((line, i) => (
              <div key={i} data-line={i} className={clsx('flex', i === target && 'bg-accent-soft')}>
                <span className="w-12 shrink-0 pr-3 text-right text-faint select-none">{i + 1}</span>
                <span className="pr-4" dangerouslySetInnerHTML={{ __html: line || ' ' }} />
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  )
}

/**
 * Split highlighted HTML into lines. A comment or string can span lines, so
 * the spans still open at a line break are closed there and reopened on the
 * next line.
 */
function splitLines(html: string): string[] {
  const lines: string[] = []
  const open: string[] = []
  let current = ''
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+|<)/g
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[1]) {
      open.push(m[1])
      current += m[1]
    } else if (m[2]) {
      open.pop()
      current += m[2]
    } else if (m[3]) {
      lines.push(current + '</span>'.repeat(open.length))
      current = open.join('')
    } else current += m[4]
  }
  lines.push(current + '</span>'.repeat(open.length))
  return lines
}
