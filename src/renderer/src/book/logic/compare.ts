// The five lanes of the fifth scored run (Comparing models): each a model in
// a harness, on one task, with the points that the scorecard gives it.

import { HAIKU_5, ORNITH_5, ORNITH_5_CLAUDE_CODE, QWEN_5, QWEN_5_CLAUDE_CODE, type RunLane } from '../data'
import { left } from './ranking'
import { RUNS } from './scores'

export type Harness = 'loop' | 'claudeCode'

export interface Entry {
  /** As the scorecard calls the lane. */
  name: string
  model: string
  harness: Harness
  lane: RunLane
  came: string
}

/** Out of 100 (null: not scored). */
export function pointsFor({ name }: Entry): { model: number | null; harness: number | null } {
  const { work, carried } = RUNS.find(({ date }) => date === '2026-12-28')!.lanes.find((lane) => lane.name === name)!
  return { model: left(work), harness: left(carried) }
}

export const ENTRIES: readonly Entry[] = [
  { name: 'Claude Code / Haiku 5.5', model: 'Haiku 5.5', harness: 'claudeCode', lane: HAIKU_5, came: 'A game that plays, with a note that often gives the answer away' },
  { name: 'Own server · Qwen4-35B-A3B', model: 'Qwen4-35B-A3B', harness: 'loop', lane: QWEN_5, came: 'A game that plays, and never says whether an answer was right' },
  { name: 'Claude Code harness · Qwen4-35B-A3B', model: 'Qwen4-35B-A3B', harness: 'claudeCode', lane: QWEN_5_CLAUDE_CODE, came: 'Nothing: its server ran out of memory' },
  { name: 'Local · ornith-1.5:9b', model: 'ornith-1.5:9b', harness: 'loop', lane: ORNITH_5, came: '964 lines, and a page that stops at an error as it opens' },
  { name: 'Claude Code harness · local ornith-1.5', model: 'ornith-1.5:9b', harness: 'claudeCode', lane: ORNITH_5_CLAUDE_CODE, came: 'Nothing: it read, and summed up 13 times, until it was stopped' }
]

export const MEASURES = {
  time: { label: 'Time', of: ({ turn }: RunLane) => turn.ms },
  requests: { label: 'Requests', of: ({ turn }: RunLane) => turn.requests },
  calls: { label: 'Tool calls', of: ({ turn }: RunLane) => turn.toolCalls },
  in: { label: 'Tokens in', of: ({ requests }: RunLane) => requests.reduce((sum, r) => sum + (r.prompt ?? 0), 0) },
  out: { label: 'Tokens out', of: ({ turn }: RunLane) => turn.output }
} as const
export type Measure = keyof typeof MEASURES

/** The lanes in groups that have one thing in common, so that what differs within a group is the other. */
export function grouped(same: 'model' | 'harness'): Array<{ same: string; entries: Entry[] }> {
  const groups = new Map<string, Entry[]>()
  for (const entry of ENTRIES) groups.set(entry[same], [...(groups.get(entry[same]) ?? []), entry])
  return [...groups].map(([key, entries]) => ({ same: key, entries }))
}
