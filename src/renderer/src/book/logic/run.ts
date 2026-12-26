// ornith's lane of a recorded run, ready for the trim replay.
import { ORNITH, type RunLane } from '../data'
import { maxReadChars, maxResultChars, TRIM_AT, TRIM_SPARES, TRIM_TO } from '@shared/loop-limits'
import { cost, fitPrompt, replay, type Exchange, type Fit, type Rules } from './trim'

export function exchangesOf(lane: RunLane): Exchange[] {
  return lane.requests.map((r) => ({ ...r.said, results: r.tools.map((t) => ({ name: t.name, chars: t.chars })) }))
}

/** The rules both runs were made under. */
export function runRules(window: number): Rules {
  const cap = maxResultChars(window)
  return { window, trimAt: TRIM_AT, trimTo: 0.5, readCap: cap, resultCap: cap, estimate: 'all', shareRoom: false, spare: 2, notes: false }
}

/** The rules after the first run: deeper trims and shorter reads. The second run was to test them, but ran on the build before. */
export function firstChanges(window: number): Rules {
  return { ...runRules(window), trimTo: TRIM_TO, readCap: maxReadChars(window) }
}

/** The rules after the second run: the server's count, and room shared by one answer's results. */
export function secondChanges(window: number): Rules {
  return { ...firstChanges(window), estimate: 'count', shareRoom: true }
}

/** What the server counts for so many characters sent, by the fit to the counts it gave. */
const countBy = (fit: Fit) => (sent: number) => Math.round(fit.base + sent / fit.perToken)

/** The rules the fourth run was made under. Its stubs say more than the ones before. */
export function fourthRules(window: number): Rules {
  return { ...secondChanges(window), stub: 149 }
}

/** The rules CTB Code has now, after the fourth: a trim spares only the newest exchange, and waits for notes. */
export function nowRules(window: number): Rules {
  return { ...fourthRules(window), spare: TRIM_SPARES / 2, notes: true }
}

/** Everything the replay needs from a lane, fitted to what it recorded under the rules it had. */
export function calibrate(lane: RunLane = ORNITH, rules: Rules = runRules(lane.window)) {
  const exchanges = exchangesOf(lane)
  const fixed = lane.fixed ?? 0
  const recorded = replay(fixed, lane.task, exchanges, rules, (_, n) => lane.requests[n - 1]!.prompt ?? 0)
  const points = recorded.flatMap((step) => {
    const prompt = lane.requests[step.n - 1]!.prompt
    return prompt ? [{ sent: step.sent, prompt }] : []
  })
  const fit = fitPrompt(points)
  const known = lane.requests.filter((r) => r.prompt && r.cached != null)
  // The earliest point the server went back to after a trim.
  const restore = Math.min(...known.filter((r) => r.trimmedBefore).map((r) => r.cached!))
  // With no trim, it reused the request before but for its last few tokens.
  const carries = known.flatMap((r) => {
    const before = lane.requests[r.n - 2]
    return before?.prompt && !r.trimmedBefore ? [before.prompt - r.cached!] : []
  })
  const carry = carries.sort((a, b) => a - b)[Math.floor(carries.length / 2)] ?? 0
  // Reading speed after a trim, when the server read the most.
  const reads = known.filter((r) => r.trimmedBefore && r.readMs)
  const speed = reads.reduce((s, r) => s + r.prompt! - r.cached!, 0) / (reads.reduce((s, r) => s + r.readMs!, 0) / 1000)
  return { lane, exchanges, fixed, recorded, fit, restore, carry, speed }
}

export type Calibration = ReturnType<typeof calibrate>

export function simulateRun(c: Calibration, rules: Rules) {
  const steps = cost(replay(c.fixed, c.lane.task, c.exchanges, rules, countBy(c.fit)), c.fit, c.restore, c.carry)
  const trims = steps.filter((s) => s.trimmed)
  const read = steps.reduce((s, x) => s + x.read, 0)
  return { steps, trims: trims.length, read, seconds: read / c.speed }
}
