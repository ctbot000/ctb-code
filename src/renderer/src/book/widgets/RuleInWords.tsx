import clsx from 'clsx'
import { useState, type ReactNode } from 'react'
import { byRule, RULE, type Digit } from '../logic/rule'
import { DataTable, Note } from '../kit'

// A sum of the reader's, worked out by the rule on the page of Muse's game, and
// by the same rule with its wrong word mended.

const RULES: ReadonlyArray<{ digit: Digit; title: string }> = [
  { digit: 'tens', title: 'As it stands on the page' },
  { digit: 'ones', title: 'With one word changed' }
]

export default function RuleInWords() {
  const [mine, setMine] = useState<[number, number]>([47, 38])
  const [a, b] = mine
  const field = (i: 0 | 1, label: string) => (
    <input
      type="number"
      min={0}
      max={499}
      value={mine[i]}
      aria-label={label}
      onChange={(event) => {
        const n = Math.max(0, Math.min(499, Math.floor(Number(event.target.value)) || 0))
        setMine(i ? [a, n] : [n, b])
      }}
      className="w-16 rounded-md border border-line bg-panel px-1.5 py-0.5 text-center text-[14px] text-ink tabular-nums outline-none focus:border-[var(--c-accent)]"
    />
  )
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-[14px] text-ink">
        <span className="text-[12px] text-muted">Your sum</span>
        {field(0, 'Your first number')} + {field(1, 'Your second number')}
      </div>
      <div className="grid gap-4 md:grid-cols-2" aria-live="polite">
        {RULES.map(({ digit, title }) => (
          <Worked key={digit} a={a} b={b} digit={digit} title={title} />
        ))}
      </div>
      <Note>The rule is Muse&apos;s own, in Korean. The hint in its game says the same. The English is ours.</Note>
    </div>
  )
}

function Worked({ a, b, digit, title }: { a: number; b: number; digit: Digit; title: string }) {
  const { columns, written } = byRule(a, b, digit)
  const right = written === a + b
  const word = (text: ReactNode) => <b className={digit === 'tens' ? 'text-bad' : 'text-ok'}>{text}</b>
  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-line p-3">
      <div className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">{title}</div>
      <div className="text-ink">
        “Add from the ones, and when it goes over 10, write only the {word(digit)} digit and carry 1 to the next place.”
        <div className="mt-1 text-[12px] text-muted" lang="ko">
          {RULE.before}
          {word(RULE.digit[digit])}
          {RULE.after}
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-line">
        <DataTable
          columns={['Column', 'Added up', 'Write', 'Carry']}
          rows={columns.map((c) => [c.name, `${c.a} + ${c.b}${c.carried ? ' + 1' : ''} = ${c.sum}`, <b>{c.write}</b>, c.sum < 10 ? '–' : 1])}
        />
      </div>
      <div className="text-[14px] text-ink">
        {a} + {b} = <b className="tabular-nums">{written}</b>{' '}
        <span className={clsx('text-[12.5px] font-semibold whitespace-nowrap', right ? 'text-ok' : 'text-bad')}>{right ? '✓ right' : `✗ the game wants ${a + b}`}</span>
      </div>
    </div>
  )
}
