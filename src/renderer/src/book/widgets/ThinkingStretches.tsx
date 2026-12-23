import { useState } from 'react'
import { ORNITH_3, THINKING } from '../data'
import { cutIntoStretches, type Work } from '../logic/thinking'
import { ChartOrTable, DataTable, fmt, Legend, Note, SERIES, Slider, tint } from '../kit'

// The answer that ran out: every token of it was thinking. Each stretch is
// as wide as the tokens it took, over the finished file at the same scale,
// and a limit to move along it.

const COLOR: Record<Work, string> = { writing: SERIES[1], checking: SERIES[2], task: SERIES[3] }
const LABEL: Record<Work, string> = { writing: 'Writing the list', checking: 'Checking it by hand', task: 'Going over the task' }

const answer = ORNITH_3.requests[1]!
const LIMIT = answer.output!
const msPerToken = (answer.ms! - answer.firstByteMs!) / LIMIT
let sofar = 0
const stretches = cutIntoStretches(answer.reasoning).map((stretch, i) => {
  const { tokens } = THINKING.stretches[i]!
  sofar += tokens
  return { ...stretch, tokens, from: sofar - tokens, to: sofar }
})
const byWork = (work: Work) => stretches.reduce((sum, s) => sum + (s.work === work ? s.tokens : 0), 0)

export default function ThinkingStretches() {
  const [picked, setPicked] = useState(6)
  const [limit, setLimit] = useState(8192)
  const stretch = stretches[picked]!
  const cut = stretches.find((s) => limit < s.to) ?? stretches.at(-1)!
  return (
    <div className="flex flex-col gap-3">
      <ChartOrTable
        label="Where the thinking went"
        legend={<Legend items={(['writing', 'checking', 'task'] as const).map((work) => ({ color: COLOR[work], label: `${LABEL[work]}, ${fmt.pct(byWork(work) / LIMIT, 0)}` }))} />}
        chart={
          <div className="flex flex-col gap-1.5">
            <div className="relative">
              <div className="flex h-10 gap-[2px]">
                {stretches.map((s, i) => (
                  <button
                    key={s.title}
                    type="button"
                    onMouseEnter={() => setPicked(i)}
                    onFocus={() => setPicked(i)}
                    onClick={() => setPicked(i)}
                    aria-pressed={i === picked}
                    aria-label={`${s.title}: ${fmt.int(s.tokens)} tokens, ${fmt.minutes(s.tokens * msPerToken)}`}
                    className="min-w-[3px] overflow-hidden text-[11.5px] font-medium whitespace-nowrap text-ink tabular-nums first:rounded-l-[4px] last:rounded-r-[4px]"
                    style={{
                      flexGrow: s.tokens,
                      flexBasis: 0,
                      background: tint(COLOR[s.work], 32),
                      boxShadow: `inset 0 -3px 0 ${COLOR[s.work]}`,
                      outline: i === picked ? '2px solid var(--c-text)' : undefined
                    }}
                  >
                    {s.tokens > 1500 ? fmt.short(s.tokens) : null}
                  </button>
                ))}
              </div>
              <div className="pointer-events-none absolute -top-1 -bottom-1 w-[2px] bg-ink" style={{ left: `${(limit / LIMIT) * 100}%` }} />
            </div>
            <div className="flex items-center gap-2 text-[12px] text-muted">
              <div className="h-3 shrink-0 rounded-[4px]" style={{ width: `${(THINKING.file.tokens / LIMIT) * 100}%`, background: SERIES.other }} />
              the finished file: {fmt.int(THINKING.file.tokens)} tokens
            </div>
          </div>
        }
        table={() => (
          <DataTable
            columns={['Stretch', 'What for', 'Tokens', 'Time']}
            rows={stretches.map((s) => [s.title, LABEL[s.work], fmt.int(s.tokens), fmt.minutes(s.tokens * msPerToken)])}
          />
        )}
      />
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <Slider label="If the limit had been" value={limit} min={1024} max={LIMIT} step={1024} onChange={setLimit} format={(v) => `${fmt.int(v)} tokens`} className="w-60" />
        <div className="text-[12.5px] text-ink">
          Cut off after {fmt.minutes(limit * msPerToken)}, at “{cut.title}”. In the file by then: nothing.
        </div>
      </div>
      <div className="flex h-64 flex-col gap-1.5 overflow-auto rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]">
        <div className="font-medium text-ink">
          {stretch.title} · {fmt.int(stretch.tokens)} tokens, {fmt.minutes(stretch.tokens * msPerToken)}
        </div>
        <div className="text-ink">{stretch.did}</div>
        <div className="text-[11px] text-muted">Its thinking, word for word</div>
        <div className="font-mono text-[11.5px] break-words whitespace-pre-wrap text-ink">{stretch.text.trim()}</div>
      </div>
      <Note>
        Request 2 of the third run: {fmt.int(LIMIT)} tokens in {fmt.minutes(LIMIT * msPerToken)}, after {fmt.seconds(answer.firstByteMs!)} of reading. Each
        stretch&apos;s tokens, and the finished file&apos;s, are counted by ornith&apos;s own tokenizer. The file is the one Sonnet wrote.
      </Note>
    </div>
  )
}
