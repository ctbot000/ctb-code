import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { left, pointsOf, ranked, standings, staysAhead, usable, type Placed } from '../src/renderer/src/book/logic/ranking'
import { HARNESS_POINTS, MODEL_POINTS, RUNS, type HarnessFault, type ModelFault, type ScoredLane, type ScoredRun } from '../src/renderer/src/book/logic/scores'
import type { SessionSnapshot } from '../src/shared/types'

// The scorecard's points (book/scorecard.md) come from one file, scores.ts.
// Its two tables are written from there by the first test, as a snapshot, and
// the others hold the chapter's words to it. To write the tables again:
//
//   npx vitest run test/book-scores.test.ts -u

const root = join(__dirname, '..')
const chapter = readFileSync(join(root, 'book/scorecard.md'), 'utf8')
const ADDITION = RUNS.filter(({ task }) => task === 'Speed game for addition')
const points = (n: number | null) => n ?? '–'

/** The chapter with the rows of one table, known by its head, replaced. */
function withTable(text: string, head: string, rows: Array<Array<string | number>>): string {
  const at = text.indexOf(`${head}\n`)
  expect(at, `the table with the head ${head}`).toBeGreaterThan(-1)
  const body = at + head.length + 1 + text.slice(at + head.length + 1).indexOf('\n') + 1
  const end = body + text.slice(body).search(/^(?!\|)/m)
  return text.slice(0, body) + rows.map((row) => `| ${row.join(' | ')} |\n`).join('') + text.slice(end)
}

describe('the scorecard', () => {
  it('has the two tables that the points make', async () => {
    const times = (n: number) => (n === 0 ? 'never' : n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
    const ahead = withTable(
      chapter,
      '| Place | Model | Harness | Races | Left something to use | Model\'s points | Harness\'s points | Score |',
      standings(ADDITION).map((s) => [points(s.place), s.model, s.harness.replace('’', "'"), s.races.length, times(s.usable), s.work.toFixed(1), s.carried.toFixed(1), s.score.toFixed(1)])
    )
    const results = withTable(
      ahead,
      '| Date (KST) | Task | Place | Lane | Model | Harness | Score |',
      RUNS.flatMap((run) => ranked(run).map(({ lane, model, harness, score, place }) => [run.date, run.task, points(place), lane.name, points(model), points(harness), score?.toFixed(1) ?? '–']))
    )
    await expect(results).toMatchFileSnapshot('../book/scorecard.md')
  })

  it('says how many points a fault takes, as the code does', () => {
    const rule = (head: string) => {
      const [names, , ...rows] = chapter.slice(chapter.indexOf(head)).split('\n\n')[0]!.split('\n').map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
      return Object.fromEntries(
        rows.flatMap(([what, ...cells]) => {
          const kind = /\*\*(.+)\*\*/.exec(what!)![1]!.replace(/^A /, 'a ')
          return cells.flatMap((cell, i) => {
            const [, how, n] = /^(?:(.+): )?(\d+)$/.exec(cell) ?? []
            if (!n) return []
            return [[Number(n) < 64 ? `${kind}, ${how ?? names![i + 1]}` : kind, Number(n)]]
          })
        })
      )
    }
    expect(rule("| In the model's work |")).toEqual(MODEL_POINTS)
    expect(rule("| By the harness's doing |")).toEqual(HARNESS_POINTS)
  })

  for (const run of RUNS) {
    it(`has the points of ${run.date} where it tells of each lane`, () => {
      const section = chapter.split(/^## /m).find((part) => part.startsWith(`${run.date} ·`))!
      for (const { lane, model, harness } of ranked(run)) {
        if (harness === null) continue
        const heading = `### ${lane.name.replace(' / ', ' · ')}: model ${model ?? 'not scored'}, harness ${harness}\n`
        expect(section, lane.name).toContain(heading)
        const told = section.slice(section.indexOf(heading) + heading.length).split(/^### /m)[0]!
        const taken = (of: string, n: number) => {
          const reason = told.split('\n\n').find((paragraph) => paragraph.startsWith(`**${of} ${n}.**`))
          expect(reason, `${heading}${of} ${n}`).toBeDefined()
          return [...reason!.matchAll(/\(−(\d+)[,)]/g)].map((m) => Number(m[1])).sort((a, b) => a - b)
        }
        const given = (faults: ReadonlyArray<ModelFault | HarnessFault>) => faults.map(pointsOf).sort((a, b) => a - b)
        if (lane.work) expect(taken('Model', model!), `${run.date}, ${lane.name}: model`).toEqual(given(lane.work))
        expect(taken('Harness', harness), `${run.date}, ${lane.name}: harness`).toEqual(given(lane.carried!))
      }
    })
  }

  it('has every lane of the recorded sessions, with its time and its cost', () => {
    for (const run of RUNS) {
      const { session } = JSON.parse(readFileSync(join(root, 'docs/sessions', `${run.session}.json`), 'utf8')) as { session: SessionSnapshot }
      const recorded = session.lanes.map(({ items }) => items.flatMap((item) => (item.kind === 'turn' ? [item.stats] : [])).at(-1))
      const byTime = (a: [number | null, number], b: [number | null, number]) => (a[0] ?? 0) - (b[0] ?? 0)
      // The meter was wrong in two lanes, as their sections say.
      const meter = (ms: number, usd: number) => (ms === 85883 ? 0.03 : ms === 65971 ? 0.24 : Math.round(usd * 100) / 100)
      expect(run.lanes.map(({ ms, usd }): [number | null, number] => [ms, usd]).sort(byTime), run.date).toEqual(
        recorded.map((stats): [number | null, number] => (stats ? [Math.round(stats.durationMs), meter(stats.durationMs, stats.costUsd)] : [null, 0])).sort(byTime)
      )
    }
  })

  // When a run is added, this names the sentences under "Who is ahead" that no longer hold.
  describe('says under "Who is ahead" what the points say', () => {
    const top = chapter.slice(0, chapter.indexOf('## How a lane is scored')).replace(/\s+/g, ' ')
    const word = (n: number) => ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] ?? String(n)
    const Word = (n: number) => word(n).replace(/^./, (c) => c.toUpperCase())
    const january = RUNS.find(({ date }) => date === '2027-01-02')!
    const all = word(ADDITION.length)

    it('of who won', () => {
      const wins = ADDITION.filter((run) => ranked(run)[0]!.lane.model === 'Haiku 5.5').length
      expect(top).toContain(`One task came back in ${all} runs, word for word`)
      expect(top).toContain(`**Claude Haiku 5.5 won ${word(wins)} of the ${all} runs.** On 2 January 2027 both lanes of Muse-Glimmer-1.5-30B came in ahead of it.`)
      expect(ranked(january).slice(0, 3).map(({ lane }) => lane.model)).toEqual(['Muse-Glimmer-1.5-30B', 'Muse-Glimmer-1.5-30B', 'Haiku 5.5'])
    })

    it('of the same model in both harnesses', () => {
      const pairs = RUNS.flatMap((run) => {
        const lanes = ranked(run).filter(({ place }) => place !== null)
        return lanes.filter(({ lane }) => lane.harness === 'CTB Code’s loop').flatMap((loop) => lanes.filter(({ lane }) => lane.harness === 'Claude Code' && lane.model === loop.lane.model).map((other) => [loop, other] as const))
      })
      expect(top).toContain(`${Word(pairs.length)} times the same model ran in both, in the same run. All ${word(pairs.length)} times the loop got more points, and its lane the better score.`)
      expect(pairs.every(([loop, other]) => loop.harness! > other.harness! && loop.score! > other.score!)).toBe(true)
      expect(RUNS.flatMap(({ lanes }) => lanes).filter(({ model, harness }) => /Haiku|Sonnet|Opus/.test(model) && harness !== 'Claude Code')).toEqual([])
    })

    it('of averages', () => {
      const muse = standings(ADDITION).find(({ model, harness }) => model === 'Muse-Glimmer-1.5-30B' && harness === 'CTB Code’s loop')!
      const asleep = muse.races.find(({ run }) => run.date === '2026-12-30')!
      const awake = muse.races.filter((race) => race !== asleep)
      const without = awake.reduce((sum, { score }) => sum + score!, 0) / awake.length
      expect(top).toContain(`its lane on CTB Code's loop scored ${asleep.score!.toFixed(1)}. Without that day its average would be ${without.toFixed(1)} in place of ${muse.score.toFixed(1)}.`)
      const single = standings(RUNS).filter(({ place }) => place === null)
      expect(single.map(({ model }) => model)).toEqual(['Sonnet 5.5', 'GLM-5.4'])
      expect(top).toContain(`Sonnet 5.5 and GLM-5.4 had one race each, with other tasks, and scored ${single.map(({ score }) => score.toFixed(1)).join(' and ')}.`)
      expect(top).toContain(`under *All ${RUNS.length} runs*`)
    })

    it('of how sure a place is', () => {
      const [first, second, third] = ranked(january).map(({ lane }) => lane)
      const of100 = (a: ScoredLane, b: ScoredLane) => Math.round(staysAhead(a, b) * 100)
      expect(top).toContain(`in ${of100(first!, second!)} of 100 cases. That is almost a draw. The second stays ahead of Haiku in ${of100(second!, third!)}.`)
      const games = ADDITION.flatMap(ranked).filter(({ lane, model }) => lane.model === 'Haiku 5.5' && model !== null).map(({ score }) => score!)
      expect(top).toContain(`Haiku's ${word(games.length)} games scored from ${Math.min(...games).toFixed(1)} to ${Math.max(...games).toFixed(1)}.`)
      expect(top).toContain(`If it counted once, or three times, the order would be the same in all ${word(RUNS.length)} runs.`)
      for (const run of RUNS) {
        const placed = ranked(run).filter(({ place }) => place !== null)
        const order = (times: number) => placed.map(({ lane, model, harness }) => ({ lane, score: (model ?? 0) * times + harness! })).sort((a, b) => b.score - a.score).map(({ lane }) => lane.name)
        for (const times of [1, 3]) expect(order(times), run.date).toEqual(placed.map(({ lane }) => lane.name))
      }
    })
  })
})

describe('what other chapters say of the points', () => {
  const read = (page: string) => readFileSync(join(root, 'book', page), 'utf8').replace(/\s+/g, ' ')
  const of = (model: string, harness: ScoredLane['harness']) =>
    ADDITION.flatMap(ranked)
      .filter(({ lane, model: n }) => lane.model === model && lane.harness === harness && n !== null)
      .map(({ model: n }) => n!)
      .reverse()

  it('is what the scorecard has', () => {
    const haiku = of('Haiku 5.5', 'Claude Code')
    const qwen = of('Qwen4-35B-A3B', 'CTB Code’s loop')
    expect(read('comparing-models.md')).toContain(`| Points of the model, of 100 | ${haiku.join(' | ')} |`)
    expect(read('comparing-models.md')).toContain(`on CTB Code's loop got ${qwen[0]} points for this sentence. Two days later, with three times the window, it got ${qwen[1]}, and twenty hours after that ${qwen[2]}.`)
    expect(read('lessons.md')).toContain(`got ${haiku.slice(0, 3).join(', ')} and ${haiku[3]} points.`)
    const [glm, ornith] = ranked(RUNS.at(-1)!)
    expect(read('lessons.md')).toContain(`GLM-5.4 on Z.ai (model ${glm!.model}, harness ${glm!.harness}) and ornith-1.5:9b on a 16 GB laptop (model ${ornith!.model}, harness ${ornith!.harness})`)
  })
})

describe('a ranking', () => {
  const lane = (name: string, work: ScoredLane['work'], carried: ScoredLane['carried'], ms = 1000, usd = 0): ScoredLane => ({ name, model: name, harness: 'Claude Code', ms, usd, work, carried })
  const run = (...lanes: ScoredLane[]): ScoredRun => ({ date: 'today', task: 'any', session: '', lanes })
  const order = (placed: Placed[]) => placed.map(({ lane: { name }, place }) => `${points(place)} ${name}`)

  it('counts the work twice and the harness once', () => {
    const [only] = ranked(run(lane('a', [['a part fails, often', '']], [['the result, a part of it', '']])))
    expect([only!.model, only!.harness, only!.score]).toEqual([92, 84, (2 * 92 + 84) / 3])
  })

  it('breaks a tie by the work, the time and the cost, in that order', () => {
    // 2 × 98 + 92 and 2 × 96 + 96: the same score, and better work.
    const better = lane('better work', [['misleads, seldom', '']], [['the result, something that counts', '']], 9000, 9)
    const worse = lane('worse work', [['a part fails, seldom', '']], [['an untrue word, about the work', '']], 1000)
    expect(ranked(run(worse, better)).map(({ score }) => score)).toEqual([96, 96])
    expect(order(ranked(run(worse, better)))).toEqual(['1 better work', '2 worse work'])
    expect(order(ranked(run(lane('slow', [], [], 2000, 0), lane('dear', [], [], 1000, 2), lane('cheap', [], [], 1000, 1))))).toEqual(['1 cheap', '2 dear', '3 slow'])
  })

  it('counts work that never came as none, and gives no place to a lane without a score', () => {
    const nothing = lane('never got to it', null, [['decided the outcome', '']])
    const down = lane('host down', null, null)
    const broke = lane('broke', [['nothing written', '']], [['broke the run', '']])
    const placed = ranked(run(down, broke, nothing))
    expect(order(placed)).toEqual(['1 never got to it', '2 broke', '– host down'])
    expect(placed.map(({ score }) => score)).toEqual([12, 0, null])
    expect([nothing, down, broke].some(usable)).toBe(false)
    expect(left([['nothing to use', ''], ['a main part fails, mostly', ''], ['a part fails, mostly', '']])).toBe(0)
  })

  it('still gives the work its points when the harness has none', () => {
    expect(ranked(run(lane('a', [], [['broke the run', '']])))[0]!.score).toBeCloseTo(66.7, 1)
  })

  it('takes the average over the races, and leaves out a lane without a place', () => {
    const races = [run(lane('a', [], [])), run(lane('a', null, null)), run(lane('a', null, [['decided the outcome', '']])), run(lane('b', [['a part fails, mostly', '']], [])), run(lane('b', [], []))]
    expect(standings(races).map(({ model, place, work, carried, score, usable: some, races: all }) => [model, place, work, carried, score, some, all.length])).toEqual([
      ['b', 1, 92, 100, (2 * 92 + 100) / 3, 2, 2],
      ['a', 2, 50, 68, 56, 1, 2]
    ])
  })

  it('sees that two averages are the same, and goes by the work', () => {
    // 98⅔ twice, and 97⅓ and 100: an average of the rounded scores puts the first ahead, in the last of 16 digits.
    const same = lane('same twice', [['misleads, seldom', '']], [])
    const apart = [lane('apart', [], [['the result, something that counts', '']]), lane('apart', [], [])]
    const [first, second] = standings([run(same, apart[0]!), run(same, apart[1]!)])
    expect([first!.model, second!.model, first!.score === second!.score]).toEqual(['apart', 'same twice', true])
  })

  it('gives no place after a single race, however good, and puts it last', () => {
    const races = [run(lane('new', [], []), lane('old', null, [['decided the outcome', '']])), run(lane('old', null, [['decided the outcome', '']]))]
    expect(standings(races).map(({ model, place }) => [model, place])).toEqual([
      ['old', 1],
      ['new', null]
    ])
  })

  it('knows a close place from a sure one', () => {
    const fault = (kind: ModelFault[0]) => lane(kind, [[kind, '']], [])
    expect(staysAhead(fault('looks wrong, seldom'), fault('a part fails, mostly'))).toBe(1)
    expect(staysAhead(fault('a part fails, mostly'), fault('looks wrong, seldom'))).toBe(0)
    expect(staysAhead(fault('misleads, often'), fault('a part fails, seldom'))).toBe(0.5)
    // 1 point, or half a one, or 2, against 2, 1 or 4: behind when the first is judged harsher and the second milder, and even in two cases.
    expect(staysAhead(fault('looks wrong, seldom'), fault('looks wrong, often'))).toBe(1 - 1 / 16 - (1 / 8 + 1 / 8) / 2)
    // That nothing was written is no matter of judgment: no points, always, as for work that never came.
    expect(staysAhead(fault('nothing written'), lane('never got to it', null, []))).toBe(0.5)
  })
})
