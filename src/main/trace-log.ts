import { appendFileSync, closeSync, existsSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs'
import type { LaneSnapshot, TraceEntry } from '@shared/types'

// A session's trace lives beside its JSON file, in <id>.trace.jsonl: one line
// per entry, {"lane": <lane id>, "entry": {…}}, in the order recorded. The
// trace is most of what a session records (each request entry holds the whole
// conversation sent), and it only grows, so saving appends the new entries
// instead of rewriting the ones already on disk. Nothing is dropped.
//
// scripts/export-session.mjs imports this file as it is (Node strips the
// types), so besides Node's own modules it may import types only.

export interface TraceLine {
  lane: string
  entry: TraceEntry
}

/** <dir>/<id>.trace.jsonl for <dir>/<id>.json. */
export function traceLogPath(sessionFile: string): string {
  return sessionFile.replace(/\.json$/, '') + '.trace.jsonl'
}

/** Each lane's entries, by lane id. A line that does not parse, one a crash cut short, is skipped. */
export function readTraceLog(file: string): Map<string, TraceEntry[]> {
  const lanes = new Map<string, TraceEntry[]>()
  if (!existsSync(file)) return lanes
  // Split the bytes, not one string: a long session's log can outgrow the longest string V8 allows.
  const bytes = readFileSync(file)
  for (let start = 0; start < bytes.length; ) {
    let end = bytes.indexOf(10, start)
    if (end < 0) end = bytes.length
    if (end > start) {
      try {
        const { lane, entry } = JSON.parse(bytes.toString('utf8', start, end)) as TraceLine
        if (typeof lane === 'string' && entry) {
          const entries = lanes.get(lane)
          if (entries) entries.push(entry)
          else lanes.set(lane, [entry])
        }
      } catch {
        /* cut short: skip it */
      }
    }
    start = end + 1
  }
  return lanes
}

/** Add lines at the end. If a crash left the last line unfinished, the new ones start on a line of their own. */
export function appendTraceLog(file: string, lines: TraceLine[]): void {
  if (!lines.length) return
  const text = lines.map((line) => JSON.stringify(line) + '\n').join('')
  appendFileSync(file, (endsMidLine(file) ? '\n' : '') + text)
}

function endsMidLine(file: string): boolean {
  let fd: number
  try {
    fd = openSync(file, 'r')
  } catch {
    return false // no log yet
  }
  try {
    const size = fstatSync(fd).size
    if (size === 0) return false
    const last = Buffer.alloc(1)
    readSync(fd, last, 0, 1, size - 1)
    return last[0] !== 10
  } finally {
    closeSync(fd)
  }
}

/**
 * A saved lane's trace: its entries in the log, or, for a session saved
 * before there was a log, the entries its JSON file kept (the newest 200).
 */
export function savedTrace(log: Map<string, TraceEntry[]>, snapshot: LaneSnapshot): TraceEntry[] {
  return log.get(snapshot.id) ?? snapshot.trace ?? []
}
