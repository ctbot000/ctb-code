// What one long result does to a turn (What fills the window). On 2026-12-30
// two lanes opened the project's test page, whose text names every test. The
// requests are drawn as they were recorded. Only the one that got that text is
// worked out again, for a text of another length: what it costs, or how long
// the model reads before it answers.

import { costOf, emptyUsage, LIST_PRICES } from '@shared/models'
import type { Usage } from '@shared/types'
import { HAIKU_8, MUSE_8, type RunLane } from '../data'

/** The page's text, as a lane got it. */
export interface PageText {
  /** The first request with the text in its prompt. */
  request: number
  chars: number
  /** What it added to the prompt, by the model's own count. */
  tokens: number
}

function pageText({ requests }: RunLane): PageText {
  const asked = requests.findIndex(({ tools }) => tools.some(({ name, chars }) => name === 'OpenPage' && chars > 10_000))
  const [before, after] = [requests[asked]!, requests[asked + 1]!]
  return { request: after.n, chars: before.tools[0]!.chars, tokens: after.prompt! - before.prompt! - before.output! }
}

export const HAIKU_PAGE = pageText(HAIKU_8)
export const MUSE_PAGE = pageText(MUSE_8)

/** How many tokens fewer the prompt of a request has, when the page's text is cut to so many characters. */
const saved = (page: PageText, n: number, chars: number) => (n < page.request ? 0 : page.tokens * (1 - Math.min(chars, page.chars) / page.chars))

/** What a request costs, in US dollars: each part at the usual price, and what a prompt over the limit adds to that. */
export interface Priced {
  n: number
  prompt: number
  cached: number
  fresh: number
  answer: number
  long: number
  total: number
}

export const HAIKU_PRICE = LIST_PRICES['claude-haiku-5-5']!
/** Claude Code writes all of a prompt to the cache but its last two tokens. */
const NOT_CACHED = 2

export function pricesWith(chars: number): Priced[] {
  return HAIKU_8.requests.map((request, i) => {
    const prompt = request.prompt! - saved(HAIKU_PAGE, request.n, chars)
    const read = i ? HAIKU_8.requests[i - 1]!.prompt! - NOT_CACHED : 0
    const written = prompt - read - NOT_CACHED
    const [cached, fresh, answer] = [
      { cacheReadTokens: read },
      { inputTokens: NOT_CACHED, cacheWriteTokens: written, cacheWrite1hTokens: written },
      { outputTokens: request.output! }
    ].map((part: Partial<Usage>) => costOf({ ...HAIKU_PRICE, longPrompt: undefined }, { ...emptyUsage(), ...part })) as [number, number, number]
    const usual = cached + fresh + answer
    const { over, times } = HAIKU_PRICE.longPrompt!
    const total = usual * (prompt > over ? times : 1)
    return { n: request.n, prompt, cached, fresh, answer, long: total - usual, total }
  })
}

/** How long a request took, in milliseconds: until its first token, which is mostly reading, and then writing. */
export interface Waited {
  n: number
  prompt: number
  reading: number
  writing: number
}

export function waitsWith(chars: number): Waited[] {
  return MUSE_8.requests.map(({ n, prompt, ms, firstTokenMs }) => {
    const fewer = saved(MUSE_PAGE, n, chars)
    const reading = firstTokenMs! * (n === MUSE_PAGE.request ? 1 - fewer / MUSE_PAGE.tokens : 1)
    return { n, prompt: prompt! - fewer, reading, writing: ms! - firstTokenMs! }
  })
}
