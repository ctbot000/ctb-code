import { useState } from 'react'
import { TRIM_AT, TRIM_TO } from '@shared/loop-limits'
import { ORNITH_4 } from '../data'
import { filesBetween, type Cut } from '../logic/keep'
import { Controls, fmt, Legend, Note, SERIES, Segmented, Slider, Stat, Stats, SURFACE } from '../kit'

// How much an agent can read between one cut of its context and the next:
// what is left after a cut, the point where the next one comes, and the size
// of a file, all against the window. The presets are the fourth run's lanes.

const WINDOW = ORNITH_4.window
const AFTER_TRIMS = ORNITH_4.requests.filter((r) => r.trimmedBefore).map((r) => r.prompt ?? 0)
/** A Read at the loop's limit of 18,350 characters, at the 2.3 characters a token that the run's prompts came to. */
const LOOP_READ = 8000
/** js/speed.js as Claude Code returned it, whole: 66,476 characters, counted by ornith. */
const WHOLE_FILE = 30797

const PRESETS: Record<string, { label: string; window: number; cut: Cut; note: string }> = {
  loop: {
    label: 'CTB Code’s loop, in the run',
    window: WINDOW,
    cut: { at: Math.round(WINDOW * TRIM_AT), left: Math.round(AFTER_TRIMS.reduce((a, b) => a + b, 0) / AFTER_TRIMS.length), file: LOOP_READ },
    note: 'As in the run: it spared the last two exchanges, so a trim left 28,000 tokens on average. One answer often read two files.'
  },
  meant: {
    label: 'A trim that reaches 30%',
    window: WINDOW,
    cut: { at: Math.round(WINDOW * TRIM_AT), left: Math.round(WINDOW * TRIM_TO), file: LOOP_READ },
    note: 'What the loop aims for. In the run it did not get there. Now that a trim spares only the newest results, it does.'
  },
  claude: {
    label: 'Claude Code',
    window: WINDOW,
    cut: { at: 36152, left: 13683, file: WHOLE_FILE },
    note: 'As in the run, after its third summary: the file it went back to was larger than all the room there was.'
  },
  small: {
    label: 'Claude Code, shorter reads',
    window: WINDOW,
    // Counted by ornith's tokenizer: what such a lane gets of js/speed.js at once (readLimit in claude-code-lane.ts).
    cut: { at: 36152, left: 13683, file: 5298 },
    note: 'The same lane with the reads it gets since this run: of that file the first 223 lines at once, not all 1,126.'
  }
}

export default function RoomToWork() {
  const [preset, setPreset] = useState('loop')
  const [cut, setCut] = useState<Cut>(PRESETS.loop!.cut)
  const window = PRESETS[preset]!.window
  const files = filesBetween(cut)
  const whole = Math.floor(files)
  const share = (tokens: number) => `${(tokens / window) * 100}%`
  const own = JSON.stringify(cut) === JSON.stringify(PRESETS[preset]!.cut)
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Lane"
        options={Object.entries(PRESETS).map(([value, p]) => ({ value, label: p.label }))}
        value={own ? preset : ''}
        onChange={(value) => {
          setPreset(value)
          setCut(PRESETS[value]!.cut)
        }}
      />
      <Controls>
        <Slider label="Left after a cut" value={cut.left} min={2000} max={45000} step={1} onChange={(left) => setCut({ ...cut, left })} format={fmt.int} />
        <Slider label="The next cut comes at" value={cut.at} min={10000} max={window} step={1} onChange={(at) => setCut({ ...cut, at })} format={fmt.int} />
        <Slider label="One file takes" value={cut.file} min={500} max={40000} step={1} onChange={(file) => setCut({ ...cut, file })} format={fmt.int} />
      </Controls>
      <div role="img" aria-label={`${fmt.int(cut.left)} tokens left after a cut, then room for ${files.toFixed(1)} files before the next at ${fmt.int(cut.at)}`} className="relative h-8 overflow-hidden rounded-md bg-subtle">
        <div className="absolute inset-y-0 left-0" style={{ width: share(cut.left), background: SERIES.other }} />
        {Array.from({ length: Math.min(whole + 1, 80) }, (_, i) => (
          <div
            key={i}
            className="absolute inset-y-0"
            style={{ left: share(cut.left + i * cut.file), width: share(cut.file), background: i < whole ? SERIES[1] : SERIES[2], borderLeft: `2px solid ${SURFACE}` }}
          />
        ))}
        <div className="absolute inset-y-0 border-l-2 border-dashed" style={{ left: share(cut.at), borderColor: 'var(--c-text)' }} />
      </div>
      <Legend
        items={[
          { color: SERIES.other, label: 'Left after a cut' },
          { color: SERIES[1], label: 'A file that fits' },
          { color: SERIES[2], label: 'The file that brings on the next cut' },
          { color: 'var(--c-text)', label: 'The next cut', shape: 'dash' }
        ]}
      />
      <Stats>
        <Stat label="Room between two cuts" value={fmt.int(Math.max(0, cut.at - cut.left))} hint={`tokens, ${fmt.pct(Math.max(0, cut.at - cut.left) / window, 0)} of the window`} />
        <Stat label="Files that fit in it" value={files.toFixed(1)} hint={whole === 0 ? 'the first file fills it again' : `the next cut comes with file ${whole + 1}`} />
      </Stats>
      <Note>
        {own ? PRESETS[preset]!.note : 'Your own numbers.'} The bar is a window of {fmt.int(window)} tokens, the size both local lanes had.
      </Note>
    </div>
  )
}
