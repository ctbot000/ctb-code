import { useState } from 'react'
import { NOTES, type NextStepTaken } from '../data'
import { didNext, GROUPS, readNext, type Did, type Way } from '../logic/keep'
import { fmt, Legend, Note, SERIES, Stat, Stats, tint } from '../kit'

// Request 25 of the fourth run's local lane, right after a trim, sent again
// four times each way: as it was, with the trim undone, with notes, told to
// start, and asked to say what it knows and to begin at once. That last one
// also at request 7, after the turn's first trim, and in other words. Each
// square is one try, colored by what ornith did next, with the number of files
// it read.

const DID: Record<Did, { color: string; label: string }> = {
  read: { color: SERIES[1], label: 'Read or searched again' },
  notes: { color: SERIES[2], label: 'Put its notes into a file or a list' },
  write: { color: SERIES[3], label: 'Began to write the game' },
  other: { color: SERIES.other, label: 'Neither' }
}

export default function NextStep() {
  const [open, setOpen] = useState<{ group: string; way: Way; at: number }>({ group: GROUPS[0]!.title, way: GROUPS[0]!.ways[0]!, at: 0 })
  const { group, way } = open
  const step = way.tries(NOTES)[open.at]!
  const notes = way.notes?.(NOTES, open.at)
  /** The request in which it wrote them, when they are not its plan. */
  const own = NOTES.asked.find((one) => one.notes === notes)
  const all = GROUPS.flatMap((g) => g.ways).flatMap((w) => w.tries(NOTES))
  return (
    <div className="flex flex-col gap-3">
      <Stats>
        <Stat label="Tries" value={all.length} hint={`${NOTES.asSent.length} each way`} />
        <Stat label="Began to write the game" value={all.filter((s) => didNext(s) === 'write').length} hint="as the very next step" />
      </Stats>
      <div className="@container">
        <div className="flex flex-col gap-3">
          {GROUPS.map((g) => (
            <div key={g.title} role="group" aria-label={g.title} className="flex flex-col gap-2.5 @md:gap-1.5">
              <div className="text-[11.5px] text-muted">{g.title}:</div>
              {g.ways.map((w) => (
                // In a narrow place the title goes above its squares, else beside them.
                <div key={w.title} className="flex flex-col gap-1 @md:flex-row-reverse @md:items-center @md:justify-end @md:gap-3">
                  <div className="text-[12.5px] text-ink">
                    {w.title} <span className="text-muted">· {files(w.tries(NOTES).reduce((sum, s) => sum + readNext(s), 0))}</span>
                  </div>
                  <div className="flex gap-1">
                    {w.tries(NOTES).map((s, at) => {
                      const did = didNext(s)
                      const on = w === way && at === open.at
                      return (
                        <button
                          key={at}
                          type="button"
                          aria-pressed={on}
                          aria-label={`${w.title}, try ${at + 1}: ${DID[did].label.toLowerCase()}, ${files(readNext(s))} read`}
                          title={what(s)}
                          onClick={() => setOpen({ group: g.title, way: w, at })}
                          className="size-6 rounded-[4px] text-[11px] font-medium text-ink"
                          style={{ background: tint(DID[did].color, 70), outline: on ? '2px solid var(--c-text)' : undefined }}
                        >
                          {readNext(s)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <Legend items={(Object.keys(DID) as Did[]).map((d) => ({ color: DID[d].color, label: DID[d].label }))} />
      <div className="flex max-h-72 flex-col gap-2 overflow-auto rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]">
        {notes && (
          <div>
            <div className="mb-0.5 text-[11px] text-muted">The notes it was given:</div>
            <div className="whitespace-pre-wrap text-ink">{notes}</div>
            {own && (
              <div className="mt-1 text-[11px] text-muted">
                It wrote these before the trim, and {own.then ? `went straight on to ${own.then.name} ${own.then.on}.` : 'stopped there.'}
              </div>
            )}
          </div>
        )}
        <div>
          <div className="mb-0.5 text-[11px] text-muted">
            {group}. {way.title}, try {open.at + 1}
            {step.tokens != null && ` (${fmt.int(step.tokens)} tokens)`}:
          </div>
          {step.said && <div className="mb-1 whitespace-pre-wrap text-ink">{step.said}</div>}
          <div className="font-mono text-[11.5px] break-words text-muted">{what(step)}</div>
        </div>
      </div>
      <Note>
        Sent to {NOTES.model} in Ollama {NOTES.ollama} on {day(NOTES.captured)}, with its thinking on, as in the run; the ones asked for more in the same answer, and the ones told firmly, on{' '}
        {day(NOTES.atOnce.captured)}, with its thinking off, as CTB Code’s loop has it when it asks for this. A square has the number of files it read.
        Pick one to read the try. Only the next step was looked at, and a try ended where it began to write a file.
      </Note>
    </div>
  )
}

const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`
const day = (captured: string) => captured.replace(' (KST)', '')

/** The calls of a step, in a line. */
function what(step: NextStepTaken): string {
  if (!step.calls.length) return 'No call: an answer in words.'
  return step.calls.map((call) => `${call.name} ${call.on || 'a new text'}${call.starts ? `, which begins: ${call.starts.replace(/\s+/g, ' ').slice(0, 120)}…` : ''}`).join(' · ')
}
