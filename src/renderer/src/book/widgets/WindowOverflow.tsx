import { useMemo, useState } from 'react'
import { maxReadChars, maxResultChars } from '@shared/loop-limits'
import { ORNITH_2 } from '../data'
import { ollamaKeeps, secondPrompt, type Part, type PartKind } from '../logic/overflow'
import { calibrate } from '../logic/run'
import { ChartOrTable, Controls, DataTable, fmt, Legend, Note, SERIES, Segmented, Stat, Stats } from '../kit'

// The second scored run's second prompt: the task, an answer of eight Read
// calls and their results. What CTB Code sent, and what Ollama kept of it
// once it no longer fit, for the reads of that build and of CTB Code now,
// in windows of other sizes.

const COLOR: Record<PartKind, string> = {
  system: SERIES[1],
  task: SERIES[2],
  result: SERIES[3],
  answer: SERIES.other
}

const WINDOWS = [8192, 16384, 32768, 65536]
const RUN_WINDOW = ORNITH_2.window

type Reads = 'run' | 'now'

function Bar({ parts, scale, onHover, label }: { parts: ReadonlyArray<Part & { i: number }>; scale: number; onHover: (i: number | null) => void; label: string }) {
  return (
    <div role="img" aria-label={label} className="flex h-6 gap-[2px]" onMouseLeave={() => onHover(null)}>
      {parts.map((p, k) => (
        <div
          key={p.i}
          tabIndex={0}
          onMouseEnter={() => onHover(p.i)}
          onFocus={() => onHover(p.i)}
          onBlur={() => onHover(null)}
          title={`${p.label}: ${fmt.int(p.tokens)} tokens`}
          className={`outline-offset-1 ${k === 0 ? 'rounded-l-[4px]' : ''} ${k === parts.length - 1 ? 'rounded-r-[4px]' : ''}`}
          style={{ width: `calc(${(p.tokens / scale) * 100}% - 2px)`, minWidth: 2, background: COLOR[p.kind] }}
        />
      ))}
    </div>
  )
}

export default function WindowOverflow() {
  const { fit } = useMemo(() => calibrate(ORNITH_2), [])
  const [size, setSize] = useState(RUN_WINDOW)
  const [reads, setReads] = useState<Reads>('run')
  const [hover, setHover] = useState<number | null>(null)
  const cap = reads === 'run' ? maxResultChars(size) : maxReadChars(size)
  const parts = secondPrompt(ORNITH_2, fit, cap).map((p, i) => ({ ...p, i }))
  const keeps = ollamaKeeps(parts, size)
  const kept = parts.filter((_, i) => keeps[i])
  const dropped = parts.filter((_, i) => !keeps[i])
  const sent = parts.reduce((s, p) => s + p.tokens, 0)
  const keptTokens = kept.reduce((s, p) => s + p.tokens, 0)
  const scale = Math.max(sent, size)
  const taskKept = keeps[parts.findIndex((p) => p.kind === 'task')]!
  const shown = hover == null ? null : parts[hover]!
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Window</span>
          <Segmented
            label="Window"
            options={WINDOWS.map((w) => ({ value: String(w), label: w === RUN_WINDOW ? `${w / 1024}K, the run’s` : `${w / 1024}K` }))}
            value={String(size)}
            onChange={(v) => setSize(Number(v))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Reads</span>
          <Segmented
            label="Reads"
            options={[
              { value: 'run', label: 'As that build read' },
              { value: 'now', label: 'As CTB Code reads now' }
            ]}
            value={reads}
            onChange={setReads}
          />
        </div>
      </Controls>
      <Stats>
        <Stat label="Sent" value={`${fmt.int(sent)} tokens`} hint={`${fmt.pct(sent / size, 0)} of the window`} />
        <Stat label="Kept by Ollama" value={`${fmt.int(keptTokens)} tokens`} hint={dropped.length ? `${dropped.length} of ${parts.length} messages dropped` : 'all of it'} />
        <Stat label="The task" value={taskKept ? 'kept' : 'dropped'} hint={taskKept ? 'the model can see it' : 'the first message to go'} />
      </Stats>
      <ChartOrTable
        label="The second prompt"
        legend={
          <Legend
            items={[
              { color: COLOR.system, label: 'Instructions and tool schemas' },
              { color: COLOR.task, label: 'The task' },
              { color: COLOR.answer, label: 'ornith’s answer' },
              { color: COLOR.result, label: 'Results of its reads' },
              { color: 'var(--c-text)', label: 'The window', shape: 'dash' }
            ]}
          />
        }
        chart={
          <div className="flex flex-col gap-1.5">
            <div className="relative flex flex-col gap-1.5 py-1">
              <span className="text-[12px] text-muted">What CTB Code sent</span>
              <Bar parts={parts} scale={scale} onHover={setHover} label={`Sent: ${fmt.int(sent)} tokens in ${parts.length} messages`} />
              <span className="text-[12px] text-muted">What Ollama read</span>
              <Bar parts={kept} scale={scale} onHover={setHover} label={`Kept: ${fmt.int(keptTokens)} tokens; dropped: ${dropped.map((p) => p.label).join(', ') || 'nothing'}`} />
              <div aria-hidden className="pointer-events-none absolute inset-y-0 border-l-2 border-dashed" style={{ left: `${(size / scale) * 100}%`, borderColor: 'var(--c-text)' }} />
            </div>
            <div className="min-h-[1.25rem] text-[12px] text-ink">
              {shown ? (
                <>
                  <span className="font-semibold tabular-nums">{fmt.int(shown.tokens)} tokens</span> <span className="text-muted">{shown.label}, {keeps[shown.i] ? 'kept' : 'dropped'}</span>
                </>
              ) : dropped.length ? (
                <>
                  <span className="text-muted">Dropped, oldest first: </span>
                  {dropped.map((p) => p.label).join(', ')}
                </>
              ) : (
                <span className="text-muted">Everything fits: nothing dropped.</span>
              )}
            </div>
          </div>
        }
        table={() => (
          <DataTable
            columns={['Message', 'Tokens', 'Ollama']}
            rows={parts.map((p, i) => [p.label, fmt.int(p.tokens), keeps[i] ? 'kept' : 'dropped'])}
          />
        )}
      />
      <Note>
        The trace did not keep this request, so its size is estimated from the characters sent, at {fit.perToken.toFixed(2)} a token plus{' '}
        {fmt.int(fit.base)}, as fitted to the prompts the run did measure (within {fmt.pct(fit.meanError)} on average). In each window, a read is cut as
        CTB Code would cut it there: at most {fmt.int(cap)} characters. Which messages are kept follows Ollama&apos;s own rule: drop the oldest until the
        rest fits, but keep the system prompt and the newest message.
      </Note>
    </div>
  )
}
