// What a request held, by who wrote it (What fills the window). The trace has
// the requests themselves, in characters; the server counted the tokens of
// each as a whole. The first one of a turn is little more than the
// instructions and the tools, so its count gives what those take in all of
// them. The rest is shared out by characters.

import { ORNITH_5, type RunLane, type RunRequest } from '../data'

export type Part = 'fixed' | 'said' | 'model' | 'results'

export interface Filled {
  n: number
  /** The server's count. */
  prompt: number
  tokens: Record<Part, number>
  /** Characters of your own words in it, and of everything. */
  task: number
  chars: number
  /** Earlier results of which only a note was left. */
  stubs: number
  /** Results that went just before it. */
  trimmed: number
}

export function filled(lane: Pick<RunLane, 'requests'>): Filled[] {
  // The trace of a long turn may begin after its first request. Instructions
  // and tools are much the same text in every lane, so another's count will do.
  const density = charsPerToken(lane.requests[0]) ?? charsPerToken(ORNITH_5.requests[0])!
  return lane.requests.flatMap(({ n, prompt, sent, trimmedBefore }) => {
    if (!sent || !prompt) return []
    const fixed = (sent.system + sent.tools) / density
    const said = sent.task + sent.reminders
    const rest = (prompt - fixed) / (said + sent.model + sent.results)
    return [
      {
        n,
        prompt,
        tokens: { fixed, said: said * rest, model: sent.model * rest, results: sent.results * rest },
        task: sent.task,
        chars: sent.system + sent.tools + said + sent.model + sent.results,
        stubs: sent.stubs,
        trimmed: trimmedBefore
      }
    ]
  })
}

function charsPerToken(first?: RunRequest): number | undefined {
  if (first?.n !== 1 || !first.sent || !first.prompt) return undefined
  return (first.sent.system + first.sent.tools + first.sent.task) / first.prompt
}
