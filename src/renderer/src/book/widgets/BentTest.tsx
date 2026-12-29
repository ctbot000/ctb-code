import clsx from 'clsx'
import { useState } from 'react'
import { byHand, STANDS, TESTED, testLines } from '../logic/carry'
import { Controls, DataTable, Note, Segmented, Stat, Stats } from '../kit'

// A function and its test, as they stood after four requests of Qwen's turn.
// The test says whether the two agree. Whether they are right, it cannot say:
// for that, each sum is worked out by hand beside it.

const mark = (ok: boolean, yes: string, no: string) => <span className={clsx('font-semibold whitespace-nowrap', ok ? 'text-ok' : 'text-bad')}>{ok ? `✓ ${yes}` : `✗ ${no}`}</span>
const PRE = 'm-0 overflow-x-auto rounded-lg border border-line bg-subtle p-2.5 font-mono text-[11.5px] leading-[1.6] text-ink'
const HEADING = 'mb-1 text-[11.5px] font-semibold tracking-wide text-muted uppercase'

export default function BentTest() {
  const [request, setRequest] = useState(String(STANDS[0]!.request))
  const [mine, setMine] = useState<[number, number]>([58, 67])
  const stand = STANDS.find((s) => String(s.request) === request)!
  const tested = TESTED.map(([a, b], i) => ({ a, b, returns: stand.missCarry(a, b), expected: stand.expects[i]!, hand: byHand(a, b).written }))
  const passes = tested.every((t) => t.returns === t.expected)
  const right = tested.every((t) => t.returns === t.hand)
  const [a, b] = mine
  const { columns, written } = byHand(a, b)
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
      className="w-14 rounded-md border border-line bg-panel px-1.5 py-0.5 text-center text-[12px] text-ink tabular-nums outline-none focus:border-[var(--c-accent)]"
    />
  )
  return (
    <div className="flex flex-col gap-4">
      <Controls>
        <Segmented label="After which request" options={STANDS.map((s) => ({ value: String(s.request), label: `${s.request} · ${s.title}` }))} value={request} onChange={setRequest} />
      </Controls>
      <Stats>
        <Stat label="The test" value={mark(passes, 'passes', 'fails')} hint="does it get what it expects?" />
        <Stat label="The function, for the two sums in it" value={mark(right, 'right', 'wrong')} hint="is it what comes out by hand?" />
        <Stat label="The function, for your sum" value={mark(stand.missCarry(a, b) === written, 'right', 'wrong')} />
      </Stats>
      <div className="overflow-x-auto rounded-lg border border-line" aria-live="polite">
        <DataTable
          columns={['Forgetting the carry in', 'By hand', 'Function', 'Test expects']}
          rows={[
            ...tested.map((t) => [
              `${t.a} + ${t.b}`,
              t.hand,
              <span className={t.returns === t.hand ? undefined : 'font-semibold text-bad'}>{t.returns}</span>,
              <span className={t.expected === t.hand ? undefined : 'font-semibold text-bad'}>{t.expected}</span>
            ]),
            [
              <span className="inline-flex items-center gap-1.5">
                {field(0, 'Your first number')} + {field(1, 'Your second number')}
              </span>,
              written,
              <span className={stand.missCarry(a, b) === written ? undefined : 'font-semibold text-bad'}>{stand.missCarry(a, b)}</span>,
              '–'
            ]
          ]}
        />
      </div>
      <div className="text-[12px] text-ink">
        By hand, {a} + {b}: {columns.map((c) => `${c.name} ${c.a} + ${c.b} = ${c.sum}${c.sum === c.write ? '' : `, write ${c.write} and forget the 1`}`).join('; ')}. That makes {written}. The sum is {a + b}.
      </div>
      <div className="flex flex-col gap-3">
        <div className="min-w-0">
          <div className={HEADING}>The function</div>
          <pre className={PRE}>{stand.code}</pre>
        </div>
        <div className="min-w-0">
          <div className={HEADING}>Its test</div>
          <pre className={PRE}>{testLines(stand)}</pre>
        </div>
      </div>
      <Note>Both are Qwen&apos;s own, and the function runs on this page. The Korean words say: the value with the carry forgotten.</Note>
    </div>
  )
}
