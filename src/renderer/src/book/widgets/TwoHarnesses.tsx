import { useMemo, useState } from 'react'
import { ORNITH_5, ORNITH_5_CLAUDE_CODE } from '../data'
import { spanAt, spans, timeOf, type Did, type Span } from '../logic/harnesses'
import { stays, wroteAt } from '../logic/keep'
import { Button, ChartOrTable, Controls, DataTable, fmt, Legend, Note, Segmented, SERIES, Slider, Stat, Stats } from '../kit'

// ornith's two turns of the fifth run on one clock: on CTB Code's loop, and
// in Claude Code, where most of the time went on summaries. Any stretch can be
// picked, to see what it did, or what a summary said to do next.

const DID: Record<Did, { color: string; label: string }> = {
  look: { color: SERIES[1], label: 'Read, searched or ran something' },
  write: { color: SERIES[3], label: 'Changed a file' },
  sum: { color: SERIES[2], label: 'Summed up the conversation' },
  words: { color: SERIES.other, label: 'Only words' }
}

const LANES = {
  loop: { title: "CTB Code's loop", lane: ORNITH_5, shows: 'write', next: 'Next change' },
  claudeCode: { title: 'Claude Code', lane: ORNITH_5_CLAUDE_CODE, shows: 'sum', next: 'Next summary' }
}
type Key = keyof typeof LANES
const KEYS = Object.keys(LANES) as Key[]
const MINUTE = 60_000

export default function TwoHarnesses() {
  const turns = useMemo(() => {
    const of = (key: Key) => {
      const all = spans(LANES[key].lane)
      return { all, ms: timeOf(all, 'look', 'write', 'sum', 'words'), wrote: wroteAt(stays(LANES[key].lane)).length }
    }
    return { loop: of('loop'), claudeCode: of('claudeCode') }
  }, [])
  const [key, setKey] = useState<Key>('claudeCode')
  /** The next stretch of what a turn is here to show, after the last one the first. */
  const nextOf = (of: Key, after = -1) => {
    const shown = turns[of].all.flatMap((s, i) => (s.did === LANES[of].shows ? [i] : []))
    return shown.find((i) => i > after) ?? shown[0]!
  }
  const [at, setAt] = useState(() => nextOf('claudeCode'))
  const { all, wrote } = turns[key]
  const span = all[at]!
  const longest = Math.max(...KEYS.map((k) => turns[k].ms))
  const share = (ms: number) => `${(ms / longest) * 100}%`
  const pick = (next: Key, index: number) => {
    setKey(next)
    setAt(index)
  }
  const ticks = Array.from({ length: Math.floor(longest / MINUTE / 30) + 1 }, (_, i) => i * 30)
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented
          label="Harness"
          options={KEYS.map((value) => ({ value, label: LANES[value].title }))}
          value={key}
          onChange={(next) => pick(next, nextOf(next))}
        />
        <Slider label="Step of the turn" value={at + 1} min={1} max={all.length} onChange={(n) => setAt(n - 1)} className="w-60" />
        <Button onClick={() => setAt(nextOf(key, at))}>{LANES[key].next}</Button>
      </Controls>
      <Stats>
        <Stat label="Requests" value={LANES[key].lane.requests.length} hint={`${fmt.minutes(timeOf(all, 'look', 'write', 'words'))} in all`} />
        <Stat label="Summaries" value={all.filter((s) => s.did === 'sum').length} hint={timeOf(all, 'sum') ? `${fmt.minutes(timeOf(all, 'sum'))} in all` : 'in the whole turn'} />
        <Stat label="Changes to files" value={wrote} hint={wrote ? `the first at request ${wroteAt(stays(LANES[key].lane))[0]}` : 'in the whole turn'} />
      </Stats>
      <ChartOrTable
        label="Where the time went"
        legend={<Legend items={(Object.keys(DID) as Did[]).map((did) => DID[did])} />}
        chart={
          <div className="grid grid-cols-[max-content_1fr] items-center gap-x-3 gap-y-2 text-[12px]">
            {KEYS.map((k) => (
              <Row key={k} title={LANES[k].title} all={turns[k].all} share={share} at={k === key ? at : null} onPick={(share) => pick(k, spanAt(turns[k].all, share * longest))} />
            ))}
            <span className="text-right text-[11px] text-muted">minutes</span>
            <div className="relative h-5 text-[11px] text-muted tabular-nums">
              {ticks.map((minutes) => (
                <span key={minutes} className="absolute top-0 -translate-x-1/2 first:translate-x-0" style={{ left: share(minutes * MINUTE) }}>
                  {minutes}
                </span>
              ))}
            </div>
          </div>
        }
        table={() => (
          <DataTable
            columns={['Step', 'What it did', 'Time', 'Prompt, in tokens']}
            rows={all.map((s, i) => [i + 1, s.did === 'sum' ? DID.sum.label : `Request ${s.request.n}: ${DID[s.did].label.toLowerCase()}`, fmt.seconds(s.ms), s.did === 'sum' ? '–' : fmt.int(s.request.prompt ?? 0)])}
          />
        )}
      />
      <div className="min-h-24 rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]" aria-live="polite">
        <Detail span={span} />
      </div>
      <Note>
        Click a stretch, or drag the step. Both turns had the same task, model and window, and each had the model to itself. The recording keeps the first and the last 5,000 characters of a summary.
      </Note>
    </div>
  )
}

function Row({ title, all, share, at, onPick }: { title: string; all: Span[]; share: (ms: number) => string; at: number | null; onPick: (share: number) => void }) {
  return (
    <>
      <span className="text-right font-medium text-ink">{title}</span>
      <div
        className="relative h-8 cursor-pointer"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          onPick((event.clientX - box.left) / box.width)
        }}
      >
        {all.map((s, i) => (
          <div
            key={i}
            title={s.did === 'sum' ? `Summary, ${fmt.minutes(s.ms)}` : `Request ${s.request.n}, ${fmt.seconds(s.ms)}`}
            className="absolute inset-y-0 rounded-[1.5px]"
            style={{ left: share(s.from), width: `max(1.5px, calc(${share(s.ms)} - 1px))`, background: DID[s.did].color, outline: i === at ? '2px solid var(--c-text)' : undefined, zIndex: i === at ? 1 : undefined }}
          />
        ))}
      </div>
    </>
  )
}

function Detail({ span }: { span: Span }) {
  const { request, did, ms } = span
  if (did === 'sum') {
    const { before, after, results, kept, says } = request.summary!
    return (
      <>
        <div className="mb-1 font-medium text-ink">
          A summary before request {request.n}: {fmt.minutes(ms)}
          <span className="font-normal text-muted">
            {' '}
            · from {fmt.int(before)} tokens to {fmt.int(after)}, by Claude Code&apos;s count · of {results} results so far, {kept || 'none'} left as {kept > 1 ? 'they were' : 'it was'}
          </span>
        </div>
        <div className="text-muted">What it said to do next:</div>
        <div className="text-ink">{says ? `“${says.replaceAll('`', '')}”` : 'The recording leaves out the part that says it.'}</div>
      </>
    )
  }
  return (
    <>
      <div className="mb-1 font-medium text-ink">
        Request {request.n}: {fmt.seconds(ms)}
        <span className="font-normal text-muted"> · a prompt of {fmt.int(request.prompt ?? 0)} tokens</span>
      </div>
      {request.learned && <div className="mb-1 text-ink">Asked what it had learned, it said so in {fmt.int(request.learned.length)} characters. In the same answer:</div>}
      {request.tools.length ? (
        request.tools.map((tool, i) => (
          <div key={i} className="truncate font-mono text-[11.5px] text-ink">
            {tool.name} <span className="text-muted">{tool.label}</span>
            {tool.error && <span className="text-bad"> (an error)</span>}
          </div>
        ))
      ) : (
        <div className="text-muted">No tool call: an answer in words.</div>
      )}
    </>
  )
}
