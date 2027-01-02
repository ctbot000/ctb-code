import { WritingSpeed, type Judged, type SlowRule, type Timed } from '@shared/writing-speed'
import type { RunRequest } from '../data'

// Two lanes on one computer, answer by answer: how fast it wrote each, and when
// the app's own rule for a slow computer (src/shared/writing-speed.ts), or its
// first one, would say so. How fast it read the prompt tells whether the rule is right: that does not
// depend on what the model writes.

export interface Answer extends Judged {
  /** Its place in the figure, both lanes counted through. */
  at: number
  lane: number
  n: number
  tokens: number
  /** How fast the prompt before it was read, in tokens a second (null: not recorded, or too little of it was new). */
  read: number | null
}

/** Fewer new tokens than this are read so quickly that the rest of the request sets the time. */
const READ_AT_LEAST = 500
/** This computer read 111 to 147 tokens a second when it was well, and 29 to 46 when it was not. */
const SLOW_READ = 80

export function judgeAnswers(lanes: RunRequest[][], rule: SlowRule): Answer[] {
  const usual: Timed[] = []
  const answers: Answer[] = []
  for (const [lane, requests] of lanes.entries()) {
    const speed = new WritingSpeed(usual, rule)
    for (const r of requests) {
      const judged = r.output && r.ms ? speed.judge(r.output, r.ms - (r.firstTokenMs ?? 0)) : null
      if (judged) answers.push({ ...judged, at: answers.length + 1, lane, n: r.n, tokens: r.output!, read: readSpeed(r) })
    }
  }
  return answers
}

function readSpeed(r: RunRequest): number | null {
  const ms = r.firstTokenMs ?? (r.fullMs && r.ms ? r.fullMs - r.ms : 0)
  const fresh = r.prompt == null || r.cached == null ? 0 : r.prompt - r.cached
  return ms > 0 && fresh >= READ_AT_LEAST ? (fresh / ms) * 1000 : null
}

/** The usual speed as CTB Code had it until the ninth run: the middle one of the speeds, whether an answer was short or long. */
export function middleOne(answers: Timed[]): number {
  const speeds = answers.map(([tokens, ms]) => (tokens / ms) * 1000).sort((a, b) => a - b)
  const half = speeds.length >> 1
  return speeds.length % 2 ? speeds[half]! : (speeds[half - 1]! + speeds[half]!) / 2
}

/** Whether the computer itself was slow, by how fast it read. */
export const readSlowly = ({ read }: Pick<Answer, 'read'>): boolean => read !== null && read < SLOW_READ
