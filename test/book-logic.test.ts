import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clip } from '../src/main/tools/types'
import { ORNITH, ORNITH_2 } from '../src/renderer/src/book/data'
import { CUT_TO, CUTS, noteSays } from '../src/renderer/src/book/logic/cuts'
import { findHedges } from '../src/renderer/src/book/logic/hedges'
import { kvBytes, kvBytesPerToken, ORNITH_KV } from '../src/renderer/src/book/logic/kv'
import { ollamaKeeps, secondPrompt, type Part } from '../src/renderer/src/book/logic/overflow'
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
    expect(recorded).toHaveLength(10)
    expect(replayed.map((s) => [s.n, s.trimmed])).toEqual(recorded)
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

describe('the second run', () => {
  const c = calibrate(ORNITH_2)
  const recorded = ORNITH_2.requests.filter((r) => r.trimmedBefore).map((r) => [r.n, r.trimmedBefore])

  it('replays all sixteen trims, at the requests and of the sizes the run made', () => {
    expect(recorded).toHaveLength(16)
    const replayed = simulateRun(c, runRules(ORNITH_2.window)).steps.filter((s) => s.trimmed)
    expect(replayed.map((s) => [s.n, s.trimmed])).toEqual(recorded)
    expect(recorded.reduce((sum, [, n]) => sum + n!, 0)).toBe(62)
  })

  it('fits its prompts, and finds the point a trim first went back to', () => {
    expect(c.fit.meanError).toBeLessThan(0.03)
    expect(c.restore).toBe(2429)
  })

  it('finds what the scorecard and the chapter say of it', () => {
    const run = simulateRun(c, runRules(ORNITH_2.window))
    const second = run.steps[1]!.prompt
    expect(second).toBeGreaterThan(ORNITH_2.window * 1.4)
    expect(Math.round(second / 100) * 100).toBe(46800)
    expect(simulateRun(c, nowRules(ORNITH_2.window)).trims).toBe(14)
    expect(simulateRun(c, { ...nowRules(ORNITH_2.window), countThinking: false }).trims).toBe(6)
  })
})

describe('an overflowing chat', () => {
  const part = (kind: Part['kind'], tokens: number): Part => ({ label: kind, kind, tokens })

  it('loses its oldest messages first, but never the system prompt or the newest', () => {
    const parts = [part('system', 10), part('task', 5), part('answer', 5), part('result', 20), part('result', 20)]
    expect(ollamaKeeps(parts, 100)).toEqual([true, true, true, true, true])
    expect(ollamaKeeps(parts, 50)).toEqual([true, false, false, true, true])
    expect(ollamaKeeps(parts, 49)).toEqual([true, false, false, false, true])
    expect(ollamaKeeps(parts, 5)).toEqual([true, false, false, false, true])
  })

  it('lost the second run its task, and would not with the reads of now', () => {
    const { fit } = calibrate(ORNITH_2)
    const at = (cap: number) => ollamaKeeps(secondPrompt(ORNITH_2, fit, cap), ORNITH_2.window)
    // That build: whole-file reads cut at 17,203 characters.
    expect(at(17203)).toEqual([true, false, false, false, false, false, true, true, true, true, true])
    // Now: at most 9,175 characters a read.
    expect(at(9175).every(Boolean)).toBe(true)
  })
})

describe('the cuts the second run made twice', () => {
  const recording = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-22-streak-stickers.json'), 'utf8'))
  const lane = recording.session.lanes.find((l: { profile: { model: string } }) => l.profile.model.startsWith('ornith'))

  it('are every result the model got with a note of a cut', () => {
    let step = 0
    const found: Array<[number, string, number | null]> = []
    for (const item of lane.items) {
      if (item.kind === 'step') step = item.step
      if (item.kind === 'tool' && noteSays(String(item.result ?? '')) != null) found.push([step, item.input.file_path, noteSays(item.result)])
    }
    expect(found).toEqual(CUTS.map((c) => [c.n, c.file, c.said]))
  })

  it('say only how long the first note was, as the loop cuts now', () => {
    const once = clip('x'.repeat(35588), CUT_TO)
    expect(noteSays(once)).toBe(35588 - CUT_TO)
    expect(noteSays(clip(once, CUT_TO))).toBe(50)
  })
})
