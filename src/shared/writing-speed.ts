// How fast a model on a server of your own writes, and whether that has become
// slow. A computer can lose most of its speed while it works: from heat, on
// battery, or to something else that needs it. In the sixth scored run one went
// from 26 tokens a second to 6, and its lane looked as if it hung. It is in this
// folder so that the book's figure runs the same code.

/** Shorter answers, and those that a server sends in one piece, say nothing about speed. */
const TOKENS_AT_LEAST = 50
const MS_AT_LEAST = 1000
/**
 * The usual speed is that of the last eight answers that were not slow, once
 * there are three: all of their tokens, over all of their time. It was the
 * middle one of their speeds, and in the ninth run that came from three short
 * answers, which had mostly copied. Two long ones after them looked slow.
 */
const REMEMBERED = 8
const ENOUGH = 3

/** An answer: its tokens, and the milliseconds from the first of them to the last. */
export type Timed = readonly [tokens: number, ms: number]

/** Tokens a second. */
const speedOf = (answers: Timed[]): number => (answers.reduce((sum, [tokens]) => sum + tokens, 0) / answers.reduce((sum, [, ms]) => sum + ms, 0)) * 1000

/**
 * Slow is under two fifths of the usual speed, twice in a row. On a computer
 * that is well, a model that guesses ahead writes a thought half as fast as
 * code. No answer in the recorded lanes there came below half of the usual.
 */
export const SLOW: SlowRule = { share: 0.4, inARow: 2, usual: speedOf }

export interface SlowRule {
  /** Of the usual speed. */
  share: number
  inARow: number
  /** What the usual speed is, by the last answers that were not slow. */
  usual: (answers: Timed[]) => number
}

/** One answer, against the usual speed before it. */
export interface Judged {
  /** Tokens a second. */
  speed: number
  /** Null as long as there are too few to know it. */
  usual: number | null
  slow: boolean
  /** The slow answer that makes it worth saying so. */
  warn: boolean
}

/** What one lane sees of a speed that it shares with every lane on the same model. */
export class WritingSpeed {
  private slow = 0

  constructor(
    private readonly usual: Timed[] = [],
    private readonly rule: SlowRule = SLOW
  ) {}

  /** Notes an answer, and the time from its first token to its last. Null when that says nothing about speed. */
  judge(tokens: number, ms: number): Judged | null {
    if (tokens < TOKENS_AT_LEAST || ms < MS_AT_LEAST) return null
    const speed = speedOf([[tokens, ms]])
    const usual = this.usual.length < ENOUGH ? null : this.rule.usual(this.usual)
    const slow = usual !== null && speed < usual * this.rule.share
    if (slow) return { speed, usual, slow, warn: ++this.slow === this.rule.inARow }
    this.slow = 0
    this.usual.push([tokens, ms])
    if (this.usual.length > REMEMBERED) this.usual.shift()
    return { speed, usual, slow, warn: false }
  }

  /** What to say after an answer, once the model has become slow. */
  add(tokens: number, ms: number): string | null {
    const now = this.judge(tokens, ms)
    if (!now?.warn) return null
    return (
      `The model has become slow: it now writes about ${Math.round(now.speed)} tokens a second, and wrote about ${Math.round(now.usual!)} before. ` +
      'Look at the computer it runs on. It may be hot, saving power, short of memory, or busy with something else. This lane goes on, but takes that much longer.'
    )
  }
}
