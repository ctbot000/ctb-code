import { Fragment, useState } from 'react'
import { clip } from '@shared/clip'
import { CUT_TO, CUTS, noteSays } from '../logic/cuts'
import { ChartOrTable, Controls, DataTable, fmt, Legend, Note, SERIES, Slider, Stat, Stats } from '../kit'

// The results the second scored run cut twice: what of each file the model
// got, what the cut took, and what the note in its place said. Below, the
// same cut done by CTB Code's own clip, on a result of any length.

const HEAD = Math.floor(CUT_TO * 0.6)
const TAIL = CUT_TO - HEAD
const WIDEST = Math.max(...CUTS.map((c) => c.whole))
/** The cut part, hatched as well as colored, so it reads without color too. */
const CUT_FILL = `repeating-linear-gradient(135deg, ${SERIES[2]} 0 3px, transparent 3px 6px)`
const name = (file: string) => file.split('/').pop()!
const titleOf = (c: (typeof CUTS)[number]) => `Request ${c.n} · ${name(c.file)}${c.from ? `, from line ${c.from}` : ''}`

const PRESETS = [
  { label: 'profile.js', value: 35588 },
  { label: 'ranking.test.js', value: 29622 },
  { label: 'keeper.js', value: 22423 }
]

export default function DoubleClip() {
  const [length, setLength] = useState(35588)
  const once = clip('x'.repeat(length), CUT_TO)
  const twice = clip(once, CUT_TO)
  const toolSays = noteSays(once)
  const modelGot = noteSays(twice)
  return (
    <div className="flex flex-col gap-4">
      <ChartOrTable
        label="The run’s cuts"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'What the model got' },
              { color: CUT_FILL, label: 'What the cut took out' }
            ]}
          />
        }
        chart={
          <div className="grid grid-cols-[minmax(0,13rem)_minmax(0,1fr)] items-center gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto]">
            {CUTS.map((c, i) => {
              const missing = c.whole - CUT_TO
              return (
                <Fragment key={i}>
                  <span className="truncate text-[12px] text-muted">{titleOf(c)}</span>
                  <div
                    role="img"
                    aria-label={`${titleOf(c)}: ${fmt.int(c.whole)} characters, ${fmt.int(missing)} cut out, lines ${c.lines[0]} to ${c.lines[1]}; the note said ${c.said}`}
                    title={`Lines ${c.lines[0]}–${c.lines[1]} cut out`}
                    className="flex h-4 gap-[2px]"
                    style={{ width: `${(c.whole / WIDEST) * 100}%` }}
                  >
                    <div className="rounded-l-[4px]" style={{ flexGrow: HEAD, flexBasis: 0, background: SERIES[1] }} />
                    <div style={{ flexGrow: missing, flexBasis: 0, background: CUT_FILL }} />
                    <div className="rounded-r-[4px]" style={{ flexGrow: TAIL, flexBasis: 0, background: SERIES[1] }} />
                  </div>
                  <span className="col-span-2 -mt-1.5 text-[12px] tabular-nums text-ink sm:col-span-1 sm:mt-0">
                    said {c.said}, cut {fmt.int(missing)}
                  </span>
                </Fragment>
              )
            })}
          </div>
        }
        table={() => (
          <DataTable
            columns={['Read', 'Characters', 'Got', 'Cut out', 'Lines cut', 'The note said']}
            rows={CUTS.map((c) => [titleOf(c), fmt.int(c.whole), fmt.int(CUT_TO), fmt.int(c.whole - CUT_TO), `${c.lines[0]}–${c.lines[1]}`, c.said])}
          />
        )}
      />
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <Controls>
          <Slider label="A result of" value={length} min={CUT_TO + 1} max={60000} onChange={setLength} format={(v) => `${fmt.int(v)} characters`} className="w-64" />
          <div className="flex flex-wrap gap-1.5 pb-0.5">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => setLength(p.value)} className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink">
                {p.label}
              </button>
            ))}
          </div>
        </Controls>
        <Stats>
          <Stat label="Cut out" value={fmt.int(length - CUT_TO)} hint="characters, by the first cut" />
          <Stat label="The tool’s note" value={toolSays == null ? '–' : fmt.int(toolSays)} hint="what the first cut said" />
          <Stat label="The note the model got" value={modelGot == null ? '–' : fmt.int(modelGot)} hint="after the loop cut it again" />
        </Stats>
        <div className="flex flex-col gap-1 font-mono text-[12px] text-ink">
          <div>
            <span className="text-muted">First cut: </span>… [{toolSays} characters omitted to save context] …
          </div>
          <div>
            <span className="text-muted">Cut again: </span>… [{modelGot} characters omitted to save context] …
          </div>
        </div>
      </div>
      <Note>
        Each of the run&apos;s cuts was reproduced from kids-world at d1c37af, the file numbered as that build&apos;s Read numbered it and cut twice at{' '}
        {fmt.int(CUT_TO)} characters, the most a result could be in a 32K window; all eight match what the model got, character for character. The tool
        above is CTB Code&apos;s own clip, as it is now, cutting a stand-in text of the length chosen.
      </Note>
    </div>
  )
}
