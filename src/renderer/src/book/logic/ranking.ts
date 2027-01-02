// From what each lane lost points for (scores.ts) to its score, its place in
// a run, and the standing of a model in a harness over many runs.

import { HARNESS_POINTS, MODEL_POINTS, type HarnessFault, type ModelFault, type ScoredLane, type ScoredRun } from './scores'

const POINTS: Record<string, number> = { ...MODEL_POINTS, ...HARNESS_POINTS }

/** The points that a fault takes. */
export const pointsOf = ([kind]: ModelFault | HarnessFault): number => POINTS[kind]!

/** What the faults leave of 100. Null where nothing was scored. */
export const left = (faults: ReadonlyArray<ModelFault | HarnessFault> | null): number | null =>
  faults && Math.max(0, 100 - faults.reduce((sum, fault) => sum + pointsOf(fault), 0))

export interface Placed {
  lane: ScoredLane
  model: number | null
  harness: number | null
  /** Out of 100, the work counted twice and the harness once. Work that never came counts 0. Null: the lane has no place. */
  score: number | null
  place: number | null
}

const scoreOf = (model: number | null, harness: number | null) => (harness === null ? null : ((model ?? 0) * 2 + harness) / 3)

/** The lanes of a run, the best first. What is the same in score goes by the work, then by the time, then by the cost. */
export function ranked(run: ScoredRun): Placed[] {
  const lanes = run.lanes.map((lane) => {
    const [model, harness] = [left(lane.work), left(lane.carried)]
    return { lane, model, harness, score: scoreOf(model, harness) }
  })
  const better = (a: (typeof lanes)[number], b: (typeof lanes)[number]) =>
    (b.score ?? -1) - (a.score ?? -1) || (b.model ?? 0) - (a.model ?? 0) || (a.lane.ms ?? 0) - (b.lane.ms ?? 0) || a.lane.usd - b.lane.usd
  return lanes.sort(better).map((lane, i) => ({ ...lane, place: lane.score === null ? null : i + 1 }))
}

/**
 * How often a lane stays ahead of another when somebody else judges the faults of both: half of them as they stand
 * here, and the others one step milder or one step harsher, which is half the points or twice as many. The same score
 * counts as half a time. From 0 to 1.
 */
export function staysAhead(lane: ScoredLane, of: ScoredLane): number {
  const others = scores(of)
  let chance = 0
  for (const [score, part] of scores(lane)) for (const [other, share] of others) chance += part * share * (score > other ? 1 : score === other ? 0.5 : 0)
  return chance
}

/** Three times the scores that a lane could get like that, each with its chance. */
function scores({ work, carried }: ScoredLane): Map<number, number> {
  const all = new Map<number, number>()
  for (const [model, part] of work ? judgedAgain(work) : [[0, 1] as const]) {
    for (const [harness, share] of judgedAgain(carried ?? [])) {
      const score = model * 2 + harness
      all.set(score, (all.get(score) ?? 0) + part * share)
    }
  }
  return all
}

function judgedAgain(faults: ReadonlyArray<ModelFault | HarnessFault>): Map<number, number> {
  let all = new Map([[100, 1]])
  for (const fault of faults) {
    const points = pointsOf(fault)
    // That nothing was written, or that the run broke, is no matter of judgment.
    const again = points === 100 ? [[1, 1]] : [[0.5, 0.25], [1, 0.5], [2, 0.25]]
    const next = new Map<number, number>()
    for (const [from, chance] of all) {
      for (const [times, share] of again) {
        const to = Math.max(0, from - points * times!)
        next.set(to, (next.get(to) ?? 0) + chance * share!)
      }
    }
    all = next
  }
  return all
}

/** Whether a lane left something that can be used. */
export const usable = ({ work }: ScoredLane): boolean => !!work && !work.some(([kind]) => kind === 'nothing to use' || kind === 'nothing written')

export interface Standing {
  model: string
  harness: ScoredLane['harness']
  /** Null after a single race, which says what happened, and not yet who is better. */
  place: number | null
  /** Averages over its races. In those of the work, a lane that never got to show any counts 0. */
  work: number
  carried: number
  score: number
  usable: number
  /** Its lanes that have a place, newest first, each with the run it was in. */
  races: Array<Placed & { run: ScoredRun }>
}

/** Every model in its harness over these runs, by the average of its scores. Those with a single race come last. */
export function standings(runs: readonly ScoredRun[]): Standing[] {
  const pairs = new Map<string, Standing['races']>()
  for (const run of runs) {
    for (const lane of ranked(run)) {
      if (lane.place === null) continue
      const pair = `${lane.lane.model}\n${lane.lane.harness}`
      pairs.set(pair, [...(pairs.get(pair) ?? []), { ...lane, run }])
    }
  }
  const total = (races: Standing['races'], of: 'model' | 'harness') => races.reduce((sum, race) => sum + (race[of] ?? 0), 0)
  return [...pairs.values()]
    .map((races) => ({
      model: races[0]!.lane.model,
      harness: races[0]!.lane.harness,
      work: total(races, 'model') / races.length,
      carried: total(races, 'harness') / races.length,
      // From the whole points, and not from the scores, whose rounding would break a tie.
      score: (total(races, 'model') * 2 + total(races, 'harness')) / (races.length * 3),
      usable: races.filter(({ lane }) => usable(lane)).length,
      races
    }))
    .sort((a, b) => Number(a.races.length === 1) - Number(b.races.length === 1) || b.score - a.score || b.work - a.work)
    .map((standing, i) => ({ ...standing, place: standing.races.length === 1 ? null : i + 1 }))
}
