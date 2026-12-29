import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import { serverProfile } from '@shared/servers'
import type { SessionSnapshot } from '@shared/types'
import { WritingSpeed } from '@shared/writing-speed'
import { writingSpeedOf } from '../src/main/providers/local-server'

// Whether a model on a server of your own has become slow. In the sixth scored
// run a computer lost four fifths of its speed, twice, and nobody was told.

/** Every request of that run's last lane: the tokens of its answer, and the milliseconds from the first to the last. */
const SIXTH_RUN = [
  [114, 3142], [222, 6218], [250, 13015], [215, 6458], [204, 9824], [351, 13732], [183, 8711], [115, 3625], [88, 2037], [205, 8196], [268, 31429],
  [356, 83160], [322, 12089], [334, 49177], [191, 30316], [301, 13734], [182, 5995], [129, 3725], [3303, 127975], [495, 18850], [5148, 145874], [105, 3836]
] as const

/** What is said, by the number of the request after which it is. */
function said(answers: readonly (readonly [number, number])[], speed = new WritingSpeed()): Record<number, string> {
  return Object.fromEntries(answers.flatMap(([tokens, ms], i) => (speed.add(tokens, ms) ? [[i + 1, 'slow']] : [])))
}

describe('a model that has become slow', () => {
  it('is reported at the second slow answer in a row, once, and again when it had been well in between', () => {
    expect(said(SIXTH_RUN)).toEqual({ 12: 'slow', 15: 'slow' })
    const speed = new WritingSpeed()
    for (const [tokens, ms] of SIXTH_RUN.slice(0, 11)) speed.add(tokens, ms)
    expect(speed.add(...SIXTH_RUN[11]!)).toMatch(/^The model has become slow: it now writes about 4 tokens a second, and wrote about 25 before\. Look at the computer it runs on\./)
    expect(said(Array.from({ length: 5 }, () => [100, 20_000] as const), speed)).toEqual({})
  })

  it('is no false alarm in the lanes whose computer was well', () => {
    const folder = join(__dirname, '../docs/sessions')
    const sessions = readdirSync(folder).map((file) => (JSON.parse(readFileSync(join(folder, file), 'utf8')) as { session: SessionSnapshot }).session)
    const lanes = sessions.flatMap((s) => s.lanes).filter((l) => l.profile.engine === 'builtin' && /^(local|server)$/.test(l.profile.badge ?? ''))
    const answers = lanes.map(({ items, trace }) => {
      const tokens = items.flatMap((item) => (item.kind === 'step' && item.outputTokens ? [item.outputTokens] : []))
      const times = trace.flatMap(({ title, summary, durationMs }) => (title.startsWith('Streamed answer') ? [durationMs! - Number(/first token after (\d+) ms/.exec(summary ?? '')?.[1])] : []))
      return tokens.map((n, i) => [n, times[i]!] as const)
    })
    expect(answers.flat().filter(([tokens, ms]) => tokens >= 50 && ms >= 1000).length).toBeGreaterThan(100)
    expect(answers.map((lane) => said(lane))).toEqual(answers.map(() => ({})))
  })

  it('is not judged by a short answer, by one that came in one piece, or before there is a usual speed', () => {
    const usual = Array.from({ length: 3 }, () => [100, 4000] as const)
    expect(said([...usual, [100, 40_000], [100, 40_000]])).toEqual({ 5: 'slow' })
    expect(said([...usual, [40, 40_000], [40, 40_000], [40, 40_000]])).toEqual({})
    // One piece: no quick answer that all the others would look slow beside.
    expect(said([[2000, 3], [2000, 3], [2000, 3], ...usual])).toEqual({})
    expect(said([[100, 4000], [100, 4000], [100, 40_000], [100, 40_000]])).toEqual({})
  })
})

it('is known to every lane on that model, and only on a server of your own, where lanes take turns', () => {
  const settings = { ollamaUrl: 'http://127.0.0.1:11434', servers: [], lanesTakeTurns: true }
  const mac = { id: 's', name: 'Mac', url: 'http://192.168.0.10:8000', apiKeyEnv: '' }
  const [loop, claudeCode] = (['openai', 'anthropic'] as const).map((format) => serverProfile(mac, { id: 'one-for-both' }, format))
  const first = writingSpeedOf(loop!, settings)!
  for (let i = 0; i < 3; i++) first.add(100, 4000)
  expect(said([[100, 40_000], [100, 40_000]], writingSpeedOf(claudeCode!, settings)!)).toEqual({ 2: 'slow' })
  expect(writingSpeedOf(loop!, { ...settings, lanesTakeTurns: false })).toBeNull()
  expect(writingSpeedOf(DEFAULT_PROFILES.find((p) => p.id === 'glm-5.4')!, settings)).toBeNull()
})
