import { useMemo, useState } from 'react'
import { closestText, editMiss, strayNote, withoutStraySpaces } from '@shared/closest-text'
import { MISSES, PARTS, type FilePart } from '../logic/misses'
import { Note, SERIES, tint } from '../kit'

// The edits ornith got wrong: what it gave as old_string, where the file has
// the closest text, whether the edit goes in after all, and what the model is
// told. The search, the rule and the messages are CTB Code's own
// (src/shared/closest-text.ts), over the part of the file that each edit was
// meant for.

const EXAMPLES = [
  { label: 'The run’s edit: spaces before it', miss: MISSES[0]! },
  { label: 'Dots for what it left out', miss: MISSES[3]! },
  { label: 'A line it made up', miss: MISSES[2]! },
  { label: 'Other spaces inside', miss: MISSES[7]! }
] as const

/** What the tool answers now. The new text is taken to have the same spaces around it as `wanted`, as it had in all eight edits. */
function answer(part: FilePart, wanted: string): string {
  const fixed = withoutStraySpaces(part.text, wanted, wanted.replace(/\S(.*\S)?/s, 'the new text'))
  return fixed ? `Edited ${part.file} (1 occurrence). ${strayNote(fixed)} The changed region now reads: …` : editMiss(part.file, part.text, wanted, part.firstLine)
}

/** Where `wanted` is in the part word for word, or the closest text. */
function find(part: FilePart, wanted: string) {
  const at = wanted ? part.text.indexOf(wanted) : -1
  if (at >= 0) return { start: at, end: at + wanted.length, exact: true }
  const close = closestText(part.text, wanted)
  return close && { start: close.start, end: close.end, exact: false }
}

export default function EditMiss() {
  const [example, setExample] = useState(0)
  const [wanted, setWanted] = useState(EXAMPLES[0].miss.wanted)
  const part: FilePart = PARTS[EXAMPLES[example]!.miss.part]
  const found = useMemo(() => find(part, wanted), [part, wanted])
  const label = 'text-[11.5px] font-semibold tracking-wide text-muted uppercase'
  // The part's lines, each with what of it is in the closest text.
  let at = 0
  const lines = part.text.split('\n').map((text, i) => {
    const [from, to] = [at, at + text.length]
    at = to + 1
    const [a, b] = found ? [Math.max(from, found.start) - from, Math.min(to, found.end) - from] : [0, 0]
    return { n: part.firstLine + i, before: a < b ? text.slice(0, a) : text, marked: a < b ? text.slice(a, b) : '', after: a < b ? text.slice(b) : '' }
  })
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {EXAMPLES.map((e, i) => (
          <button
            key={e.label}
            type="button"
            onClick={() => {
              setExample(i)
              setWanted(e.miss.wanted)
            }}
            aria-pressed={example === i && wanted === e.miss.wanted}
            className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink aria-pressed:border-[var(--c-accent)] aria-pressed:text-ink"
          >
            {e.label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <span className={label}>What the model gave as old_string</span>
        <textarea
          value={wanted}
          onChange={(event) => setWanted(event.target.value)}
          rows={3}
          spellCheck={false}
          aria-label="old_string"
          className="w-full resize-y rounded-lg border border-line bg-panel p-2.5 font-mono text-[12px] text-ink outline-none focus:border-[var(--c-accent)]"
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className={label}>
          <span className="normal-case">{part.file}</span>, from line {part.firstLine}
        </span>
        <div className="max-h-56 overflow-auto rounded-lg border border-line bg-subtle p-2.5 font-mono text-[11.5px] text-ink">
          {lines.map((line) => (
            <div key={line.n} className="flex gap-3">
              <span className="w-6 shrink-0 text-right text-faint select-none">{line.n}</span>
              <span className="min-w-0 break-words whitespace-pre-wrap">
                {line.before}
                {line.marked && (
                  <mark className="rounded-[3px] text-ink" style={{ background: tint(SERIES[3], 30), boxShadow: `inset 0 -2px 0 ${SERIES[3]}` }}>
                    {line.marked}
                  </mark>
                )}
                {line.after}
              </span>
            </div>
          ))}
        </div>
      </div>
      {found?.exact ? (
        <div className="text-[12.5px] text-ink">That is in the file, word for word: the edit goes in.</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className={label}>What it was told then</span>
            <pre className="m-0 flex-1 rounded-lg border border-line p-2.5 font-mono text-[11.5px] break-words whitespace-pre-wrap text-muted">
              old_string was not found in {part.file}. Read the file again and copy the text exactly.
            </pre>
          </div>
          <div className="flex flex-col gap-1">
            <span className={label}>What it is told now</span>
            <pre className="m-0 max-h-72 flex-1 overflow-auto rounded-lg border border-line p-2.5 font-mono text-[11.5px] break-words whitespace-pre-wrap text-ink">
              {answer(part, wanted)}
            </pre>
          </div>
        </div>
      )}
      <Note>
        The closest text is the one with the fewest characters to change, add or leave out, spaces and line breaks aside. Change the text above to see
        what is found, when the edit goes in, and when nothing is close. The files are kids-world&apos;s at d1c37af; here only the lines each edit was
        meant for are searched.
      </Note>
    </div>
  )
}
