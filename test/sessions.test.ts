import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PROFILES, emptyUsage } from '@shared/models'
import type { LaneSnapshot, TraceEntry } from '@shared/types'
import type { Lane } from '../src/main/lane'
import { SessionManager } from '../src/main/sessions'
import type { SettingsStore } from '../src/main/settings'
import { readTraceLog } from '../src/main/trace-log'
import { startMockOllama, type MockOllama } from './helpers/mock-ollama'

// Saving a session: its trace goes, whole, to the trace log beside the
// session file, and only the entries the log lacks are appended. And lanes on
// one local model: they agree on its window.

const entry = (n: number): TraceEntry => ({ id: `t${n}`, seq: n, at: n, kind: 'note', title: `#${n}` })

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ctb-sessions-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function writeOldSession(trace: TraceEntry[]): void {
  const snapshot: LaneSnapshot = {
    id: 'l1',
    profile: DEFAULT_PROFILES[1]!,
    workdir: dir,
    isolation: 'shared',
    status: 'idle',
    phase: 'done',
    permissionMode: 'default',
    stepMode: false,
    items: [],
    trace,
    meters: { contextUsed: 0, contextWindow: 1000, totals: emptyUsage(), costUsd: 0, requests: 0 },
    pending: null,
    seq: trace.length
  }
  const saved = { version: 1, id: 's1', title: 'T', folder: dir, createdAt: 1, updatedAt: 2, lanes: [{ snapshot, workdir: { path: dir, isolation: 'shared', isGitRepo: false }, engineState: null }] }
  writeFileSync(join(dir, 's1.json'), JSON.stringify(saved))
}

const manager = () => new SessionManager(dir, {} as SettingsStore, () => undefined)
const laneOf = (sessions: SessionManager) => (sessions as unknown as { load(id: string): { lanes: Map<string, { lane: Lane }> } }).load('s1').lanes.get('l1')!.lane
const savedFile = () => JSON.parse(readFileSync(join(dir, 's1.json'), 'utf8')) as { lanes: { snapshot: LaneSnapshot }[] }

describe('saving the trace', () => {
  it('moves an older file’s trace to the log, then appends only new entries, and keeps them all', async () => {
    writeOldSession(Array.from({ length: 200 }, (_, i) => entry(i + 1)))
    const first = manager()
    expect(first.open('s1').lanes[0]!.trace).toHaveLength(200)
    first.rename('s1', 'Renamed')
    first.flushAll()
    expect(savedFile().lanes[0]!.snapshot.trace).toEqual([])
    expect(readTraceLog(join(dir, 's1.trace.jsonl')).get('l1')).toHaveLength(200)

    const lane = laneOf(first)
    for (let i = 0; i < 150; i++) lane.trace({ kind: 'note', title: `new ${i}` })
    first.flushAll()
    const logged = readTraceLog(join(dir, 's1.trace.jsonl')).get('l1')!
    expect(logged).toHaveLength(350)
    expect(logged.map((e) => e.seq)).toEqual(Array.from({ length: 350 }, (_, i) => i + 1))

    const again = manager().open('s1').lanes[0]!.trace
    expect(again).toHaveLength(350)
    expect(again.at(-1)!.title).toBe('new 149')

    await first.delete('s1')
    expect(existsSync(join(dir, 's1.json'))).toBe(false)
    expect(existsSync(join(dir, 's1.trace.jsonl'))).toBe(false)
  })
})

describe('lanes on one local model', () => {
  let ollama: MockOllama
  afterEach(() => ollama.close())

  /** Sessions with these windows to choose from, one profile for each; and a way to send lanes one message at once. */
  function setUp(windows: Record<string, number>) {
    const local = DEFAULT_PROFILES.find((p) => p.id === 'local-ornith-1.5')!
    const profiles = Object.entries(windows).map(([id, contextWindow]) => ({ ...local, id, contextWindow, baseUrl: ollama.url }))
    const settings = { get: () => ({ maxStepsPerTurn: 5, ollamaUrl: ollama.url, profiles }), profile: (id: string) => profiles.find((p) => p.id === id) }
    const sessions = new SessionManager(dir, settings as unknown as SettingsStore, () => undefined)
    return {
      sessions,
      start: async (...profileIds: string[]) => (await sessions.create({ folder: dir, profileIds, isolation: 'shared', permissionMode: 'acceptEdits' })).id,
      /** The window and the messages of each request that came of it. */
      ask: async (id: string, laneIds: string[], text: string) => {
        const before = ollama.requests.length
        sessions.sendPrompt(id, laneIds, text)
        await expect.poll(() => sessions.open(id).lanes.filter((l) => laneIds.includes(l.id)).map((l) => l.items.at(-1)?.kind)).toEqual(laneIds.map(() => 'turn'))
        return ollama.requests.slice(before).map(({ body }) => `${body.options.num_ctx} ${body.messages.map((m: { role: string }) => m.role).join(' ')}`)
      }
    }
  }

  it('ask for one window, also when a lane that needs more joins later', async () => {
    ollama = await startMockOllama({ 'ornith-1.5:9b': {} })
    const { sessions, start, ask } = setUp({ some: 32768, more: 49152, most: 65536 })
    const id = await start('some', 'more')
    const lanes = () => sessions.open(id).lanes
    const windows = () => lanes().map((l) => l.meters.contextWindow)
    const notices = (n: number) => lanes()[n]!.items.flatMap((i) => (i.kind === 'notice' && i.text.startsWith('This lane gets') ? [i.text] : []))
    const [first, second] = lanes().map((l) => l.id) as [string, string]
    expect(await ask(id, [first], 'Hi')).toEqual(['49152 system user'])
    expect(await ask(id, [second], 'Hi')).toEqual(['49152 system user'])
    expect(notices(0)).toEqual([expect.stringContaining('This lane gets a window of 49,152 tokens')])
    expect(notices(1)).toEqual([])
    expect(windows()).toEqual([49152, 49152])

    // A lane that needs more joins: the others follow with the same message, and go on with their conversation.
    const third = (await sessions.addLane(id, 'most')).id
    expect((await ask(id, [first, second, third], 'Go on')).sort()).toEqual(['65536 system user', '65536 system user assistant user', '65536 system user assistant user'])
    expect(windows()).toEqual([65536, 65536, 65536])
    expect(await ask(id, [first], 'And on')).toEqual(['65536 system user assistant user assistant user'])
    expect(notices(0)).toHaveLength(2)

    // It leaves again: the others keep what they have, and a lane that joins them gets as much.
    await sessions.removeLane(id, third)
    const fourth = (await sessions.addLane(id, 'some')).id
    expect(await ask(id, [first], 'Still there?')).toEqual([expect.stringMatching(/^65536 /)])
    expect(await ask(id, [fourth], 'Hi')).toEqual(['65536 system user'])
  })

  it('may still edit what they had read when their window grows', async () => {
    writeFileSync(join(dir, 'notes.txt'), 'one\n')
    const call = (name: string, args: object) => ({ tool_calls: [{ function: { name, arguments: { file_path: 'notes.txt', ...args } } }] })
    ollama = await startMockOllama({ 'ornith-1.5:9b': {} }, undefined, ({ messages }) => {
      const { role, content } = messages.at(-1)
      if (role === 'tool') return { content: 'Done.' }
      return content.includes('Read') ? call('Read', {}) : call('Edit', { old_string: 'one', new_string: 'two' })
    })
    const { sessions, start, ask } = setUp({ some: 32768, most: 65536 })
    const id = await start('some')
    const [first] = sessions.open(id).lanes.map((l) => l.id) as [string]
    expect(await ask(id, [first], 'Read it.')).toEqual(['32768 system user', '32768 system user assistant tool'])
    await sessions.addLane(id, 'most')
    expect((await ask(id, [first], 'Change it.'))[0]).toMatch(/^65536 /)
    expect(readFileSync(join(dir, 'notes.txt'), 'utf8')).toBe('two\n')
  })
})
