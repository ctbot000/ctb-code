import { useMemo, useState } from 'react'
import { IDLE_AGAIN, IDLE_REQUESTS, WRAP_UP_LEFT } from '@shared/loop-limits'
import { GLM } from '../data'
import { remindersFor, type Reminder } from '../logic/reminders'
import { Controls, Legend, Note, SERIES, Segmented, Slider, tint } from '../kit'

// Where CTB Code's loop adds its reminders, for a cap and the requests that
// change a file. The two presets are the first run's lanes.

const GLM_EDITS = GLM.requests.filter((r) => r.tools.some((t) => t.name === 'Edit' || t.name === 'Write')).map((r) => r.n)

const BEGIN = 'say what you have learned, and take the first step in the same answer'
/** What each says: when something is written, and when nothing is. */
const WHAT: Record<Reminder['kind'], { color: string; label: string; text: string; nothing: string }> = {
  idle: { color: SERIES[2], label: `${IDLE_REQUESTS} requests without an edit`, text: 'go on with the change, a part at a time, or answer', nothing: BEGIN },
  'wrap-up': { color: SERIES[1], label: `${WRAP_UP_LEFT} requests left`, text: 'check the work, run the tests, sum up', nothing: `nothing is written yet, so ${BEGIN}` },
  summary: {
    color: SERIES[3],
    label: 'The last request',
    text: 'no more tools: say what changed, what works, what is left',
    nothing: 'no more tools: give your answer, or write down what the next turn needs'
  }
}

export default function CapReminders() {
  const [cap, setCap] = useState(40)
  const [edits, setEdits] = useState<'none' | 'glm' | 'early'>('none')
  const editsAt = useMemo(() => new Set(edits === 'none' ? [] : edits === 'glm' ? GLM_EDITS : [8]), [edits])
  const plan = useMemo(() => remindersFor(cap, editsAt), [cap, editsAt])
  const [hover, setHover] = useState<number | null>(null)
  const at = hover ?? plan.findIndex((r) => r != null)
  const shown = plan[at]
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Slider label="Cap: requests a turn" value={cap} min={2} max={100} onChange={setCap} />
        <Segmented
          label="Edits"
          options={[
            { value: 'none', label: 'No edit, like ornith' },
            { value: 'glm', label: `Edits at ${GLM_EDITS.join(', ')}, like GLM` },
            { value: 'early', label: 'An edit at 8' }
          ]}
          value={edits}
          onChange={setEdits}
        />
      </Controls>
      <div className="flex flex-wrap gap-[3px]">
        {plan.map((reminder, i) => (
          <div
            key={i}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            className="flex size-6 items-center justify-center rounded-[4px] text-[10px] tabular-nums"
            style={{
              background: reminder ? tint(WHAT[reminder.kind].color, 70) : editsAt.has(i + 1) ? tint(SERIES[3], 22) : 'var(--c-subtle)',
              color: reminder ? 'var(--c-text)' : 'var(--c-muted)',
              fontWeight: reminder ? 600 : undefined,
              outline: hover === i ? '2px solid var(--c-text)' : undefined
            }}
            title={`Request ${i + 1}${editsAt.has(i + 1) ? ', changes a file' : ''}`}
          >
            {i + 1}
          </div>
        ))}
      </div>
      <Legend items={(Object.keys(WHAT) as Array<Reminder['kind']>).map((r) => ({ color: WHAT[r].color, label: WHAT[r].label }))} />
      <div className="min-h-10 rounded-lg border border-line bg-subtle px-3 py-2 text-[12.5px] text-ink">
        {shown ? (
          <>
            Before request {at + 1}, the loop adds: <span className="italic">{shown.nothing ? WHAT[shown.kind].nothing : WHAT[shown.kind].text}</span>.
          </>
        ) : at >= 0 ? (
          <span className="text-muted">No reminder before request {at + 1}.</span>
        ) : (
          <span className="text-muted">No reminders in this turn.</span>
        )}
      </div>
      <Note>
        A request that changes a file is tinted. The reminder for {IDLE_REQUESTS} requests without an edit comes again every {IDLE_AGAIN} while
        nothing is written, else once a turn, and not once the wrap-up is near.
      </Note>
    </div>
  )
}
