import clsx from 'clsx'
import { useState } from 'react'
import { answerRightly, begin, left, otherStage, pass, ROUND_S, type Round } from '../logic/round'
import { Button, Controls, Note, Segmented, Stat, Stats } from '../kit'

// The timed round of Haiku's game, by its own code, with a clock that the
// reader moves: a second at a time, as far as the models looked, or to the end
// and beyond.

interface Step {
  did: string
  saw: string
}

const say = (round: Round) =>
  round.phase === 'over' ? `“Time is up”, ${round.score} points` : `a question, ${left(round)} s left, ${round.score} points`

export default function EndlessRound() {
  const [mended, setMended] = useState(false)
  const [round, setRound] = useState(() => begin())
  const [steps, setSteps] = useState<Step[]>([])
  const act = (did: string, next: Round) => {
    setRound(next)
    setSteps((before) => [...before, { did, saw: say(next) }].slice(-6))
  }
  const anew = () => {
    setRound(begin())
    setSteps([])
  }
  const over = round.phase === 'over'
  const endless = !over && !round.ticking
  return (
    <div className="flex flex-col gap-4">
      <Controls>
        <Segmented
          label="The game's code"
          options={[
            { value: 'as-is', label: 'As Haiku wrote it' },
            { value: 'mended', label: 'A new stage begins a new round' }
          ]}
          value={mended ? 'mended' : 'as-is'}
          onChange={(value) => {
            setMended(value === 'mended')
            anew()
          }}
        />
      </Controls>
      <div className="flex flex-col items-center gap-3 rounded-lg border border-line bg-subtle px-3 py-4" aria-live="polite">
        <Stats>
          <Stat label="Points" value={round.score} />
          <Stat label="Time left" value={<span className={clsx(endless && 'text-bad')}>{left(round)} s</span>} />
        </Stats>
        <div className={clsx('text-[15px] font-semibold', over ? 'text-ok' : 'text-ink')}>{over ? `Time is up! ${round.score} points` : `Stage ${(round.stage % 6) + 1}: a question waits`}</div>
        <div className="min-h-5 text-[12.5px] text-bad">{endless && 'The clock is off. This round has no end, and no result.'}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => act('A right answer', answerRightly(round))} disabled={over}>
          Answer rightly
        </Button>
        <Button onClick={() => act('A second goes by', pass(round, 1))}>A second goes by</Button>
        <Button primary onClick={() => act(`${ROUND_S} seconds go by`, pass(round, ROUND_S))}>
          {ROUND_S} seconds go by
        </Button>
        <Button onClick={() => act('Another stage', otherStage(round, mended))}>Another stage</Button>
        <Button onClick={anew}>Start over</Button>
      </div>
      <ol className="m-0 flex min-h-32 list-none flex-col gap-1 p-0 text-[12.5px]">
        {steps.map(({ did, saw }, i) => (
          <li key={i} className="m-0 flex flex-wrap gap-x-2 p-0">
            <span className="text-muted">{did}:</span>
            <span className="text-ink">{saw}</span>
          </li>
        ))}
      </ol>
      <Note>The rules are those of the code that Haiku wrote. The scripts of all three models looked at the first second, and went no further.</Note>
    </div>
  )
}
