import clsx from 'clsx'
import { useState } from 'react'
import { fits, GAMES, josa, readEnd } from '../logic/particles'
import { DataTable, Note } from '../kit'

// A number of the reader's, the particle that belongs after it, and what three
// games put there. Below, the same for each digit.

const DIGITS = Array.from({ length: 10 }, (_, digit) => digit)
const mark = (ok: boolean) => <span className={clsx('font-semibold', ok ? 'text-ok' : 'text-bad')}>{ok ? '✓' : '✗'}</span>

export default function Particles() {
  const [n, setN] = useState(12)
  const { word, closed } = readEnd(n)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-[14px] text-ink">
        <label className="flex items-center gap-2">
          <span className="text-[12px] text-muted">A number</span>
          <input
            type="number"
            min={0}
            max={999}
            value={n}
            onChange={(event) => setN(Math.max(0, Math.min(999, Math.floor(Number(event.target.value)) || 0)))}
            className="w-20 rounded-md border border-line bg-panel px-1.5 py-0.5 text-center text-[14px] text-ink tabular-nums outline-none focus:border-[var(--c-accent)]"
          />
        </label>
        <span>
          ends in <b lang="ko">{word}</b>, and that in a {closed ? 'consonant' : 'vowel'}
        </span>
      </div>
      <div className="overflow-x-auto rounded-lg border border-line" aria-live="polite">
        <DataTable
          columns={['The game of', 'Its code', 'What it says', 'What is right', '']}
          rows={GAMES.map((game) => [
            game.name,
            <code className="text-[11.5px] whitespace-nowrap">{game.code}</code>,
            <span lang="ko">
              {n}
              {game.fixed}
            </span>,
            <span lang="ko">{josa(n, game.closed, game.open)}</span>,
            mark(fits(n, game))
          ])}
        />
      </div>
      <div className="overflow-x-auto rounded-lg border border-line">
        <DataTable
          columns={['The last digit', ...DIGITS.map(String)]}
          rows={[
            ['is read', ...DIGITS.map((d) => <span lang="ko">{readEnd(d + 10).word}</span>)],
            ...GAMES.map((game) => [
              <span>
                {game.name}: <span lang="ko">{game.fixed.trim()}</span>
              </span>,
              ...DIGITS.map((d) => mark(fits(d + 10, game)))
            ]),
            ['the project’s own helper', ...DIGITS.map(() => mark(true))]
          ]}
        />
      </div>
      <Note>을 and 를 mark what something is done to, and 이에요 and 예요 mean “it is”. 이예요 is a slip: no number goes with it.</Note>
    </div>
  )
}
