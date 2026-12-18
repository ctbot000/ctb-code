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

// Saving a session: its trace goes, whole, to the trace log beside the
// session file, and only the entries the log lacks are appended.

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
