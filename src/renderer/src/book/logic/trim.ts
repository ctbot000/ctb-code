// A replay of CTB Code's trimming over a recorded turn (The window and the
// cache). Before each request the loop estimates the conversation at 3.5
// characters a token; past TRIM_AT of the window it turns the oldest bulky
// tool results into stubs until the estimate is under TRIM_TO, never
// touching the last two exchanges (trimToolResults in src/main/agent/loop.ts).
// The model's answers and calls stay as they were recorded: only the rules
// change. Over the recorded run, with the rules it ran under, this gives
// the same trims at the same requests as the run itself.

import { estimate } from './tokens'

export interface Rules {
  /** The window, in tokens. */
  window: number
  /** Trim when the estimate reaches this share of the window… */
  trimAt: number
  /** …down to this share. */
  trimTo: number
  /** The most characters a Read returns. */
  readCap: number
  /** The most characters any other tool returns. */
  resultCap: number
  /** Whether the estimate counts the model's thinking, as CTB Code's did. */
  countThinking: boolean
}

export interface Exchange {
  /** Characters of the answer: its thinking, its words and its calls. */
  thinking: number
  text: number
  calls: number
  /** Each result's tool and length in characters, as recorded. */
  results: ReadonlyArray<{ name: string; chars: number }>
}

export interface Replayed {
  n: number
  /** Results stubbed just before this request. */
  trimmed: number
  /** The loop's estimate of the prompt, after any trim. */
  estimate: number
  /** Characters actually sent: everything but the thinking. */
  sent: number
}

/** The run's stubs: "[Earlier output of Grep removed to save context (2960 characters). …]". */
export const STUB_CHARS = 96
/** Results shorter than this are never stubbed. */
export const KEEP_UNDER = 400

export function replay(fixed: number, task: number, exchanges: readonly Exchange[], rules: Rules): Replayed[] {
  interface Held {
    thinking: number
    text: number
    calls: number
    results: Array<{ chars: number; stubbed: boolean }>
  }
  const history: Held[] = []
  const chars = (thinking: boolean) =>
    history.reduce((sum, h) => sum + (thinking ? h.thinking : 0) + h.text + h.calls + h.results.reduce((s, r) => s + r.chars, 0), task)
  const out: Replayed[] = []
  for (let i = 0; i < exchanges.length; i++) {
    let total = fixed + estimate(chars(rules.countThinking))
    let trimmed = 0
    if (total >= rules.window * rules.trimAt) {
      for (let x = 0; x < history.length - 2 && total > rules.window * rules.trimTo; x++) {
        for (const result of history[x]!.results) {
          if (total <= rules.window * rules.trimTo) break
          if (result.stubbed || result.chars < KEEP_UNDER) continue
          total -= estimate(result.chars) - estimate(STUB_CHARS)
          result.chars = STUB_CHARS
          result.stubbed = true
          trimmed++
        }
      }
    }
    out.push({ n: i + 1, trimmed, estimate: fixed + estimate(chars(rules.countThinking)), sent: chars(false) })
    const exchange = exchanges[i]!
    history.push({
      thinking: exchange.thinking,
      text: exchange.text,
      calls: exchange.calls,
      results: exchange.results.map((r) => ({ chars: Math.min(r.chars, r.name === 'Read' ? rules.readCap : rules.resultCap), stubbed: false }))
    })
  }
  return out
}

/** prompt ≈ base + sent / perToken, fitted by least squares. */
export interface Fit {
  base: number
  perToken: number
  /** Mean and largest error over the points fitted, as shares. */
  meanError: number
  maxError: number
}

export function fitPrompt(points: ReadonlyArray<{ sent: number; prompt: number }>): Fit {
  const n = points.length
  const mx = points.reduce((s, p) => s + p.sent, 0) / n
  const my = points.reduce((s, p) => s + p.prompt, 0) / n
  const slope =
    points.reduce((s, p) => s + (p.sent - mx) * (p.prompt - my), 0) / points.reduce((s, p) => s + (p.sent - mx) ** 2, 0)
  const base = my - slope * mx
  const errors = points.map((p) => Math.abs(p.prompt - (base + slope * p.sent)) / p.prompt)
  return { base, perToken: 1 / slope, meanError: errors.reduce((a, b) => a + b, 0) / n, maxError: Math.max(...errors) }
}

export interface Costed extends Replayed {
  /** Tokens the server counts in the prompt. */
  prompt: number
  /** …of which it could reuse… */
  cached: number
  /** …and had to read. */
  read: number
}

/**
 * What the server reads for each request. With no trim it reuses the
 * request before but its last few tokens (`carry`); after a trim it can go
 * back only to its restore point, the end of the turn's first prompt.
 */
export function cost(replayed: readonly Replayed[], fit: Fit, restore: number, carry: number): Costed[] {
  let previous = 0
  return replayed.map((step, i) => {
    const prompt = Math.round(fit.base + step.sent / fit.perToken)
    const cached = i === 0 ? 0 : step.trimmed ? Math.min(restore, prompt) : Math.max(0, Math.min(previous - carry, prompt))
    previous = prompt
    return { ...step, prompt, cached, read: prompt - cached }
  })
}
