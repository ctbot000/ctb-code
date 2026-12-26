import { useState } from 'react'
import { PIECES, type FunctionWritten } from '../data'
import { ChartOrTable, DataTable, Legend, Note, SERIES, tint } from '../kit'

// The function that ornith's game stopped at, submitAnswer, as it wrote it in
// the turn, and 16 times more: with the project's own submitAnswer only in
// pieces in its prompt, as in the turn, and whole. A column is one try, and
// says whether the function works with a right answer, a wrong one and none.
// The lines that stood nowhere in its prompt are marked in the code.

const GROUPS: ReadonlyArray<{ title: string; tries: FunctionWritten[] }> = [
  { title: 'In the turn', tries: [PIECES.run] },
  { title: 'Again, with the function in pieces', tries: PIECES.pieces },
  { title: 'Again, with the function whole', tries: PIECES.whole }
]
const ANSWERS = [
  { key: 'right', label: 'A right answer' },
  { key: 'wrong', label: 'A wrong answer' },
  { key: 'none', label: '“I don’t know”' }
] as const
const WORKS = SERIES[3]
const FAILS = SERIES[2]
const OWN = SERIES[1]

/** What each answer does, in words. */
const says = (one: FunctionWritten) => ANSWERS.map(({ key, label }) => `${label}: ${one.wrong[key] || 'works'}`)

export default function WholeFunction() {
  const [open, setOpen] = useState({ group: 1, at: 0 })
  const one = GROUPS[open.group]!.tries[open.at]!
  const lines = one.text.split('\n')
  return (
    <div className="flex flex-col gap-3">
      <ChartOrTable
        label="What each function does"
        legend={
          <Legend
            items={[
              { color: WORKS, label: 'Works' },
              { color: FAILS, label: 'Goes wrong' }
            ]}
          />
        }
        chart={
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <div className="flex flex-col justify-end gap-1 text-[12px] text-muted">
              {ANSWERS.map(({ key, label }) => (
                <div key={key} className="flex h-6 items-center">
                  {label}
                </div>
              ))}
            </div>
            {GROUPS.map((group, g) => (
              <div key={group.title} role="group" aria-label={group.title} className="flex flex-col justify-end gap-1.5">
                <div className="text-[11.5px] text-muted">{group.title}:</div>
                <div className="flex gap-1">
                  {group.tries.map((t, at) => {
                    const on = open.group === g && open.at === at
                    return (
                      <button
                        key={at}
                        type="button"
                        aria-pressed={on}
                        aria-label={`${group.title}${group.tries.length > 1 ? `, try ${at + 1}` : ''}. ${says(t).join('. ')}`}
                        title={says(t).join('\n')}
                        onClick={() => setOpen({ group: g, at })}
                        className="flex flex-col gap-1 rounded-[5px]"
                        style={{ outline: on ? '2px solid var(--c-text)' : undefined, outlineOffset: 1 }}
                      >
                        {ANSWERS.map(({ key }) => (
                          <span
                            key={key}
                            aria-hidden
                            className="flex size-6 items-center justify-center rounded-[4px] text-[12px] font-medium text-ink"
                            style={{ background: tint(t.wrong[key] ? FAILS : WORKS, 70) }}
                          >
                            {t.wrong[key] ? '✗' : '✓'}
                          </span>
                        ))}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        }
        table={() => (
          <DataTable
            columns={['Try', ...ANSWERS.map((a) => a.label), 'Lines of its own']}
            rows={GROUPS.flatMap((group) =>
              group.tries.map((t, at) => [
                group.tries.length > 1 ? `${group.title}, ${at + 1}` : group.title,
                ...ANSWERS.map(({ key }) => t.wrong[key] || 'works'),
                `${t.own.length} of ${t.text.split('\n').length}`
              ])
            )}
          />
        )}
      />
      <div className="rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]">
        <div className="mb-2 flex flex-col gap-0.5 text-ink">
          {says(one).map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
        <div className="mb-1">
          <Legend items={[{ color: OWN, label: `A line of its own: ${one.own.length} of ${lines.length} stood nowhere in its prompt` }]} />
        </div>
        <div className="max-h-72 overflow-auto font-mono text-[11.5px] text-ink">
          <div>{'function submitAnswer(value) {'}</div>
          {lines.map((line, i) => (
            <div key={i} className="min-h-[1lh] whitespace-pre-wrap" style={one.own.includes(i) ? { background: tint(OWN, 22), boxShadow: `inset 2px 0 0 ${OWN}` } : undefined}>
              {line.replace(/^ {2}/, '')}
            </div>
          ))}
          <div>{'}'}</div>
        </div>
      </div>
      <Note>
        Sent to {PIECES.model} in Ollama {PIECES.ollama} on {PIECES.captured.replace(' (KST)', '')}: request {PIECES.request} of the turn, with ornith’s own answer up to the first line of
        this function. Each function was then run on its own, in both modes of the game. Pick a column to read one.
      </Note>
    </div>
  )
}
