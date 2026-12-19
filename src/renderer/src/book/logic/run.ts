// The ornith lane of the recorded run, ready for the trim replay.
import { ORNITH, type RunLane } from '../data'
import { maxReadChars, maxResultChars, TRIM_AT } from '@shared/loop-limits'
import { cost, fitPrompt, replay, type Exchange, type Rules } from './trim'

export function exchangesOf(lane: RunLane): Exchange[] {
  return lane.requests.map((r) => ({ ...r.said, results: r.tools.map((t) => ({ name: t.name, chars: t.chars })) }))
}

/** The rules the run was made under, before the changes it led to. */
export function runRules(window: number): Rules {
  return { window, trimAt: TRIM_AT, trimTo: 0.5, readCap: maxResultChars(window), resultCap: maxResultChars(window), countThinking: true }
}

/** The rules CTB Code has now. */
export function nowRules(window: number): Rules {
  return { window, trimAt: TRIM_AT, trimTo: 0.3, readCap: maxReadChars(window), resultCap: maxResultChars(window), countThinking: true }
}

/** Everything the replay needs from a lane, fitted to what it recorded. */
export function calibrate(lane: RunLane = ORNITH) {
  const exchanges = exchangesOf(lane)
  const fixed = lane.fixed ?? 0
  const recorded = replay(fixed, lane.task, exchanges, runRules(lane.window))
  const points = recorded.flatMap((step) => {
    const prompt = lane.requests[step.n - 1]!.prompt
    return prompt ? [{ sent: step.sent, prompt }] : []
  })
  const fit = fitPrompt(points)
  const known = lane.requests.filter((r) => r.prompt && r.cached != null)
  // After a trim, the server went back to the same point every time.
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
  return { lane, exchanges, fixed, fit, restore, carry, speed }
}

export type Calibration = ReturnType<typeof calibrate>

export function simulateRun(c: Calibration, rules: Rules) {
  const steps = cost(replay(c.fixed, c.lane.task, c.exchanges, rules), c.fit, c.restore, c.carry)
  const trims = steps.filter((s) => s.trimmed)
  const read = steps.reduce((s, x) => s + x.read, 0)
  return { steps, trims: trims.length, read, seconds: read / c.speed }
}
