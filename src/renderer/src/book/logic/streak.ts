// The daily reward's run of days in a row, and two ways to join a guest's
// to a login's (Checking an agent's work). Days are numbered: 1, 2, 3, …

export interface Daily {
  /** The last day the reward was taken (0: never). */
  day: number
  /** Days in a row up to it. */
  run: number
}

/** The run that a set of days ends with. */
export function dailyOf(days: Iterable<number>): Daily {
  const set = new Set(days)
  if (set.size === 0) return { day: 0, run: 0 }
  const day = Math.max(...set)
  let run = 0
  while (set.has(day - run)) run++
  return { day, run }
}

/** The agent's rule: keep whichever was taken last. */
export function keepNewer(a: Daily, b: Daily): Daily {
  if (!a.day) return b
  if (!b.day) return a
  return b.day >= a.day ? b : a
}

/**
 * The rule that shipped (kids-world's laterDaily): the later day, and the
 * days in a row up to it that either took. A run that reaches the day before
 * the other's began is the same run.
 */
export function joinRuns(a: Daily, b: Daily): Daily {
  if (!b.day) return a
  if (!a.day) return b
  const [early, late] = b.day >= a.day ? [a, b] : [b, a]
  const gap = late.day - early.day
  const run = gap <= late.run ? Math.max(late.run, gap + early.run) : late.run
  return { day: late.day, run }
}

// kids-world's reward (public/js/shared/daily.js): 10 coins, 2 more for
// each day in a row before it up to 5 of them, and 30 more every seventh.
export const DAILY = { base: 10, step: 2, stepDays: 5, bonusEvery: 7, bonus: 30 } as const

/** The reward waiting on `today` after `daily`, or null if today's is taken. */
export function nextReward(daily: Daily, today: number): { run: number; coins: number } | null {
  if (daily.day === today) return null
  const run = daily.day === today - 1 ? daily.run + 1 : 1
  const coins = DAILY.base + DAILY.step * Math.min(run - 1, DAILY.stepDays) + (run % DAILY.bonusEvery === 0 ? DAILY.bonus : 0)
  return { run, coins }
}
