import { useMemo, useState } from 'react'
import { ORNITH_4 } from '../data'
import { filesRead, inPrompt, planIn, stays, type Stay } from '../logic/keep'
import { ChartOrTable, Controls, DataTable, fmt, Legend, Note, SERIES, Slider, Stat, Stats, SURFACE, tint } from '../kit'

// The 40 requests of the fourth run's local lane against the files it read:
// a dot where it asked for a file, and a line for as long as the file's text
// stayed in its prompt. A trim ends the oldest lines.

const LANE = ORNITH_4
const COUNT = LANE.requests.length
/** The middle of a request's column, as a share of the chart's width. */
const x = (n: number) => `${((n - 0.5) / COUNT) * 100}%`
const width = (requests: number) => `${(requests / COUNT) * 100}%`
/** Requests that had a result's text in their prompt: from the one after it was asked for. */
const lastIn = (stay: Stay) => (stay.gone ?? COUNT + 1) - 1

export default function RereadMap() {
  const [at, setAt] = useState(25)
  const { all, files, trims, plans } = useMemo(() => {
    const all = stays(LANE)
    return {
      all,
      files: filesRead(all),
      trims: LANE.requests.filter((r) => r.trimmedBefore).map((r) => r.n),
      plans: LANE.requests.filter((r) => planIn(r.reasoning)).map((r) => r.n)
    }
  }, [])
  const request = LANE.requests[at - 1]!
  const before = all.filter((s) => s.asked < at)
  const there = inPrompt(all, at)
  const known = [...new Set(before.filter((s) => s.tool === 'Read' && !s.error).map((s) => s.label))]
  const visible = [...new Set(there.filter((s) => s.tool === 'Read' && !s.error).map((s) => s.label))]
  const rows = [
    { name: 'Its plan', dots: plans, lines: [] as Stay[], color: SERIES[2] },
    ...files.map(({ file, stays }) => ({ name: file, dots: stays.map((s) => s.asked), lines: stays, color: SERIES[1] }))
  ]
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Slider label="Request" value={at} min={1} max={COUNT} onChange={setAt} className="w-72" />
      </Controls>
      <Stats>
        <Stat label="Files read so far" value={known.length} hint={`in ${before.filter((s) => s.tool === 'Read' && !s.error).length} reads`} />
        <Stat label="With text still in the prompt" value={visible.length} hint={visible.length ? visible.join(', ') : 'none'} />
        <Stat label="Results turned into stubs" value={before.filter((s) => s.gone !== null && s.gone <= at).length} hint={`of ${before.length}`} />
      </Stats>
      <ChartOrTable
        label="What ornith read"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'Read, and how long its text stayed' },
              { color: SERIES[2], label: 'Wrote a plan in its thinking' },
              { color: 'var(--c-muted)', label: 'Trim', shape: 'dash' }
            ]}
          />
        }
        chart={
          <div className="grid grid-cols-[minmax(84px,max-content)_1fr] gap-x-2 text-[11.5px]">
            <div>
              {rows.map((row) => (
                <div key={row.name} className="flex h-[19px] items-center justify-end truncate text-muted" title={row.name}>
                  {row.name}
                </div>
              ))}
            </div>
            <div
              className="relative cursor-pointer"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect()
                setAt(Math.min(COUNT, Math.max(1, Math.ceil(((event.clientX - box.left) / box.width) * COUNT))))
              }}
            >
              <div className="absolute inset-y-0 rounded-[3px]" style={{ left: width(at - 1), width: width(1), background: tint('var(--c-text)', 14) }} />
              {trims.map((n) => (
                <div key={n} className="absolute inset-y-0 border-l border-dashed" style={{ left: width(n - 1), borderColor: 'var(--c-muted)' }} />
              ))}
              {rows.map((row) => (
                <div key={row.name} className="relative h-[19px] border-b border-line/60">
                  {row.lines
                    .filter((s) => lastIn(s) > s.asked)
                    .map((s, i) => (
                      <div
                        key={i}
                        className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded"
                        style={{ left: x(s.asked), width: width(lastIn(s) - s.asked), background: tint(row.color, 55) }}
                      />
                    ))}
                  {row.dots.map((n, i) => (
                    <span
                      key={`${n}-${i}`}
                      title={`Request ${n}: ${row.name}`}
                      className="absolute top-1/2 size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                      style={{ left: x(n), background: row.color, boxShadow: `0 0 0 1px ${SURFACE}` }}
                    />
                  ))}
                </div>
              ))}
              <div className="relative h-5 text-[11px] text-muted tabular-nums">
                {[1, 10, 20, 30, 40].map((n) => (
                  <span key={n} className="absolute top-1 -translate-x-1/2 whitespace-nowrap" style={{ left: x(n) }}>
                    {n}
                  </span>
                ))}
              </div>
            </div>
          </div>
        }
        table={() => (
          <DataTable
            columns={['File', 'Reads', 'At requests', 'Text gone at']}
            rows={files.map((f) => [f.file, f.stays.length, f.stays.map((s) => s.asked).join(', '), f.stays.map((s) => s.gone ?? '–').join(', ')])}
          />
        )}
      />
      <div className="rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]">
        <div className="mb-1 text-[11px] text-muted">
          What it thought at request {at}, with a prompt of {fmt.int(request.prompt ?? 0)} tokens:
        </div>
        <div className="max-h-28 overflow-auto whitespace-pre-wrap text-ink">{request.reasoning.trim()}</div>
      </div>
      <Note>
        Drag the request, or click in the chart. A plan has no line: what ornith thinks is not sent back to it, so the next request has none of
        it.
      </Note>
    </div>
  )
}
