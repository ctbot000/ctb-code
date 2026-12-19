import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { NEXT_TOKEN } from '../data'
import { Button, Controls, fmt, Note, SERIES, showToken, tint } from '../kit'

// A line of code written the greedy way, one token at a time, by the real
// model: at each step, the five likeliest next tokens and the one taken.

export default function TokenWalk() {
  const { prompt, steps } = NEXT_TOKEN.walk
  const [at, setAt] = useState(0)
  const step = steps[at]!
  const top = Math.max(...step.candidates.map((c) => Math.exp(c.logprob)))
  return (
    <div className="flex flex-col gap-3">
      <pre className="m-0 overflow-x-auto rounded-lg border border-line bg-subtle p-2.5 font-mono text-[12.5px] leading-[1.7] whitespace-pre-wrap text-ink">
        <span className="text-muted">{prompt}</span>
        {steps.map((s, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setAt(i)}
            className="rounded-[3px] px-[1px] align-baseline"
            style={{
              background: i < at ? tint(SERIES[1], 14) : i === at ? tint(SERIES[2], 30) : 'transparent',
              color: i > at ? 'transparent' : undefined,
              outline: i === at ? `1.5px solid ${SERIES[2]}` : undefined
            }}
            title={`Step ${i + 1}: ${fmt.pct(Math.exp(s.logprob))}`}
            aria-label={`Step ${i + 1}`}
          >
            {s.token}
          </button>
        ))}
      </pre>
      <Controls>
        <div className="flex gap-2">
          <Button onClick={() => setAt((n) => Math.max(0, n - 1))} disabled={at === 0}>
            <ChevronLeft size={13} />
            Back
          </Button>
          <Button primary onClick={() => setAt((n) => Math.min(steps.length - 1, n + 1))} disabled={at === steps.length - 1}>
            Next token
            <ChevronRight size={13} />
          </Button>
          <Button onClick={() => setAt(0)} title="Start over">
            <RotateCcw size={13} />
          </Button>
        </div>
        <span className="text-[12px] text-muted tabular-nums">
          Step {at + 1} of {steps.length}
        </span>
      </Controls>
      <div className="flex flex-col gap-1" role="img" aria-label={`The five likeliest tokens at step ${at + 1}`}>
        {step.candidates.map((c, i) => {
          const p = Math.exp(c.logprob)
          const taken = c.token === step.token
          return (
            <div key={i} className="grid grid-cols-[6.5rem_1fr_3.5rem] items-center gap-2 text-[12px]">
              <span className={`truncate text-right font-mono ${taken ? 'font-semibold text-ink' : 'text-muted'}`}>{showToken(c.token)}</span>
              <div className="h-[12px] rounded-r-[4px]" style={{ width: `${Math.max((p / top) * 100, 0.5)}%`, background: taken ? SERIES[2] : SERIES.other }} />
              <span className="text-right text-ink tabular-nums">{p < 0.001 ? '<0.1%' : fmt.pct(p)}</span>
            </div>
          )
        })}
      </div>
      <Note>
        Orange is the token taken: always the likeliest, since this walk is greedy. ornith-1.5:9b on Ollama {NEXT_TOKEN.ollama}, captured{' '}
        {NEXT_TOKEN.captured}. Click any written token to see the choice it came from.
      </Note>
    </div>
  )
}
