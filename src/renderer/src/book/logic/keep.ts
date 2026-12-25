// What a trim leaves of what an agent has read (Context for a long task):
// how long each result stayed in the prompt before the loop put a stub in
// its place, and how much can be read between two cuts.

import type { NextStepTaken, NotesData, RunLane } from '../data'
import { KEEP_UNDER } from './trim'

export interface Stay {
  /** The request whose answer asked for it. */
  asked: number
  tool: string
  /** The file, or the command. */
  label: string
  chars: number
  error: boolean
  /** The first request it was no longer in, as text (null: there to the end). */
  gone: number | null
}

/**
 * Every result of a lane's turn, and how long it stayed. A trim stubs the
 * oldest results first and leaves short ones alone (trimToolResults in
 * src/main/agent/loop.ts), so the number of results each trim stubbed says
 * which they were.
 */
export function stays(lane: Pick<RunLane, 'requests'>): Stay[] {
  const all: Stay[] = []
  for (const request of lane.requests) {
    let left = request.trimmedBefore
    for (const stay of all) {
      if (!left) break
      if (stay.gone !== null || stay.chars < KEEP_UNDER) continue
      stay.gone = request.n
      left--
    }
    for (const tool of request.tools) {
      all.push({ asked: request.n, tool: tool.name, label: tool.label, chars: tool.chars, error: tool.error, gone: null })
    }
  }
  return all
}

/** The results whose text a request had in its prompt. */
export function inPrompt(all: readonly Stay[], n: number): Stay[] {
  return all.filter((stay) => stay.asked < n && (stay.gone === null || stay.gone > n))
}

export interface FileRow {
  file: string
  stays: Stay[]
}

/** The files a turn read, most often read first, each with its reads in order. */
export function filesRead(all: readonly Stay[]): FileRow[] {
  const rows = new Map<string, Stay[]>()
  for (const stay of all) {
    if (stay.tool !== 'Read' || stay.error) continue
    rows.set(stay.label, [...(rows.get(stay.label) ?? []), stay])
  }
  return [...rows].map(([file, stays]) => ({ file, stays })).sort((a, b) => b.stays.length - a.stays.length || a.stays[0]!.asked - b.stays[0]!.asked)
}

/** The numbered steps an answer's reasoning planned, when it planned any: at least three that name what to make or change. */
export function planIn(reasoning: string): string[] | null {
  const lists = reasoning.split(/\n(?=1\. )/).slice(1)
  for (const list of lists) {
    const steps: string[] = []
    for (const line of list.split('\n')) {
      const step = /^(\d+)\. (.+)$/.exec(line.trim())
      if (step && Number(step[1]) === steps.length + 1) steps.push(step[2]!)
      else if (steps.length && line.trim()) break
    }
    if (steps.filter((step) => /^(create|make|add|write|register|update|wire)\b/i.test(step)).length >= 3) return steps
  }
  return null
}

export interface Cut {
  /** The prompt, in tokens, at which the harness trims or sums up. */
  at: number
  /** What is left right after it: the instructions, any notes, and what was spared. */
  left: number
  /** Tokens one more file takes. */
  file: number
}

/** How many files fit between one cut and the next. Under one, the harness cuts at every step. */
export function filesBetween({ at, left, file }: Cut): number {
  return Math.max(0, (at - left) / file)
}

export type Did = 'read' | 'write' | 'other'

/** What a step did for the task: began to write a file, or looked at the project again. */
export function didNext(step: NextStepTaken): Did {
  const writes = (call: NextStepTaken['calls'][number]) => call.name === 'Write' || call.name === 'Edit' || (call.name === 'Bash' && /(^|\s)(cat|tee)\s*>|<<\s*'?EOF/.test(call.on))
  if (step.calls.some(writes)) return 'write'
  return step.calls.some((call) => ['Read', 'Bash', 'Grep', 'Glob'].includes(call.name)) ? 'read' : 'other'
}

/** The files a step asked to read. */
export const readNext = (step: NextStepTaken): number => step.calls.filter((call) => call.name === 'Read').length

/** The ways the request was sent again, each with its tries and the notes a try was given. */
export const WAYS: ReadonlyArray<{ title: string; tries: (data: NotesData) => NextStepTaken[]; notes: (data: NotesData, at: number) => string | null }> = [
  { title: 'As it was sent, after the trim', tries: (d) => d.asSent, notes: () => null },
  { title: 'With that trim undone', tries: (d) => d.untrimmed, notes: () => null },
  { title: 'With its own plan from request 10', tries: (d) => d.ownPlan, notes: (d) => d.plan },
  { title: 'With notes it wrote before the trim', tries: (d) => d.asked.map((a) => a.next), notes: (d, at) => d.asked[at]!.notes },
  { title: 'As it was sent, and told to start', tries: (d) => d.told.asSent, notes: () => null },
  { title: 'With that trim undone, and told to start', tries: (d) => d.told.untrimmed, notes: () => null },
  { title: 'With its plan, and told to start', tries: (d) => d.told.ownPlan, notes: (d) => d.plan },
  { title: 'With its notes, and told to start', tries: (d) => d.told.asked, notes: (d, at) => d.asked[at]!.notes }
]
