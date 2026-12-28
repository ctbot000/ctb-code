// How streamed tokens cross from the main process to the page (How CTB Code
// is built). Each token is an event, a small append to the text on screen.
// The first one starts a timer, and when it runs out, everything that has
// come since goes over as one message, its appends merged by CTB Code's own
// coalesce (queue and flush in src/main/sessions.ts).

import { coalesce } from '@shared/reduce'
import type { LaneEventBody } from '@shared/types'
import type { RunLane } from '../data'

/** The timer in sessions.ts, in milliseconds. */
export const FLUSH_MS = 33

interface Event {
  laneId: string
  seq: number
  from?: number
  body: LaneEventBody
}

export interface Message {
  /** When it is sent, in milliseconds from the first token. */
  at: number
  /** The tokens in it, by their place, counted from 0. */
  first: number
  last: number
  /** What is left of its events once they are merged. */
  events: Event[]
}

/** The messages that `tokens` arriving at `perSecond` make, one timer after the other. Without a wait, each token is a message of its own. */
export function messagesOf(tokens: readonly string[], perSecond: number, wait: number = FLUSH_MS): Message[] {
  const at = (i: number) => (i * 1000) / perSecond
  const messages: Message[] = []
  for (let first = 0; first < tokens.length; ) {
    const sent = at(first) + wait
    let last = first
    while (last + 1 < tokens.length && at(last + 1) < sent) last++
    const events = tokens.slice(first, last + 1).map((text, i): Event => ({ laneId: 'lane', seq: first + i + 1, body: { type: 'item_append', id: 'answer', field: 'text', text } }))
    messages.push({ at: sent, first, last, events: coalesce(events) })
    first = last + 1
  }
  return messages
}

/**
 * How fast a lane's model wrote once it had begun, in tokens a second: the
 * median of its answers of 100 tokens or more. (A server may send a call only
 * when it is whole, and then the little time after its first token says nothing.)
 */
export function writingSpeed({ requests }: Pick<RunLane, 'requests'>): number {
  const speeds = requests.filter((r) => r.ms && r.output! >= 100).map((r) => (r.output! / (r.ms! - (r.firstTokenMs ?? 0))) * 1000)
  return speeds.sort((a, b) => a - b)[Math.floor(speeds.length / 2)]!
}
