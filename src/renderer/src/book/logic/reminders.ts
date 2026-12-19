// When CTB Code's loop adds a reminder to a turn (addReminders in
// src/main/agent/loop.ts), for a cap and the requests whose calls changed
// a file. The numbers are the loop's own (src/shared/loop-limits.ts).
import { IDLE_REQUESTS, WRAP_UP_LEFT } from '@shared/loop-limits'

export type Reminder = 'idle' | 'wrap-up' | 'summary'

export function remindersFor(cap: number, editsAt: ReadonlySet<number>): Array<Reminder | null> {
  const out: Array<Reminder | null> = []
  let lastEdit = 0
  let nudged = false
  for (let step = 1; step <= cap; step++) {
    const left = cap - step + 1
    let reminder: Reminder | null = null
    if (left === 1) reminder = 'summary'
    else if (left === WRAP_UP_LEFT) reminder = 'wrap-up'
    else if (!nudged && left > WRAP_UP_LEFT && step - 1 - lastEdit >= IDLE_REQUESTS) {
      nudged = true
      reminder = 'idle'
    }
    out.push(reminder)
    if (editsAt.has(step)) lastEdit = step
  }
  return out
}

/** What a request's calls did, the most consequential first. */
export type Kind = 'change' | 'run' | 'read' | 'other'

export function kindOf(tools: ReadonlyArray<{ name: string }>): Kind {
  const names = new Set(tools.map((t) => t.name))
  if (names.has('Edit') || names.has('Write')) return 'change'
  if (names.has('Bash')) return 'run'
  if (names.has('Read') || names.has('Grep') || names.has('Glob')) return 'read'
  return 'other'
}
