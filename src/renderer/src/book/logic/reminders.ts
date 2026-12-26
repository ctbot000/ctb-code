// When CTB Code's loop adds a reminder to a turn (addReminders in
// src/main/agent/loop.ts), for a cap and the requests whose calls changed
// a file. The numbers are the loop's own (src/shared/loop-limits.ts).
import { IDLE_AGAIN, IDLE_REQUESTS, WRAP_UP_LEFT } from '@shared/loop-limits'

export interface Reminder {
  kind: 'idle' | 'wrap-up' | 'summary'
  /** Whether nothing is written yet: the loop then asks for something else. */
  nothing: boolean
}

export function remindersFor(cap: number, editsAt: ReadonlySet<number>): Array<Reminder | null> {
  const out: Array<Reminder | null> = []
  let lastEdit = 0
  let nudged = 0
  for (let step = 1; step <= cap; step++) {
    const left = cap - step + 1
    const nothing = lastEdit === 0
    let kind: Reminder['kind'] | null = null
    if (left === 1) kind = 'summary'
    else if (left === WRAP_UP_LEFT) kind = 'wrap-up'
    else if (left > WRAP_UP_LEFT && step - 1 - lastEdit >= IDLE_REQUESTS && (!nudged || (nothing && step - nudged >= IDLE_AGAIN))) {
      nudged = step
      kind = 'idle'
    }
    out.push(kind && { kind, nothing })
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
