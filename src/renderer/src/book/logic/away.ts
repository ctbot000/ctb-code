// Five times on 29 and 30 December 2026 that a computer with a model was gone
// while a lane worked with it, from the recorded sessions
// (test/book-logic.test.ts looks the times up there). Only when the fourth came
// back is from its server: by its own counters, read some hours later. The
// figure WhoWaits draws them.

export interface Absence {
  session: string
  /** The lane's place in it. */
  lane: number
  day: string
  model: string
  /** When the lane lost it (KST). */
  lost: string
  /** When it was still gone. */
  gone: string
  /** When it was there again, at the latest (null: nobody asked any more). */
  back: string | null
}

export const ABSENCES: readonly Absence[] = [
  { session: '2026-12-29-addition-speed-game', lane: 4, day: '29 Dec', model: 'Muse', lost: '10:23:06', gone: '10:30:15', back: '10:31:03' },
  { session: '2026-12-29-addition-speed-game', lane: 4, day: '29 Dec', model: 'Muse', lost: '12:40:07', gone: '12:46:07', back: '12:46:32' },
  { session: '2026-12-29-addition-speed-game', lane: 4, day: '29 Dec', model: 'Muse', lost: '12:57:47', gone: '13:01:01', back: '13:02:06' },
  { session: '2026-12-30-addition-speed-game', lane: 3, day: '30 Dec', model: 'Muse', lost: '01:20:43', gone: '01:24:30', back: '01:24:33' },
  { session: '2026-12-30-addition-speed-game', lane: 2, day: '30 Dec', model: 'Qwen', lost: '01:41:19', gone: '01:48:52', back: null }
]

/** How long each asked on 30 December before it gave up, in seconds. */
export const ASKED = { begin: 8, loop: 56, claudeCode: 453 } as const

const secondOfDay = (time: string) => time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

/** Seconds from when the lane lost it: until when it was gone for sure, and by when it was back. */
export function spanOf({ lost, gone, back }: Absence): { gone: number; back: number | null } {
  const from = secondOfDay(lost)
  return { gone: secondOfDay(gone) - from, back: back === null ? null : secondOfDay(back) - from }
}

export type Outcome = 'goes on' | 'gives up' | 'cannot tell'

/** What becomes of a lane that asks for so many seconds. */
export function outcome(absence: Absence, asks: number): Outcome {
  const { gone, back } = spanOf(absence)
  if (back !== null && asks >= back) return 'goes on'
  return asks <= gone ? 'gives up' : 'cannot tell'
}

/** 56 → 56 s; 453 → 7 min 33 s. */
export function inWords(seconds: number): string {
  const s = Math.round(seconds)
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`
}
