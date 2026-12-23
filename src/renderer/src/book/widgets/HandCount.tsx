import { Check, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { ORNITH_3 } from '../data'
import { handCounts } from '../logic/thinking'
import { Button, DataTable, Note } from '../kit'

// ornith counted its list by hand, group by group, twice. Here the reader
// counts a group, and sees both counts and the real one.

const tallies = handCounts(ORNITH_3.requests[1]!.reasoning)
const total = (of: (t: (typeof tallies)[number]) => number) => tallies.reduce((sum, t) => sum + of(t), 0)

export default function HandCount() {
  const [group, setGroup] = useState(tallies.findIndex((t) => t.group === 'Nature'))
  const [guess, setGuess] = useState('')
  const [checked, setChecked] = useState<{ said: number; seconds: number } | null>(null)
  const since = useRef(0)
  const tally = tallies[group]!
  const pick = (i: number) => {
    setGroup(i)
    setGuess('')
    setChecked(null)
    since.current = 0
  }
  const check = () => {
    if (guess.trim()) setChecked({ said: Number(guess), seconds: since.current ? (performance.now() - since.current) / 1000 : 0 })
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {tallies.map((t, i) => (
          <button
            key={t.group}
            type="button"
            onClick={() => pick(i)}
            aria-pressed={i === group}
            className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink aria-pressed:border-[var(--c-accent)] aria-pressed:text-ink"
          >
            {t.group}
          </button>
        ))}
      </div>
      <div
        className="rounded-lg border border-line bg-subtle px-3 py-2 text-[12.5px] text-ink"
        onMouseEnter={() => (since.current ||= performance.now())}
        onTouchStart={() => (since.current ||= performance.now())}
      >
        {tally.words.join(', ')}
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          check()
        }}
      >
        <label className="text-[12.5px] text-ink" htmlFor="hand-count">
          How many words?
        </label>
        <input
          id="hand-count"
          inputMode="numeric"
          value={guess}
          onFocus={() => (since.current ||= performance.now())}
          onChange={(event) => {
            setGuess(event.target.value.replace(/\D/g, ''))
            setChecked(null)
          }}
          className="w-20 rounded-lg border border-line bg-panel px-2.5 py-1 text-[13px] text-ink tabular-nums outline-none focus:border-[var(--c-accent)]"
        />
        <Button primary onClick={check} disabled={!guess}>
          Check
        </Button>
        {checked && (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink">
            {checked.said === tally.words.length ? (
              <Check className="size-4 text-[var(--c-ok)]" aria-hidden />
            ) : (
              <X className="size-4 text-[var(--c-bad)]" aria-hidden />
            )}
            {checked.said === tally.words.length ? 'Right' : `There are ${tally.words.length}`}
            {checked.seconds >= 1 && `, in ${Math.round(checked.seconds)} s`}. ornith said {tally.first}
            {tally.second === tally.first ? '.' : `, then ${tally.second}.`}
          </span>
        )}
      </form>
      <div className="overflow-auto rounded-lg border border-line">
        <DataTable
          columns={['Group', 'ornith’s first count', 'Its second', 'Really there']}
          rows={[
            ...tallies.map((t, i) => {
              const hidden = i === group && !checked
              return [t.group, hidden ? '?' : <Counted key="1" said={t.first} real={t.words.length} />, hidden ? '?' : <Counted key="2" said={t.second} real={t.words.length} />, hidden ? '?' : t.words.length]
            }),
            ['All', <Counted key="1" said={total((t) => t.first)} real={total((t) => t.words.length)} />, <Counted key="2" said={total((t) => t.second)} real={total((t) => t.words.length)} />, total((t) => t.words.length)]
          ]}
        />
      </div>
      <Note>
        Both counts are in the thinking of request 2, and took 2,248 tokens and more than two minutes. The list was numbered up to 200, and an earlier
        check had found “200 unique words”.
      </Note>
    </div>
  )
}

function Counted({ said, real }: { said: number; real: number }) {
  return said === real ? (
    <>{said}</>
  ) : (
    <span className="inline-flex items-center gap-1 font-medium text-[var(--c-bad)]">
      <X className="size-3.5" aria-label="wrong" />
      {said}
    </span>
  )
}
