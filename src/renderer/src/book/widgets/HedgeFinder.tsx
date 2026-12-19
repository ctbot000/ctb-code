import { Fragment, useMemo, useState } from 'react'
import { GLM, ORNITH } from '../data'
import { findHedges, type Span } from '../logic/hedges'
import { Note, Segmented, Stat, Stats } from '../kit'

// The words in an agent's reasoning that mark where it chose not to check:
// every one in a lane's reasoning over the run, or in text of your own.

const LANES = { glm: { name: 'GLM-5.4', lane: GLM }, ornith: { name: 'ornith-1.5:9b', lane: ORNITH } } as const

function Marked({ text, spans }: { text: string; spans: Span[] }) {
  const parts: React.ReactNode[] = []
  let at = 0
  spans.forEach((s, i) => {
    parts.push(<Fragment key={`t${i}`}>{text.slice(at, s.start)}</Fragment>)
    parts.push(
      <mark key={`m${i}`} className="rounded-[3px] bg-[var(--c-warn-soft)] px-0.5 font-medium text-ink" style={{ boxShadow: 'inset 0 -2px 0 var(--c-warn)' }}>
        {text.slice(s.start, s.end)}
      </mark>
    )
    at = s.end
  })
  parts.push(<Fragment key="end">{text.slice(at)}</Fragment>)
  return <>{parts}</>
}

export default function HedgeFinder() {
  const [source, setSource] = useState<'glm' | 'ornith' | 'own'>('glm')
  const [own, setOwn] = useState('The tests should pass now. I assume the server validates this, so presumably we are done.')
  const hits = useMemo(() => {
    if (source === 'own') return []
    return LANES[source].lane.requests.flatMap((r) => findHedges(r.reasoning).map((span) => ({ n: r.n, text: r.reasoning, span })))
  }, [source])
  const [open, setOpen] = useState(0)
  const words = source === 'own' ? 0 : LANES[source].lane.requests.reduce((s, r) => s + (r.reasoning.match(/\S+/g)?.length ?? 0), 0)
  const hit = hits[Math.min(open, hits.length - 1)]
  const excerpt = (text: string, span: Span) => {
    const from = Math.max(0, text.lastIndexOf('\n', span.start - 1) + 1, span.start - 360)
    const to = Math.min(text.length, span.end + 200)
    return { text: (from > 0 ? '…' : '') + text.slice(from, to) + (to < text.length ? '…' : ''), shift: from - (from > 0 ? 1 : 0) }
  }
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Reasoning"
        options={[
          { value: 'glm', label: 'GLM-5.4' },
          { value: 'ornith', label: 'ornith-1.5:9b' },
          { value: 'own', label: 'Your own text' }
        ]}
        value={source}
        onChange={(v) => {
          setSource(v)
          setOpen(0)
        }}
      />
      {source === 'own' ? (
        <>
          <textarea
            value={own}
            onChange={(e) => setOwn(e.target.value)}
            rows={4}
            aria-label="Text to search"
            className="w-full resize-y rounded-lg border border-line bg-panel p-2.5 text-[12.5px] text-ink outline-none focus:border-[var(--c-accent)]"
          />
          <div className="rounded-lg border border-line bg-subtle p-2.5 text-[12.5px] whitespace-pre-wrap text-ink">
            <Marked text={own} spans={findHedges(own)} />
          </div>
        </>
      ) : (
        <>
          <Stats>
            <Stat label="Hedges in the reasoning" value={hits.length} hint={`in ${new Set(hits.map((h) => h.n)).size} of ${LANES[source].lane.requests.length} answers`} />
            <Stat label="Words of reasoning" value={words.toLocaleString('en-US')} />
          </Stats>
          <div className="flex flex-wrap gap-1.5">
            {hits.map((h, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setOpen(i)}
                aria-pressed={i === open}
                className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover aria-pressed:border-[var(--c-warn)] aria-pressed:text-ink"
              >
                #{h.n} <span className="font-medium">{h.span.word}</span>
              </button>
            ))}
          </div>
          {hit && (
            <div className="rounded-lg border border-line bg-subtle p-2.5 text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink">
              <div className="mb-1 text-[11px] text-muted">Request {hit.n}, its reasoning before it acted:</div>
              {(() => {
                const e = excerpt(hit.text, hit.span)
                return <Marked text={e.text} spans={[{ ...hit.span, start: hit.span.start - e.shift, end: hit.span.end - e.shift }]} />
              })()}
            </div>
          )}
        </>
      )}
      <Note>
        The words searched for: presumably, probably, I assume, I think, should be, likely, seems, might, maybe and their kin. A hedge is not a
        mistake; it is a place to look first.
      </Note>
    </div>
  )
}
