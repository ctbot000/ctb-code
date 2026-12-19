import { describe, expect, it } from 'vitest'
import { ORNITH } from '../src/renderer/src/book/data'
import { findHedges } from '../src/renderer/src/book/logic/hedges'
import { kvBytes, kvBytesPerToken, ORNITH_KV } from '../src/renderer/src/book/logic/kv'
import { calibrate, nowRules, runRules, simulateRun } from '../src/renderer/src/book/logic/run'
import { draw, shape } from '../src/renderer/src/book/logic/sampling'
import { dailyOf, joinRuns, keepNewer } from '../src/renderer/src/book/logic/streak'

describe('sampling', () => {
  const candidates = [
    { token: 'a', logprob: Math.log(0.5) },
    { token: 'b', logprob: Math.log(0.3) },
    { token: 'c', logprob: Math.log(0.15) },
    { token: 'd', logprob: Math.log(0.05) }
  ]
  it('keeps the shares at temperature 1 with no cuts', () => {
    const s = shape(candidates, { temperature: 1, topK: 4, topP: 1 })
    expect(s.map((x) => x.chance.toFixed(3))).toEqual(['0.500', '0.300', '0.150', '0.050'])
  })
  it('cuts by rank, then by mass, then shares the rest', () => {
    const s = shape(candidates, { temperature: 1, topK: 3, topP: 0.8 })
    expect(s.map((x) => x.cut)).toEqual([null, null, 'top_p', 'top_k'])
    expect(s[0]!.chance).toBeCloseTo(0.5 / 0.8)
  })
  it('sharpens below 1 and picks the top at 0', () => {
    const cold = shape(candidates, { temperature: 0.5, topK: 4, topP: 1 })
    expect(cold[0]!.chance).toBeGreaterThan(0.5)
    expect(shape(candidates, { temperature: 0, topK: 4, topP: 1 }).map((x) => x.chance)).toEqual([1, 0, 0, 0])
  })
  it('draws in proportion', () => {
    const s = shape(candidates, { temperature: 1, topK: 4, topP: 1 })
    expect(draw(s, () => 0.49)).toBe(0)
    expect(draw(s, () => 0.51)).toBe(1)
    expect(draw(s, () => 0.999)).toBe(3)
  })
})

describe('KV cache', () => {
  it('is 32 KiB a token for ornith, 1 GiB at 32K', () => {
    expect(kvBytesPerToken(ORNITH_KV)).toBe(32 * 1024)
    expect(kvBytes(ORNITH_KV, 32768)).toBe(2 ** 30)
  })
})

describe('hedges', () => {
  it('finds whole words, longest first', () => {
    const text = 'This should be fine, presumably. Shouldering it is likely OK.'
    expect(findHedges(text).map((s) => text.slice(s.start, s.end))).toEqual(['should be', 'presumably', 'likely'])
  })
})

describe('streaks', () => {
  it('joins a guest run to a login run where keeping the newer loses it', () => {
    const login = dailyOf([1, 2, 3, 4, 5, 6])
    const guest = dailyOf([7])
    expect(keepNewer(login, guest)).toEqual({ day: 7, run: 1 })
    expect(joinRuns(login, guest)).toEqual({ day: 7, run: 7 })
    expect(joinRuns(guest, login)).toEqual({ day: 7, run: 7 })
  })
  it('does not join runs with a day between them', () => {
    expect(joinRuns(dailyOf([1, 2]), dailyOf([4]))).toEqual({ day: 4, run: 1 })
  })
})

describe('the trim replay', () => {
  const c = calibrate(ORNITH)
  const recorded = ORNITH.requests.filter((r) => r.trimmedBefore).map((r) => [r.n, r.trimmedBefore])

  it('makes the trims the run made, under the rules it ran with', () => {
    const replayed = simulateRun(c, runRules(ORNITH.window)).steps.filter((s) => s.trimmed)
    // The trace kept requests 13 to 40; the replay adds the one before 12,
    // whose nine stubs are in request 14's body.
    expect(replayed.map((s) => [s.n, s.trimmed])).toEqual([[12, 9], ...recorded])
  })

  it('fits the prompts the server counted', () => {
    expect(c.fit.meanError).toBeLessThan(0.03)
    expect(c.restore).toBe(2153)
  })

  it('finds what the chapter says the rules change', () => {
    const at = (rules: ReturnType<typeof runRules>) => simulateRun(c, rules).trims
    expect(at(runRules(ORNITH.window))).toBe(10)
    expect(at(nowRules(ORNITH.window))).toBe(8)
    expect(at({ ...nowRules(ORNITH.window), countThinking: false })).toBe(5)
  })

  it('leaves room for the longest answer when only what is sent is counted', () => {
    const largest = (rules: ReturnType<typeof runRules>) => Math.max(...simulateRun(c, rules).steps.map((s) => s.prompt))
    const sent = largest({ ...nowRules(ORNITH.window), countThinking: false })
    expect(sent).toBe(27014)
    expect(Math.round((sent / ORNITH.window) * 100)).toBe(82)
    expect(Math.round((largest(runRules(ORNITH.window)) / ORNITH.window) * 100)).toBe(76)
    expect(Math.max(...ORNITH.requests.map((r) => r.output ?? 0))).toBe(955)
    expect(ORNITH.window - sent).toBe(5754)
  })
})
