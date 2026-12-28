import { Check, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { TOOLS, type OfferedTool } from '../data'
import { checkCall, trialOf, type Trial } from '../logic/calls'
import { ChartOrTable, DataTable, fmt, Legend, Note, SERIES, tint } from '../kit'

// CTB Code's tools as a model gets them: a name, a description and a schema,
// and nothing else. Below them, a call to try against the schema of the one
// that is picked, answered in the loop's own words.

const KINDS: Record<OfferedTool['kind'], { color: string; label: string }> = {
  read: { color: SERIES[1], label: 'Reads' },
  edit: { color: SERIES[2], label: 'Changes files' },
  exec: { color: SERIES[3], label: 'Runs commands' },
  meta: { color: SERIES.other, label: 'Keeps the task list' }
}

const TRIALS: Array<{ value: Trial; label: string }> = [
  { value: 'fits', label: 'One that fits' },
  { value: 'missing', label: 'A field left out' },
  { value: 'wrong', label: 'The wrong kind of value' },
  { value: 'invented', label: 'An invented field' },
  { value: 'cut', label: 'Cut off' }
]

/** The characters a tool takes in every request. */
const size = ({ name, description, inputSchema }: OfferedTool) => JSON.stringify({ name, description, inputSchema }).length
const LONGEST = Math.max(...TOOLS.map(size))

export default function ToolSchemas() {
  const [picked, setPicked] = useState('Edit')
  const tool = TOOLS.find(({ name }) => name === picked)!
  const [text, setText] = useState(() => trialOf(tool, 'missing'))
  const checked = useMemo(() => checkCall(tool, text), [tool, text])
  const pick = (next: OfferedTool) => {
    setPicked(next.name)
    setText(trialOf(next, 'fits'))
  }
  return (
    <div className="flex flex-col gap-3">
      <ChartOrTable
        label="The tools"
        legend={<Legend items={Object.values(KINDS)} />}
        chart={
          <div role="radiogroup" aria-label="Tool" className="flex flex-col gap-0.5">
            {TOOLS.map((t) => (
              <button
                key={t.name}
                type="button"
                role="radio"
                aria-checked={t.name === picked}
                onClick={() => pick(t)}
                className="grid grid-cols-[84px_minmax(0,1fr)_44px] items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-hover aria-checked:bg-subtle"
              >
                <span className={t.name === picked ? 'text-[12.5px] font-medium text-ink' : 'text-[12.5px] text-muted'}>{t.name}</span>
                <span className="h-3 rounded-r-[4px]" style={{ width: `${(size(t) / LONGEST) * 100}%`, background: KINDS[t.kind].color }} />
                <span className="text-right text-[12px] text-muted tabular-nums">{fmt.int(size(t))}</span>
              </button>
            ))}
          </div>
        }
        table={() => <DataTable columns={['Tool', 'What it does', 'Fields', 'Characters']} rows={TOOLS.map((t) => [t.name, KINDS[t.kind].label, Object.keys(t.inputSchema.properties).length, fmt.int(size(t))])} />}
      />
      <div className="rounded-lg border border-line bg-subtle px-3 py-2.5 text-[12.5px]">
        <div className="mb-1 font-medium text-ink">{tool.name}, as the model reads it</div>
        <div className="mb-2 text-ink">{tool.description}</div>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {Object.entries(tool.inputSchema.properties).map(([name, { type, enum: values, description }]) => (
            <li key={name} className="text-muted">
              <code className="text-[12px] text-ink">{name}</code> {values ? values.join(' or ') : type}
              {tool.inputSchema.required.includes(name) ? ', required' : ''}. {description}
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {TRIALS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => setText(trialOf(tool, value))}
            aria-pressed={text === trialOf(tool, value)}
            className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink aria-pressed:border-[var(--c-accent)] aria-pressed:text-ink"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">The model&apos;s arguments for {tool.name}</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={7}
            spellCheck={false}
            className="w-full flex-1 resize-y rounded-lg border border-line bg-panel p-2.5 font-mono text-[12px] text-ink outline-none focus:border-[var(--c-accent)]"
          />
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">What the loop does with them</span>
          <div className="flex-1 rounded-lg p-2.5 text-[12.5px]" style={{ background: tint(checked.fits ? 'var(--c-ok)' : 'var(--c-bad)', 12) }} aria-live="polite">
            <div className="mb-1 flex items-center gap-1.5 font-medium text-ink">
              {checked.fits ? <Check size={14} className="text-ok" aria-hidden /> : <X size={14} className="text-bad" aria-hidden />}
              {checked.fits ? 'They fit. The call goes on to the permission gate.' : 'Nothing runs. The model gets this as the result:'}
            </div>
            {checked.fits ? (
              checked.left.length > 0 && (
                <div className="text-ink">
                  {tool.name} has no field called {checked.left.map((name) => `“${name}”`).join(' or ')}. It is left out, and nobody tells the model.
                </div>
              )
            ) : (
              <div className="font-mono text-[12px] break-words text-ink">{checked.told}</div>
            )}
          </div>
        </div>
      </div>
      <Note>
        The bars are characters: together {fmt.int(TOOLS.reduce((sum, t) => sum + size(t), 0))}, sent with every request. Pick a tool, then a call to try, or write your own.
      </Note>
    </div>
  )
}
