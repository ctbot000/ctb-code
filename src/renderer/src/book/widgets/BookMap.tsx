import clsx from 'clsx'
import { bookContents, bookPage } from '../../lib/library'
import { useStore } from '../../state/store'

// The book at a glance: its parts, the chapters written so far (open one by
// clicking it), the ones still to come, and how many figures each has.

const FIGURE = /^```widget\s/gm

export default function BookMap() {
  const openBook = useStore((s) => s.openBook)
  const written = bookContents.chapters.length
  const planned = bookContents.parts.reduce((n, part) => n + part.items.filter((item) => item.kind === 'planned').length, 0)
  return (
    <div>
      <div className="mb-3 text-[12px] text-muted">
        {written} chapters written, {planned} to come. A chapter is written once a run gives it something real to show.
      </div>
      <div className="gap-3 sm:columns-3">
        {bookContents.parts.map((part) => (
          <div key={part.title} className="mb-4 flex break-inside-avoid flex-col gap-1.5">
            <div className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">{part.title}</div>
            {part.items.map((item) => {
              if (item.kind === 'planned') {
                return (
                  <div key={item.title} className="rounded-lg border border-dashed border-line px-2.5 py-1.5 text-faint" title={item.summary}>
                    <div className="text-[12.5px]">{item.title}</div>
                    <div className="text-[11px]">to come</div>
                  </div>
                )
              }
              const figures = (bookPage(item.slug)?.markdown.match(FIGURE) ?? []).length
              return (
                <button
                  key={item.slug}
                  type="button"
                  onClick={() => openBook(item.slug)}
                  title={item.summary}
                  className={clsx('rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-left hover:border-[var(--c-accent)] hover:bg-hover')}
                >
                  <div className="text-[12.5px] font-medium text-ink">
                    <span className="mr-1.5 text-faint tabular-nums">{item.number}</span>
                    {item.title}
                  </div>
                  <div className="text-[11px] text-muted">{figures === 0 ? 'no figures yet' : figures === 1 ? '1 figure' : `${figures} figures`}</div>
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
