// What Ollama does with a chat longer than the window (The window and the
// cache). chatPrompt in server/prompt.go (v0.40.22) renders the messages and
// counts their tokens; while they do not fit, it drops the oldest message
// and tries again. It keeps every system message it drops past, and always
// the newest message. Nothing tells the client: the server logs it at debug
// level only.

import type { RunLane } from '../data'
import { CUTS } from './cuts'
import type { Fit } from './trim'

export type PartKind = 'system' | 'task' | 'answer' | 'result'

export interface Part {
  label: string
  kind: PartKind
  tokens: number
}

/** For each message, whether Ollama keeps it in a window of `window` tokens. */
export function ollamaKeeps(parts: readonly Part[], window: number): boolean[] {
  const last = parts.length - 1
  let first = last
  for (let i = 0; i < last; i++) {
    const system = parts.slice(0, i).filter((p) => p.kind === 'system')
    const total = [...system, ...parts.slice(i)].reduce((sum, p) => sum + p.tokens, 0)
    if (total <= window) {
      first = i
      break
    }
  }
  return parts.map((p, i) => i >= first || p.kind === 'system')
}

/** Each file of the second run's first answer as Read numbers it whole: the four it cut, from kids-world at d1c37af. */
const WHOLE: Record<string, number> = Object.fromEntries(CUTS.filter((c) => c.n === 1).map((c) => [c.file, c.whole]))

/**
 * A lane's second prompt, message by message: the instructions and tool
 * schemas, the task, the first answer (its thinking is not sent back) and
 * that answer's results, each cut to `cap` characters. Tokens are estimated
 * from characters with the fit to the prompts the run measured.
 */
export function secondPrompt(lane: RunLane, fit: Fit, cap: number): Part[] {
  const first = lane.requests[0]!
  const tokens = (chars: number) => chars / fit.perToken
  return [
    { label: 'Instructions and tool schemas', kind: 'system', tokens: fit.base },
    { label: 'The task', kind: 'task', tokens: tokens(lane.task) },
    { label: 'ornith’s answer: the calls', kind: 'answer', tokens: tokens(first.said.text + first.said.calls) },
    ...first.tools.map((t): Part => ({ label: t.label.split('/').pop()!, kind: 'result', tokens: tokens(Math.min(WHOLE[t.label] ?? t.chars, cap)) }))
  ]
}
