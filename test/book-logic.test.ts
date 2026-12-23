import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clip } from '@shared/clip'
import { PromptSize } from '@shared/prompt-size'
import { CUT_OFF, FIRST_PROMPT, ORNITH, ORNITH_2, ORNITH_3, SONNET, THINKING } from '../src/renderer/src/book/data'
import type { RunLane } from '../src/renderer/src/book/data'
import { clipThen, CUT_TO, CUTS, noteSays } from '../src/renderer/src/book/logic/cuts'
import { findHedges } from '../src/renderer/src/book/logic/hedges'
import { kvBytes, kvBytesPerToken, ORNITH_KV } from '../src/renderer/src/book/logic/kv'
import { ollamaKeeps, secondPrompt, type Part } from '../src/renderer/src/book/logic/overflow'
import { calibrate, firstChanges, nowRules, runRules, simulateRun } from '../src/renderer/src/book/logic/run'
import { draw, shape } from '../src/renderer/src/book/logic/sampling'
import { dailyOf, joinRuns, keepNewer } from '../src/renderer/src/book/logic/streak'
import { cutIntoStretches, handCounts, spellingLines, thinkingTokens, wordProblem } from '../src/renderer/src/book/logic/thinking'
import { replay } from '../src/renderer/src/book/logic/trim'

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
    const W = ORNITH.window
    const at = (rules: ReturnType<typeof runRules>) => {
      const { trims, seconds } = simulateRun(c, rules)
      return `${trims} trims, ${(seconds / 60).toFixed(1)} min`
    }
    expect(at(runRules(W))).toBe('10 trims, 13.2 min')
    expect(at(firstChanges(W))).toBe('8 trims, 10.5 min')
    expect(at(nowRules(W))).toBe('7 trims, 9.7 min')
  })

  it('leaves room for the longest answer', () => {
    const largest = (rules: ReturnType<typeof runRules>) => Math.max(...simulateRun(c, rules).steps.map((s) => s.prompt)) / ORNITH.window
    expect(Math.round(largest(runRules(ORNITH.window)) * 100)).toBe(76)
    expect(Math.round(largest(nowRules(ORNITH.window)) * 100)).toBe(68)
    // Counting only what is sent, but still at 3.5 characters a token, comes closest to the window.
    expect(Math.round(largest({ ...firstChanges(ORNITH.window), estimate: 'sent' }) * 100)).toBe(82)
    expect(Math.max(...ORNITH.requests.map((r) => r.output ?? 0))).toBe(955)
  })
})

describe('the loop’s estimates, against what Ollama counted', () => {
  /** How far each way of estimating was off at the requests with a count, and one before, to compare: mean, then worst. */
  function errors(lane: RunLane) {
    const c = calibrate(lane)
    const size = new PromptSize()
    const off: Record<'all' | 'sent' | 'count', number[]> = { all: [], sent: [], count: [] }
    for (const step of replay(c.fixed, lane.task, c.exchanges, runRules(lane.window))) {
      const counted = lane.requests[step.n - 1]!.prompt
      const chars = c.fixed * 3.5 + step.sent
      if (!counted) continue
      if (lane.requests[step.n - 2]?.prompt) {
        off.all.push(step.estimate / counted - 1)
        off.sent.push(chars / 3.5 / counted - 1)
        off.count.push(size.tokens(chars) / counted - 1)
      }
      size.counted(chars, counted)
    }
    const pct = (x: number) => Math.round(x * 1000) / 10
    const summary = (all: number[]) => ({
      n: all.length,
      mean: pct(all.reduce((sum, x) => sum + Math.abs(x), 0) / all.length),
      low: pct(Math.min(...all)),
      high: pct(Math.max(...all)),
      last: pct(all.at(-1)!)
    })
    return { all: summary(off.all), sent: summary(off.sent), count: summary(off.count) }
  }

  it('were far off in both runs, and are not from the last count', () => {
    expect(errors(ORNITH)).toEqual({
      all: { n: 27, mean: 13.6, low: -15.3, high: 37.5, last: 20.8 },
      sent: { n: 27, mean: 22.2, low: -25.4, high: -18.2, last: -19.3 },
      count: { n: 27, mean: 1.6, low: -7.4, high: 6.3, last: -0.2 }
    })
    expect(errors(ORNITH_2)).toEqual({
      all: { n: 26, mean: 49, low: 13.6, high: 109.2, last: 33 },
      sent: { n: 26, mean: 24.1, low: -27, high: -21.4, last: -24.5 },
      count: { n: 26, mean: 2, low: -6.1, high: 5.4, last: 3.1 }
    })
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
    const rules = [runRules(ORNITH_2.window), firstChanges(ORNITH_2.window), nowRules(ORNITH_2.window)].map((r) => simulateRun(c, r))
    expect(rules.map((r) => r.trims)).toEqual([16, 14, 8])
    expect(rules.map((r) => (r.seconds / 60).toFixed(1))).toEqual(['17.4', '13.7', '9.5'])
    expect(rules.map((r) => Math.round((Math.max(...r.steps.map((s) => s.prompt)) / ORNITH_2.window) * 100))).toEqual([146, 95, 69])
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

  it('lost the second run its task, and would not with the reads of now, in any window', () => {
    const { fit } = calibrate(ORNITH_2)
    const second = (window: number, reads: 'run' | 'now') => {
      const { parts, cap } = secondPrompt(ORNITH_2, fit, window, reads)
      return { cap, keeps: ollamaKeeps(parts, window), share: parts.reduce((sum, p) => sum + p.tokens, 0) / window }
    }
    // That build: whole-file reads cut at 17,203 characters.
    const then = second(ORNITH_2.window, 'run')
    expect(then.cap).toBe(17203)
    expect(then.keeps).toEqual([true, false, false, false, false, false, true, true, true, true, true])
    for (const window of [8192, 16384, 32768, 65536]) {
      const now = second(window, 'now')
      expect(now.keeps.every(Boolean), `${window}`).toBe(true)
      expect(now.share, `${window}`).toBeLessThan(0.87)
    }
    expect(second(ORNITH_2.window, 'now').cap).toBe(5734)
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

  it('said only how long the first note was, and say what is missing now', () => {
    const text = 'x'.repeat(35588)
    const then = clipThen(text, CUT_TO)
    expect([then, clipThen(then, CUT_TO)].map(noteSays)).toEqual([18385, 50])
    const now = clip(text, CUT_TO)
    expect([now, clip(now, CUT_TO)].map(noteSays)).toEqual([18435, 18435])
  })
})

describe('the turns whose calls were cut off', () => {
  // As the chapter tells them: requests, answers cut off, lines in the file at the end.
  it('ended at once, or went on to write the file', () => {
    expect(CUT_OFF.turns.map((t) => [t.requests.length, t.requests.filter((r) => r.kind === 'cut').length, t.requests.at(-1)!.lines])).toEqual([
      [1, 1, 0],
      [14, 3, 47],
      [13, 3, 46]
    ])
  })

  it('show what the model was told after each call that was cut off', () => {
    for (const request of CUT_OFF.turns.flatMap((t) => t.requests)) {
      if (request.kind === 'cut' && request.call) expect(request.told).toMatch(/cut off before this call was complete|hit the output token limit/)
      else if (request.kind === 'cut') expect(request.then).toMatch(/the turn ended|The turn ended/)
    }
  })
})

describe('the answer that was all thinking', () => {
  const answer = ORNITH_3.requests[1]!

  it('is cut into stretches that leave nothing out, with the tokens counted for each', () => {
    const stretches = cutIntoStretches(answer.reasoning)
    expect(answer.reasoning.endsWith(stretches.map((s) => s.text).join(''))).toBe(true)
    expect(stretches.map((s) => s.title)).toEqual(THINKING.stretches.map((s) => s.title))
    // A token can straddle a cut, so the sum is not exact.
    const sum = THINKING.stretches.reduce((n, s) => n + s.tokens, 0)
    expect(Math.abs(sum - answer.output!)).toBeLessThan(20)
    expect(THINKING.file.tokens * 3).toBeLessThan(answer.output!)
  })

  it('counted its list wrong the first time and right the second', () => {
    const tallies = handCounts(answer.reasoning)
    const total = (of: (t: (typeof tallies)[number]) => number) => tallies.reduce((n, t) => n + of(t), 0)
    expect([total((t) => t.first), total((t) => t.second), total((t) => t.words.length)]).toEqual([191, 195, 195])
    expect(tallies.filter((t) => t.first !== t.words.length).map((t) => t.group)).toEqual(['Nature', 'Food'])
  })

  it('knows how much of a lane’s writing was thinking, counted or shared out', () => {
    expect(thinkingTokens(SONNET)).toBe(2189)
    expect(thinkingTokens(ORNITH_3) / ORNITH_3.turn.output).toBeGreaterThan(0.99)
  })
})

describe('a spelling list', () => {
  it('is read in either kind of quotes', () => {
    expect(spellingLines(`['cat', '🐱', 'The cat naps.'],\n["dog", "🐶", "It's my dog."],\n['bee', '🐝', 'It\\'s a bee.'],`)).toEqual([
      ['cat', '🐱', 'The cat naps.'],
      ['dog', '🐶', "It's my dog."],
      ['bee', '🐝', "It's a bee."]
    ])
  })
  it('is checked by the task’s own rules', () => {
    expect(wordProblem('snow', '❄️', 'We built a snowman in the snow.')).toBe('')
    expect(wordProblem('snow', '❄️', 'We built a snowman.')).toBe('the word is not in its sentence')
    expect(wordProblem('electricity', '🔌', 'Electricity makes the lights glow.')).toBe('the word is not in its sentence')
    expect(wordProblem('Ann', '👧', 'Ann')).toBe('not in small letters')
    expect(wordProblem('map', '', 'A map.')).toBe('no picture')
  })
})

describe('the questions asked with thinking off and on', () => {
  const plain = (text: string) => text.normalize('NFC').toLowerCase().replace(/[\s.,]/g, '')
  it('are marked right only when the answer is what was said', () => {
    for (const { items } of THINKING.questions) {
      for (const item of items) for (const asked of [item.off, item.on]) expect(asked.right, `${item.ask}: ${asked.said}`).toBe(plain(asked.said) === plain(item.answer))
    }
  })
  it('has lists as long as their answers say', () => {
    for (const { ask, answer } of THINKING.questions.find((q) => q.kind === 'count')!.items) expect(ask.split('\n\n')[1]!.split(', ')).toHaveLength(Number(answer))
  })
})

describe('what goes out before your task', () => {
  it('adds up, and is what Ollama counted in the run', () => {
    for (const { parts, total } of FIRST_PROMPT.harnesses) expect(parts.reduce((n, p) => n + p.tokens, 0)).toBe(total)
    expect(FIRST_PROMPT.harnesses[0]!.total).toBe(ORNITH_3.requests[0]!.prompt)
  })
})
