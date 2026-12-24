import { Check, X } from 'lucide-react'
import { useState } from 'react'
import { FIRST_PROMPT } from '../data'
import { ChartOrTable, DataTable, fmt, Legend, Note, Segmented, SERIES } from '../kit'

// The first request of a turn, part by part, in two harnesses with the same
// model and the same task, against a window the reader picks: how much is
// left for the work, and which parts never reach the model.

type Harness = (typeof FIRST_PROMPT.harnesses)[number]

const COLOR: Record<string, string> = {
  Tools: SERIES[1],
  Instructions: SERIES[2],
  'Personal notes': SERIES[3],
  'Your task': 'var(--c-text)',
  'Skills and reminders': SERIES.other
}
const WINDOWS = [
  { value: '4096', label: '4,096', hint: 'Ollama’s own choice on this laptop' },
  { value: '16384', label: '16,384', hint: 'four times Ollama’s own choice' },
  { value: '32768', label: '32,768', hint: 'what CTB Code’s own loop asks for' },
  { value: '65536', label: '65,536', hint: 'what CTB Code now gives Claude Code' },
  { value: '262144', label: '262,144', hint: 'the most ornith can have' }
] as const

export default function FirstPrompt() {
  const [picked, setPicked] = useState<(typeof WINDOWS)[number]['value']>('4096')
  const [notes, setNotes] = useState(true)
  const size = Number(picked)
  const harnesses = FIRST_PROMPT.harnesses.map((h): Harness => {
    const parts = h.parts.filter((p) => notes || p.title !== 'Personal notes')
    const total = parts.reduce((sum, p) => sum + p.tokens, 0)
    return { ...h, parts, total, read: h.read && h.read - (h.total - total) }
  })
  const scale = Math.max(size, ...harnesses.map((h) => h.total))
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Segmented label="Window" options={WINDOWS} value={picked} onChange={setPicked} />
        <label className="flex items-center gap-1.5 text-[12.5px] text-ink">
          <input type="checkbox" checked={notes} onChange={(event) => setNotes(event.target.checked)} className="accent-[var(--c-accent)]" />
          with the personal notes
        </label>
      </div>
      <ChartOrTable
        label="What goes out before your task"
        legend={<Legend items={Object.entries(COLOR).map(([label, color]) => ({ label, color }))} />}
        chart={
          <div className="flex flex-col gap-4">
            {harnesses.map((h) => (
              <div key={h.name}>
                <div className="mb-1 text-[12px]">
                  <span className="font-medium text-ink">{h.name}</span> <span className="text-muted">· {fmt.int(h.total)} tokens</span>
                </div>
                <div className="relative h-6 overflow-hidden rounded-[4px] bg-subtle">
                  <div className="absolute inset-y-[3px] left-0 flex gap-[2px]" style={{ width: `${(h.total / scale) * 100}%` }}>
                    {h.parts.map((p) => (
                      <div
                        key={p.title}
                        title={`${p.title}: ${fmt.int(p.tokens)} tokens`}
                        className="min-w-[2px] first:rounded-l-[3px] last:rounded-r-[3px]"
                        style={{ flexGrow: p.tokens, flexBasis: 0, background: COLOR[p.title], opacity: lost(h, size, p) ? 0.2 : 1 }}
                      />
                    ))}
                  </div>
                  <div className="pointer-events-none absolute inset-y-0 left-0 rounded-[4px] border-[1.5px] border-ink" style={{ width: `${(size / scale) * 100}%` }} />
                </div>
                <Outcome harness={h} size={size} />
              </div>
            ))}
            <div className="text-[12px] text-muted">
              The outlined box is the window: {fmt.int(size)} tokens, {WINDOWS.find((w) => w.value === picked)!.hint}.
            </div>
          </div>
        }
        table={() => (
          <DataTable
            columns={['Part', ...harnesses.map((h) => h.name)]}
            rows={[
              ...Object.keys(COLOR)
                .filter((title) => notes || title !== 'Personal notes')
                .map((title) => [title, ...harnesses.map((h) => fmt.int(h.parts.find((p) => p.title === title)?.tokens ?? 0))]),
              ['All', ...harnesses.map((h) => fmt.int(h.total))]
            ]}
          />
        )}
      />
      <Note>
        The third run&apos;s task, with {FIRST_PROMPT.harnesses[0]!.parts[0]!.count} tools from CTB Code and {FIRST_PROMPT.harnesses[1]!.parts[0]!.count} from Claude Code, counted by{' '}
        {FIRST_PROMPT.model} itself on {FIRST_PROMPT.captured.replace(' (KST)', '')}.
      </Note>
    </div>
  )
}

/** What becomes of a harness's first request in a window: it fits, Ollama drops your message to make it fit, or it is refused. */
function outcome(h: Harness, size: number): 'fits' | 'dropped' | 'refused' {
  return (h.read ?? h.total) <= size ? 'fits' : h.kept && h.kept <= size ? 'dropped' : 'refused'
}

/** Whether a part never reaches the model: your message where Ollama drops it, or else the skills, which ornith's template leaves out. */
function lost(h: Harness, size: number, part: Harness['parts'][number]): boolean {
  const what = outcome(h, size)
  return what === 'dropped' ? Boolean(part.yours) : what === 'fits' && h.read != null && part.title === 'Skills and reminders'
}

function Outcome({ harness, size }: { harness: Harness; size: number }) {
  const what = outcome(harness, size)
  return (
    <div className="mt-1 flex items-start gap-1 text-[12px] text-ink">
      {what === 'fits' ? <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--c-ok)]" aria-hidden /> : <X className="mt-0.5 size-3.5 shrink-0 text-[var(--c-bad)]" aria-hidden />}
      <span>
        {what === 'fits'
          ? `It fits, with ${fmt.int(size - (harness.read ?? harness.total))} tokens left for the work.${harness.read ? ` ornith’s template leaves out the ${fmt.int(harness.total - harness.read)} tokens of the second system message, with the skills.` : ''}`
          : what === 'dropped'
            ? `Too long, so Ollama drops your message, the task with it, and sends the other ${fmt.int(harness.kept!)} tokens.`
            : `Refused: too long${harness.kept ? `, even without your message (${fmt.int(harness.kept)} tokens)` : ''}.`}
      </span>
    </div>
  )
}
