// The timed round of the game that Claude Haiku 5.5 built on 2027-01-02, by its
// own code, and what comes after its end (Checking an agent's work). Left out is
// what draws the page. test/book-logic.test.ts checks the code against the
// recorded session.

/** How long its challenge takes, in seconds. */
export const ROUND_S = 90
/** What a right answer gives in the stage that it starts with, and two more for each one before it in a row, up to ten. */
const POINTS = 4

/** What its page does when another stage is chosen, word for word. */
export const SET_STAGE = `function setStage(id) {
    if (state.stageId === id) return;
    state.stageId = id;
    state.stageStreak = 0;
    savePrefs();
    newQuestion();
  }`
/** The clock's tick, word for word. */
export const TICK = `function tick() {
    if (state.mode !== 'challenge' || state.phase === 'over') return;
    if (Date.now() >= state.endsAt) return endChallenge();
    renderStats();
  }`

export interface Round {
  /** Milliseconds since the page was opened. */
  now: number
  endsAt: number
  /** Whether its clock still ticks. */
  ticking: boolean
  /** A question waits for an answer, or the round is over. */
  phase: 'answer' | 'over'
  score: number
  inARow: number
  stage: number
}

/** `restart` in its code: a new round. */
export const begin = (now = 0, stage = 0): Round => ({ now, endsAt: now + ROUND_S * 1000, ticking: true, phase: 'answer', score: 0, inARow: 0, stage })

/** Time goes by. Its clock ticks four times a second, so nothing that counts happens between two ticks. */
export function pass(round: Round, seconds: number): Round {
  const now = round.now + seconds * 1000
  const over = round.ticking && round.phase !== 'over' && now >= round.endsAt
  // endChallenge: it stops the clock.
  return over ? { ...round, now, ticking: false, phase: 'over' } : { ...round, now }
}

export function answerRightly(round: Round): Round {
  if (round.phase === 'over') return round
  return { ...round, score: round.score + POINTS + Math.min(round.inARow, 5) * 2, inARow: round.inARow + 1 }
}

/** `setStage`: a new question, and the clock as it was. `mended`: after the end it begins a new round, as the games of the other two lanes do. */
export function otherStage(round: Round, mended: boolean): Round {
  const stage = round.stage + 1
  return mended ? begin(round.now, stage) : { ...round, stage, phase: 'answer' }
}

/** What the page shows as the time that is left, in seconds. */
export const left = ({ phase, endsAt, now }: Round): number => (phase === 'over' ? 0 : Math.max(0, Math.ceil((endsAt - now) / 1000)))
