import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEFAULT_PROFILES, emptyUsage } from '@shared/models'
import type { BuildInfo, LaneSnapshot } from '@shared/types'
import { isBehind } from '../src/main/build'
import type { Engine } from '../src/main/engines/types'
import { Lane } from '../src/main/lane'

// A session says which code ran it, and a lane when that code is behind the
// folder the app was started from.

let repo: string
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo, encoding: 'utf8' }).trim()
function commit(file: string): BuildInfo {
  mkdirSync(join(repo, file, '..'), { recursive: true })
  writeFileSync(join(repo, file), `${file} ${Math.random()}`)
  git('add', '-A')
  git('commit', '-qm', file)
  const [hash, date] = git('log', '-1', '--abbrev=7', '--format=%h %cI').split(' ')
  return { commit: hash!, date: date! }
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'ctb-build-'))
  git('init', '-q')
})
afterAll(() => rmSync(repo, { recursive: true, force: true }))

describe('isBehind', () => {
  it('is about the app’s own code, not its docs', async () => {
    const build = commit('src/main/loop.ts')
    expect(await isBehind(build, repo)).toBe(false)
    commit('docs/guide.md')
    expect(await isBehind(build, repo)).toBe(false)
    const newer = commit('src/main/loop.ts')
    expect(await isBehind(build, repo)).toBe(true)
    expect(await isBehind(newer, repo)).toBe(false)
  })

  it('says nothing where git cannot tell', async () => {
    expect(await isBehind({ commit: '0000000', date: '' }, repo)).toBe(false)
    expect(await isBehind({ commit: '0000000', date: '' }, tmpdir())).toBe(false)
  })
})

describe('a lane', () => {
  const snapshot = (): LaneSnapshot => ({
    id: 'l1',
    profile: DEFAULT_PROFILES[0]!,
    workdir: repo,
    isolation: 'shared',
    status: 'idle',
    phase: 'idle',
    permissionMode: 'default',
    stepMode: false,
    items: [],
    trace: [],
    meters: { contextUsed: 0, contextWindow: 1000, totals: emptyUsage(), costUsd: 0, requests: 0 },
    pending: null,
    seq: 0
  })
  const engine: Engine = { send: async () => null, setPermissionMode: async () => {}, compact: async () => {}, saveState: () => null, dispose: async () => {} }
  const info: BuildInfo = { commit: '6f8e8e3', date: '2026-12-16T01:39:46+09:00' }

  it('records the build with each message, and says once that it is behind', async () => {
    const lane = new Lane(snapshot(), null, { emit() {}, changed() {}, createEngine: async () => engine, build: { info, isBehind: async () => true } })
    await lane.send('One.')
    await lane.send('Two.')
    const { items } = lane.snapshot
    expect(items.map((i) => i.kind)).toEqual(['user', 'notice', 'user'])
    expect(items[0]).toMatchObject({ text: 'One.', build: info })
    expect(items[2]).toMatchObject({ text: 'Two.', build: info })
    expect(items[1]).toMatchObject({ level: 'warn', text: expect.stringMatching(/^This CTB Code was built from 6f8e8e3 of 2026-12-1[56], and its folder has newer code\. Restart it to use that\.$/) })
  })

  it('takes its place in line before it looks for newer code', async () => {
    // Git answers in any order. Lanes that were sent to together begin in the order they are shown.
    const line: string[] = []
    const send = (id: string, ms: number) =>
      new Lane({ ...snapshot(), id }, null, {
        emit() {},
        changed() {},
        createEngine: async () => engine,
        takeTurn: ({ laneId }) => (line.push(laneId), null),
        build: { info, isBehind: () => new Promise((resolve) => setTimeout(() => resolve(false), ms)) }
      }).send('One.')
    await Promise.all([send('first', 20), send('second', 0)])
    expect(line).toEqual(['first', 'second'])
  })

  it('shows the server that it waits for, whatever else goes on, and then where it is', async () => {
    const seen: string[] = []
    const lane = new Lane(snapshot(), null, { emit: (_id, _seq, body) => void (body.type === 'status' && seen.push(`${body.status} ${body.detail ?? ''}`)), changed() {}, createEngine: async () => engine })
    lane.setStatus('requesting', 'request #3')
    lane.setAway('Mac mini')
    lane.setStatus('streaming')
    lane.setAway(null)
    expect(seen).toEqual(['requesting request #3', 'away Mac mini', 'streaming '])
  })

  it('does not send a message that was interrupted while it waited for its server', async () => {
    const createEngine = (_lane: Lane, signal: AbortSignal) => new Promise<Engine>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error)))
    const lane = new Lane(snapshot(), null, { emit() {}, changed() {}, createEngine })
    const sent = lane.send('One.')
    await expect.poll(() => lane.snapshot.status).toBe('starting')
    lane.interrupt()
    await sent
    expect(lane.snapshot.status).toBe('idle')
    expect(lane.snapshot.items.map((item) => ('text' in item ? item.text : item.kind))).toEqual(['One.', 'Interrupted while it was waiting. The message was not sent.'])
  })

  it('says nothing of a build it does not know', async () => {
    const lane = new Lane(snapshot(), null, { emit() {}, changed() {}, createEngine: async () => engine })
    await lane.send('One.')
    expect(lane.snapshot.items).toEqual([{ kind: 'user', id: expect.any(String), text: 'One.', at: expect.any(Number) }])
  })
})
