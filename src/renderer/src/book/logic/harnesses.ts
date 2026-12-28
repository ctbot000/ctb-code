// One model in two harnesses (Context for a long task): what each took its
// time with, on one clock.

import type { RunLane, RunRequest } from '../data'
import { kindOf } from './reminders'

/** `look`: it read, searched, ran or opened something. `words`: an answer without a call. */
export type Did = 'look' | 'write' | 'sum' | 'words'

export interface Span {
  did: Did
  /** Milliseconds from the start of the turn, by the model's own time. */
  from: number
  ms: number
  /** The request, or the one that a summary came before. */
  request: RunRequest
}

/** A turn as one stretch after the other: its requests, and the summaries between them. */
export function spans(lane: Pick<RunLane, 'requests'>): Span[] {
  const all: Span[] = []
  let from = 0
  const add = (did: Did, ms: number, request: RunRequest) => {
    all.push({ did, from, ms, request })
    from += ms
  }
  for (const request of lane.requests) {
    if (request.summary) add('sum', request.summary.ms, request)
    add(didIn(request), request.fullMs ?? request.ms ?? 0, request)
  }
  return all
}

const didIn = ({ tools }: RunRequest): Did => (kindOf(tools) === 'change' ? 'write' : tools.length ? 'look' : 'words')

/** The time that spans of one kind took together. */
export const timeOf = (all: readonly Span[], ...kinds: Did[]): number => all.filter((s) => kinds.includes(s.did)).reduce((sum, s) => sum + s.ms, 0)

/** The span at a moment of the turn; the last one, after its end. */
export function spanAt(all: readonly Span[], ms: number): number {
  const i = all.findIndex((s) => ms < s.from + s.ms)
  return i < 0 ? all.length - 1 : i
}
