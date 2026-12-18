import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LaneSnapshot, TraceEntry } from '@shared/types'
import { appendTraceLog, readTraceLog, savedTrace, traceLogPath } from '../src/main/trace-log'

// A session's trace log: every entry, appended as the trace grows.

const entry = (n: number): TraceEntry => ({ id: `t${n}`, seq: n, at: n, kind: 'note', title: `#${n}`, data: { text: `line one\nline two of ${n}` } })

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ctb-trace-'))
  file = traceLogPath(join(dir, 's1.json'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('trace log', () => {
  it('sits beside the session file', () => {
    expect(traceLogPath('/d/s1.json')).toBe('/d/s1.trace.jsonl')
  })

  it('reads back every entry of every lane, in order, across appends', () => {
    appendTraceLog(file, [
      { lane: 'a', entry: entry(1) },
      { lane: 'b', entry: entry(1) }
    ])
    appendTraceLog(file, [])
    appendTraceLog(file, Array.from({ length: 500 }, (_, i) => ({ lane: 'a', entry: entry(i + 2) })))
    const log = readTraceLog(file)
    expect(log.get('a')!.map((e) => e.seq)).toEqual(Array.from({ length: 501 }, (_, i) => i + 1))
    expect(log.get('b')).toEqual([entry(1)])
    // One line per entry: line breaks inside an entry are escaped.
    expect(readFileSync(file, 'utf8').split('\n')).toHaveLength(503)
  })

  it('skips a line a crash cut short, and appends after it on a line of its own', () => {
    appendTraceLog(file, [{ lane: 'a', entry: entry(1) }])
    appendFileSync(file, JSON.stringify({ lane: 'a', entry: entry(2) }).slice(0, 30))
    appendTraceLog(file, [{ lane: 'a', entry: entry(3) }])
    expect(readTraceLog(file).get('a')!.map((e) => e.seq)).toEqual([1, 3])
  })

  it('reads nothing from a log that does not exist', () => {
    expect(readTraceLog(file).size).toBe(0)
  })

  it('falls back to the entries an older session file kept itself', () => {
    const snapshot = { id: 'a', trace: [entry(7)] } as LaneSnapshot
    expect(savedTrace(new Map(), snapshot)).toEqual([entry(7)])
    expect(savedTrace(new Map([['a', [entry(1)]]]), snapshot)).toEqual([entry(1)])
  })
})
