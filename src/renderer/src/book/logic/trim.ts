// A replay of CTB Code's trimming over a recorded turn (The window and the
// cache). Before each request the loop estimates the prompt; past TRIM_AT of
// the window it turns the oldest bulky tool results into stubs until the
// estimate is under TRIM_TO, never touching the newest exchanges
// (trimToolResults in src/main/agent/loop.ts). The model's answers and calls
// stay as they were recorded: only the rules change. The loop can also leave
// out the text of old file writes (trimFileWrites), but none of the runs
// replayed here has written enough for that to matter. Over a recorded run,
// with the rules it ran under, this gives the same trims at the same
// requests as the run itself.

import { maxPromptTokens, MIN_RESULT_CHARS, NOTES_FOR, resultsRoom } from '@shared/loop-limits'
import { PromptSize } from '@shared/prompt-size'
import { CHARS_PER_TOKEN_THEN, estimateThen } from './tokens'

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
  /**
   * How the loop sizes the next prompt: from all the model wrote, its
   * thinking included, at 3.5 characters a token, as in the runs; from only
   * what is sent, at the same 3.5; or from the server's count of the last
   * prompt, as CTB Code does now.
   */
  estimate: 'all' | 'sent' | 'count'
  /** Whether the results of one answer share the room the window has for them. */
  shareRoom: boolean
  /** The newest exchanges a trim leaves alone. */
  spare: number
  /** Whether a trim waits for one more request with everything in it, which asks for notes; and the turn's last request is left whole. */
  notes: boolean
  /** The length of a stub in characters: STUB_CHARS, unless said otherwise. */
  stub?: number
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
/** The most a local lane's answer may take (its profile's maxOutputTokens). */
const MAX_ANSWER = 16384
/** About how long the loop's request for notes is, in characters. */
const ASK_CHARS = 700

/**
 * `fixed` is the system prompt and tool schemas, in tokens of 3.5
 * characters. `count` gives the tokens a server counts for so many
 * characters sent, at request `n`; only the estimate from its counts needs it.
 */
export function replay(fixed: number, task: number, exchanges: readonly Exchange[], rules: Rules, count?: (sent: number, n: number) => number): Replayed[] {
  interface Held {
    thinking: number
    text: number
    calls: number
    results: Array<{ chars: number; stubbed: boolean }>
  }
  const { window, estimate: from, spare, stub = STUB_CHARS } = rules
  const history: Held[] = []
  const chars = (thinking: boolean) =>
    history.reduce((sum, h) => sum + (thinking ? h.thinking : 0) + h.text + h.calls + h.results.reduce((s, r) => s + r.chars, 0), task)

  // As the loop does now: the last count, plus or minus what changed since.
  const size = new PromptSize()
  const fixedChars = fixed * CHARS_PER_TOKEN_THEN
  const estimate = () => (from === 'count' ? size.tokens(fixedChars + chars(false)) : fixed + estimateThen(chars(from === 'all')))
  const tokensIn = (n: number) => (from === 'count' ? n / size.charsPerToken : estimateThen(n))
  /** The characters a trim could free now, if it spared the newest `n` exchanges. */
  const freeable = (n: number) =>
    history.slice(0, history.length - n).reduce((sum, h) => sum + h.results.reduce((s, r) => s + (r.stubbed || r.chars < KEEP_UNDER ? 0 : r.chars - stub), 0), 0)

  const out: Replayed[] = []
  /** Whether the model was asked for notes for the trim that is due. */
  let noted = false
  for (let i = 0; i < exchanges.length; i++) {
    let total = estimate()
    let trimmed = 0
    const due = total >= window * rules.trimAt
    const last = i === exchanges.length - 1
    const wait: boolean = rules.notes && (last || !noted) && tokensIn(freeable(spare)) >= window * NOTES_FOR && total + tokensIn(last ? 0 : ASK_CHARS) <= longestPrompt(window)
    if (due) noted = wait
    if (due && !wait) {
      for (let x = 0; x < history.length - spare && total > window * rules.trimTo; x++) {
        for (const result of history[x]!.results) {
          if (total <= window * rules.trimTo) break
          if (result.stubbed || result.chars < KEEP_UNDER) continue
          total -= tokensIn(result.chars) - tokensIn(stub)
          result.chars = stub
          result.stubbed = true
          trimmed++
        }
      }
    }
    const sent = chars(false)
    out.push({ n: i + 1, trimmed, estimate: estimate(), sent })
    if (from === 'count' && count) size.counted(fixedChars + sent, count(sent, i + 1))

    const exchange = exchanges[i]!
    const held: Held = { thinking: exchange.thinking, text: exchange.text, calls: exchange.calls, results: [] }
    history.push(held)
    let share = Infinity
    if (rules.shareRoom && exchange.results.length) {
      const room = (freed: number) => resultsRoom(window, MAX_ANSWER, size.tokens(fixedChars + chars(false) - freed)) * size.charsPerToken
      // What the next trim can free counts as free, unless the trim is to wait and there is room for a read without it.
      const whole = room(0)
      share = Math.max(MIN_RESULT_CHARS, Math.floor((rules.notes && !noted && whole >= rules.readCap ? whole : room(freeable(spare))) / exchange.results.length))
    }
    held.results = exchange.results.map((r) => ({ chars: Math.min(r.chars, r.name === 'Read' ? rules.readCap : rules.resultCap, share), stubbed: false }))
  }
  return out
}

/** The longest prompt the loop sends now, in tokens. */
export const longestPrompt = (window: number) => maxPromptTokens(window, MAX_ANSWER)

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
