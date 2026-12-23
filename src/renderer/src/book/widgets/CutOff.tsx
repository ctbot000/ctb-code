import { Scissors } from 'lucide-react'
import { useState } from 'react'
import { CUT_OFF, type CutOffRequest, type CutOffTurn } from '../data'
import { ChartOrTable, DataTable, fmt, Legend, Note, SERIES, tint } from '../kit'

// One task whose file is too long for one answer, three times: as CTB Code
// was, with the cut-off call recognised, and with better advice after it.
// Each request is as wide as it took, colored by what came of it, with the
// lines the file had by then.

const KINDS: Record<CutOffRequest['kind'], { color: string; label: string }> = {
  cut: { color: 'var(--c-bad)', label: 'Cut off' },
  change: { color: SERIES[3], label: 'Changed the file' },
  other: { color: SERIES.other, label: 'Something else' }
}

const time = (turn: CutOffTurn) => turn.requests.reduce((sum, r) => sum + r.ms, 0)

export default function CutOff() {
  const [picked, setPicked] = useState({ turn: CUT_OFF.turns.length - 1, n: CUT_OFF.turns.at(-1)!.requests.find((r) => r.kind === 'cut')!.n })
  const turn = CUT_OFF.turns[picked.turn]!
  const request = turn.requests[picked.n - 1]!
  const longest = Math.max(...CUT_OFF.turns.map(time))
  return (
    <div className="flex flex-col gap-3">
      <ChartOrTable
        label="The three turns"
        legend={<Legend items={Object.values(KINDS)} />}
        chart={
          <div className="flex flex-col gap-3">
            {CUT_OFF.turns.map((t, i) => (
              <div key={t.title}>
                <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-[12px]">
                  <span className="font-medium text-ink">{t.title}</span>
                  <span className="text-muted">{t.end}</span>
                </div>
                <div className="flex h-8 gap-[2px]" style={{ width: `${(time(t) / longest) * 100}%` }}>
                  {t.requests.map((r) => {
                    const on = picked.turn === i && picked.n === r.n
                    const pick = () => setPicked({ turn: i, n: r.n })
                    return (
                      <button
                        key={r.n}
                        type="button"
                        onMouseEnter={pick}
                        onFocus={pick}
                        onClick={pick}
                        aria-pressed={on}
                        aria-label={`${t.title}, request ${r.n}: ${KINDS[r.kind].label.toLowerCase()}, ${r.lines} lines so far`}
                        className="flex min-w-[3px] items-center justify-center overflow-hidden text-[11.5px] font-medium whitespace-nowrap text-ink tabular-nums first:rounded-l-[4px] last:rounded-r-[4px]"
                        style={{
                          flexGrow: r.ms,
                          flexBasis: 0,
                          background: tint(KINDS[r.kind].color, 32),
                          boxShadow: `inset 0 -3px 0 ${KINDS[r.kind].color}`,
                          outline: on ? '2px solid var(--c-text)' : undefined
                        }}
                      >
                        {r.kind === 'cut' ? <Scissors className="size-3.5 shrink-0" /> : r.kind === 'change' ? r.lines : null}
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
            columns={['Turn', '#', 'Time', 'Result', 'Lines']}
            rows={CUT_OFF.turns.flatMap((t) => t.requests.map((r) => [t.title, r.n, fmt.seconds(r.ms), KINDS[r.kind].label, r.lines || '–']))}
          />
        )}
      />
      <div className="flex h-56 flex-col gap-2 overflow-auto rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]">
        <div className="font-medium text-ink">
          Request {request.n} of {turn.requests.length} · {fmt.seconds(request.ms)}
        </div>
        {request.said && <Part label="It said" text={request.said} />}
        {request.call && <Part label="It called" text={request.call} mono />}
        {request.told && <Part label={request.kind === 'cut' ? 'It was told' : 'It got back'} text={request.told} mono />}
        {request.then && <div className="text-ink">{request.then}</div>}
      </div>
      <Note>{CUT_OFF.note}</Note>
    </div>
  )
}

function Part({ label, text, mono }: { label: string; text: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[11px] text-muted">{label}</div>
      <div className={mono ? 'font-mono text-[11.5px] break-words whitespace-pre-wrap text-ink' : 'text-ink'}>{text}</div>
    </div>
  )
}
