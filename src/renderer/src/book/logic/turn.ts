// A turn as it went between you, the agent, the model and the computer
// (What a coding agent is), and where its time went (The agent loop).

import type { RunLane, RunRequest } from '../data'

/** You ask, the agent sends, the model answers, the agent runs what the answer asked for, and in the end it tells you. */
export type Act = 'ask' | 'send' | 'answer' | 'run' | 'tell'

export interface Exchange {
  act: Act
  request: RunRequest
}

type Requests = Pick<RunLane, 'requests'>

/** A finished turn, one exchange after the other. */
export function exchanges({ requests }: Requests): Exchange[] {
  return [
    { act: 'ask', request: requests[0]! },
    ...requests.flatMap((request): Exchange[] => [{ act: 'send', request }, { act: 'answer', request }, ...(request.tools.length ? [{ act: 'run' as const, request }] : [])]),
    { act: 'tell', request: requests.at(-1)! }
  ]
}

export interface Done {
  /** By the model: tokens it was sent, and tokens it wrote. */
  read: number
  written: number
  /** By the agent: requests it sent, and calls it ran. */
  requests: number
  calls: number
}

/** What the model and the agent had each done by the end of exchange `at`. */
export function doneBy(all: readonly Exchange[], at: number): Done {
  const done: Done = { read: 0, written: 0, requests: 0, calls: 0 }
  for (const { act, request } of all.slice(0, at + 1)) {
    if (act === 'send') {
      done.requests++
      done.read += request.prompt ?? 0
    } else if (act === 'answer') done.written += request.output ?? 0
    else if (act === 'run') done.calls += request.tools.length
  }
  return done
}

/** What a request's tools took, one after the other. Those that only read run side by side, so it may have been less. */
export const toolMs = (request: RunRequest): number => request.tools.reduce((sum, tool) => sum + (tool.ms ?? 0), 0)

/** Where a turn's time went, in milliseconds: the model's answers, the tools, and what is left for the loop itself. */
export function whoseTime(lane: Pick<RunLane, 'requests' | 'turn'>): { model: number; tools: number; loop: number } {
  const model = lane.requests.reduce((sum, request) => sum + (request.ms ?? 0), 0)
  const tools = lane.requests.reduce((sum, request) => sum + toolMs(request), 0)
  return { model, tools, loop: Math.max(0, lane.turn.ms - model - tools) }
}
