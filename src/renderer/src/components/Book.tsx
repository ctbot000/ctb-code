import { Library } from 'lucide-react'
import type { ReactNode } from 'react'
import { bookContents, bookIndex, bookPage } from '../lib/library'
import { useStore } from '../state/store'
import { PageButton, Reader } from './Reader'

// The book, CTB Code Internal (book/): its contents page first, then its
// parts and chapters in the order book/index.md lists them, with the
// chapters still to come shown but not yet links.

export function Book({ actions }: { actions?: ReactNode } = {}) {
  const chapterSlug = useStore((s) => s.bookChapter)
  const heading = useStore((s) => s.bookHeading)
  const openBook = useStore((s) => s.openBook)
  const chapters = bookContents.chapters
  const at = chapters.findIndex((c) => c.slug === chapterSlug)
  const page = (at >= 0 && bookPage(chapters[at]!.slug)) || bookIndex
  if (!page) return <div className="p-8 text-muted">No contents found in book/index.md.</div>
  const next = chapters[at + 1]

  return (
    <Reader
      icon={<Library size={16} />}
      title={bookContents.title}
      page={page}
      heading={heading}
      next={next && { title: next.title, open: () => openBook(next.slug) }}
      actions={actions}
      compactNav={
        <select
          aria-label="Chapter"
          value={page === bookIndex ? '' : page.slug}
          onChange={(event) => openBook(event.target.value || null)}
          className="w-full rounded-md border border-line bg-panel px-2 py-1 text-[13px] text-ink"
        >
          <option value="">Contents</option>
          {chapters.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.number}. {c.title}
            </option>
          ))}
        </select>
      }
      nav={
        <>
          <PageButton title="Contents" active={page === bookIndex} onClick={() => openBook(null)} />
          {bookContents.parts.map((part) => (
            <div key={part.title} className="mt-4">
              <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">{part.title}</div>
              {part.items.map((item) =>
                item.kind === 'chapter' ? (
                  <PageButton
                    key={item.slug}
                    number={item.number}
                    title={item.title}
                    hint={item.summary}
                    active={page.slug === item.slug}
                    onClick={() => openBook(item.slug)}
                  />
                ) : (
                  <div key={item.title} title={item.summary ? `To come: ${item.summary}` : 'To come'} className="mb-0.5 flex gap-2 px-2.5 py-1.5 text-[13px] text-faint">
                    <span className="w-4 shrink-0" />
                    <span className="italic">{item.title}</span>
                  </div>
                )
              )}
            </div>
          ))}
        </>
      }
    />
  )
}
