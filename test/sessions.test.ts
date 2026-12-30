import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES, emptyUsage } from '@shared/models'
import type { LaneSnapshot, TraceEntry, TranscriptItem } from '@shared/types'
import type { Lane } from '../src/main/lane'
import { SessionManager } from '../src/main/sessions'
import type { SettingsStore } from '../src/main/settings'
import { readTraceLog } from '../src/main/trace-log'
import { LOCAL, LOCAL_MODEL } from './helpers/local-profiles'
import { startMockOllama, type MockOllama } from './helpers/mock-ollama'

// Saving a session: its trace goes, whole, to the trace log beside the
// session file, and only the entries the log lacks are appended. And lanes on
// one local model: they agree on its window.

// A lane whose server is gone asks for it every five seconds. Here, that is every twentieth of one.
vi.mock('node:timers/promises', async (original) => {
  const real = await original<typeof import('node:timers/promises')>()
  return { ...real, setTimeout: (ms: number, value: unknown, options: object) => real.setTimeout(ms / 100, value, options) }
})

const entry = (n: number): TraceEntry => ({ id: `t${n}`, seq: n, at: n, kind: 'note', title: `#${n}` })

let dir: string
const opened: SessionManager[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ctb-sessions-'))
})
afterEach(() => {
  // A session saves itself a moment later, by then into a folder that is gone.
  for (const sessions of opened.splice(0)) sessions.flushAll()
  rmSync(dir, { recursive: true, force: true })
})

function writeOldSession(trace: TraceEntry[]): void {
  const snapshot: LaneSnapshot = {
    id: 'l1',
    profile: DEFAULT_PROFILES[0]!,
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

let ollama: MockOllama
afterEach(() => ollama?.close())

/** Sessions with these windows to choose from, one profile for each; and a way to send lanes one message at once. */
function setUp(windows: Record<string, number>, more: object = {}) {
  const profiles = Object.entries(windows).map(([id, contextWindow]) => ({ ...LOCAL, id, contextWindow, baseUrl: ollama.url }))
  const settings = { get: () => ({ maxStepsPerTurn: 5, ollamaUrl: ollama.url, servers: [], profiles, ...more }), profile: (id: string) => profiles.find((p) => p.id === id) }
  const sessions = new SessionManager(dir, settings as unknown as SettingsStore, () => undefined)
  opened.push(sessions)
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

describe('step mode', () => {
  /** A lane that reads two files in one answer and then says "Done.", paused before its first request. */
  async function paused() {
    writeFileSync(join(dir, 'a.txt'), 'a')
    const read = { function: { name: 'Read', arguments: { file_path: 'a.txt' } } }
    ollama = await startMockOllama({ [LOCAL_MODEL]: {} }, undefined, ({ messages }) => (messages.at(-1).role === 'tool' ? { content: 'Done.' } : { tool_calls: [read, read] }))
    const { sessions, start } = setUp({ one: 32768 })
    const id = await start('one')
    const lane = () => sessions.open(id).lanes[0]!
    sessions.setStepMode(id, lane().id, true)
    sessions.sendPrompt(id, [lane().id], 'Read it twice.')
    const pause = async (title: string) => {
      await expect.poll(() => lane().pending?.title).toBe(title)
      return lane().pending!.gateId
    }
    return { sessions, id, lane, pause, step: async (title: string) => sessions.step(id, lane().id, await pause(title)) }
  }

  it('pauses before each request and each call, also for calls that run side by side', async () => {
    const { lane, step } = await paused()
    await step('Request #1 to qwen4:8b')
    // Both ask at once. One used to take the other's place, and the lane never went on.
    await step('Run Read a.txt')
    await step('Run Read a.txt')
    await step('Request #2 to qwen4:8b')
    await expect.poll(() => lane().items.at(-1)?.kind).toBe('turn')
    expect(lane().items.flatMap((i) => (i.kind === 'tool' ? [i.status] : []))).toEqual(['done', 'done'])
  })

  it('ends when it is interrupted, or turned off, while two calls wait', async () => {
    const { sessions, id, lane, pause, step } = await paused()
    await step('Request #1 to qwen4:8b')
    await pause('Run Read a.txt')
    sessions.interrupt(id, lane().id)
    await expect.poll(() => lane().status).toBe('idle')
    expect(lane().pending).toBeNull()

    sessions.sendPrompt(id, [lane().id], 'Again.')
    await pause('Request #1 to qwen4:8b')
    sessions.setStepMode(id, lane().id, false)
    await expect.poll(() => lane().items.at(-1)?.kind).toBe('turn')
    await expect.poll(() => lane().status).toBe('idle')
  })
})

it('takes a limit that you change in Settings with the next message', async () => {
  writeFileSync(join(dir, 'a.txt'), 'a')
  ollama = await startMockOllama({ [LOCAL_MODEL]: {} }, undefined, () => ({ tool_calls: [{ function: { name: 'Read', arguments: { file_path: 'a.txt' } } }] }))
  const limit = { maxStepsPerTurn: 2 }
  const { sessions, start, ask } = setUp({ one: 32768 }, limit)
  const id = await start('one')
  const lane = sessions.open(id).lanes[0]!.id
  expect(await ask(id, [lane], 'Go')).toHaveLength(2)
  limit.maxStepsPerTurn = 3
  expect(await ask(id, [lane], 'Go on')).toHaveLength(3)
})

describe('lanes on one local model', () => {
  it('ask for one window, also when a lane that needs more joins later', async () => {
    ollama = await startMockOllama({ [LOCAL_MODEL]: {} })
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

  /** Lanes that run a command and then say "Done.", with what each request was about, in the order they came. */
  async function twoAtWork(lanesTakeTurns: boolean) {
    ollama = await startMockOllama({ [LOCAL_MODEL]: {} }, undefined, ({ messages }) =>
      messages.at(-1).role === 'tool' ? { content: 'Done.' } : { tool_calls: [{ function: { name: 'Bash', arguments: { command: 'sleep 0.2' } } }] }
    )
    const { sessions, start } = setUp({ one: 32768, two: 32768 }, { lanesTakeTurns })
    const id = await start('one', 'two')
    const lane = (n: number) => sessions.open(id).lanes[n]!
    const said = (n: number) => lane(n).items.flatMap((i) => (i.kind === 'notice' ? [i.text] : []))
    return {
      sessions,
      id,
      lane,
      said,
      send: () => sessions.sendPrompt(id, [lane(0).id, lane(1).id], 'Go'),
      done: (n: number) => expect.poll(() => lane(n).items.at(-1)?.kind).toBe('turn'),
      permission: async (n: number) => {
        await expect.poll(() => lane(n).status).toBe('awaiting_permission')
        const item = lane(n).items.at(-1) as Extract<TranscriptItem, { kind: 'tool' }>
        return () => sessions.respond(id, lane(n).id, { requestId: item.permission!.requestId, decision: 'allow' })
      }
    }
  }
  /** How many messages each request had: 2 for a lane's first, 4 for its second. */
  const lengths = () => ollama.requests.map(({ body }) => body.messages.length)

  it('work one after the other, so that none waits for another at every step', async () => {
    const { sessions, id, lane, said, send, done } = await twoAtWork(true)
    for (const n of [0, 1]) await sessions.setPermissionMode(id, lane(n).id, 'bypassPermissions')
    send()
    await expect.poll(() => lane(1).status).toBe('waiting')
    expect(lane(1).statusDetail).toBe(`after ${lane(0).profile.label}`)
    await done(1)
    expect(lengths()).toEqual([2, 4, 2, 4])
    expect(said(0)).not.toContainEqual(expect.stringContaining('one request at a time'))
    expect(said(1)).toEqual(expect.arrayContaining([expect.stringContaining(`This lane takes its turn after ${lane(0).profile.label}. Both run on ${LOCAL_MODEL}`)]))
  })

  it('let the next one in while they wait for you', async () => {
    const { send, done, permission } = await twoAtWork(true)
    send()
    const first = await permission(0)
    const second = await permission(1)
    expect(lengths()).toEqual([2, 2])
    second()
    await done(1)
    first()
    await done(0)
    expect(lengths()).toEqual([2, 2, 4, 4])
  })

  it('leave a message unsent that is interrupted while it waits', async () => {
    const { sessions, id, lane, said, send, done } = await twoAtWork(true)
    await sessions.setPermissionMode(id, lane(0).id, 'bypassPermissions')
    send()
    await expect.poll(() => lane(1).status).toBe('waiting')
    sessions.interrupt(id, lane(1).id)
    await expect.poll(() => lane(1).status).toBe('idle')
    expect(said(1).at(-1)).toBe('Interrupted while it was waiting. The message was not sent.')
    await done(0)
    expect(lengths()).toEqual([2, 4])
  })

  it('keep their places while their server is gone', async () => {
    const { sessions, id, lane, said, send, done } = await twoAtWork(true)
    for (const n of [0, 1]) await sessions.setPermissionMode(id, lane(n).id, 'bypassPermissions')
    const port = Number(new URL(ollama.url).port)
    await ollama.close()
    send()
    await expect.poll(() => lane(0).status).toBe('away')
    expect([lane(0).statusDetail, lane(1).status]).toEqual(['127.0.0.1', 'waiting'])
    expect(said(0).at(-1)).toBe(`No server runs at port ${port} of this computer. This lane waits for it, and then goes on by itself.`)
    ollama = await startMockOllama({ [LOCAL_MODEL]: {} }, undefined, undefined, port)
    await done(0)
    await done(1)
    expect(lengths()).toEqual([2, 2])
  })

  it('share the model instead when Settings say so', async () => {
    const { sessions, id, lane, send, done } = await twoAtWork(false)
    for (const n of [0, 1]) await sessions.setPermissionMode(id, lane(n).id, 'bypassPermissions')
    send()
    await done(0)
    await done(1)
    expect(lengths()).toEqual([2, 2, 4, 4])
  })

  it('may still edit what they had read when their window grows', async () => {
    writeFileSync(join(dir, 'notes.txt'), 'one\n')
    const call = (name: string, args: object) => ({ tool_calls: [{ function: { name, arguments: { file_path: 'notes.txt', ...args } } }] })
    ollama = await startMockOllama({ [LOCAL_MODEL]: {} }, undefined, ({ messages }) => {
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
