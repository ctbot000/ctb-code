import type { LaneSnapshot, TraceEntry, TranscriptItem } from '@shared/types'
import type { Message } from './conversation'

// A transcript marks where each model request began, with a 'step' item the
// engine adds as the request goes out. Sessions saved before that have none,
// but the built-in loop saved its conversation too, and the conversation says
// how many tool calls each answer made: enough to put the markers back.
//
// scripts/export-session.mjs imports this file as it is (Node strips the
// types), so it may import types only.

/** The lane with a marker before each model request, rebuilt if it was saved without them. */
export function withStepMarkers(snapshot: LaneSnapshot, engineState: unknown): LaneSnapshot {
  if (snapshot.items.some((item) => item.kind === 'step')) return snapshot
  const history = (engineState as { history?: unknown } | null | undefined)?.history
  // Opening a session must never fail over this: anything unexpected leaves it as it was.
  if (!Array.isArray(history) || history.length === 0 || !history.every(isMessage)) return snapshot
  return { ...snapshot, items: markSteps(snapshot.items, history, snapshot.trace) }
}

function isMessage(value: unknown): value is Message {
  const message = value as Partial<Message> | null
  return Boolean(message) && (message!.role === 'user' || message!.role === 'assistant') && Array.isArray(message!.blocks)
}

/**
 * Put back a marker where each model request began. Every answer but a
 * turn's last ends in tool calls, so the item after an answer's last call
 * starts the next request. A turn whose calls do not add up to the
 * conversation's is left unmarked rather than marked wrong. The trace, where
 * it still reaches, gives each request its tokens and time.
 */
export function markSteps(items: TranscriptItem[], history: Message[], trace: TraceEntry[] = []): TranscriptItem[] {
  const turns = callsPerAnswer(history)
  const starts = items.flatMap((item, i) => (item.kind === 'user' ? [i] : []))
  // A compacted conversation has lost its first turns: line them up from the end.
  const offset = turns.length - starts.length
  const out = items.slice(0, starts[0] ?? items.length)
  starts.forEach((start, t) => {
    const turn = items.slice(start, starts[t + 1] ?? items.length)
    const calls = turns[t + offset]
    const until = (items[starts[t + 1]!] as { at?: number } | undefined)?.at ?? Infinity
    const numbers = calls ? numbersFrom(trace.filter((e) => e.at >= (turn[0] as { at: number }).at && e.at < until)) : new Map()
    out.push(...((calls && markTurn(turn, calls, numbers)) || turn))
  })
  return out
}

/** For each turn of the conversation, the number of tool calls in each of its answers. */
function callsPerAnswer(history: Message[]): number[][] {
  const turns: number[][] = []
  for (const message of history) {
    if (message.role === 'assistant') turns.at(-1)?.push(message.blocks.filter((b) => b.type === 'tool_call').length)
    else if (!message.blocks.some((b) => b.type === 'tool_result')) turns.push([])
  }
  return turns
}

type Numbers = Pick<Extract<TranscriptItem, { kind: 'step' }>, 'promptTokens' | 'outputTokens' | 'durationMs'>

/** Each request's tokens and time, from the loop's "Answer #n" and "Streamed answer #n" trace notes. */
function numbersFrom(trace: TraceEntry[]): Map<number, Numbers> {
  const numbers = new Map<number, Numbers>()
  for (const entry of trace) {
    if (entry.kind !== 'note' || !entry.step) continue
    const known = numbers.get(entry.step) ?? {}
    const usage = (entry.data as { usage?: Record<string, number> } | undefined)?.usage
    if (usage) {
      known.promptTokens = (usage['inputTokens'] ?? 0) + (usage['cacheReadTokens'] ?? 0) + (usage['cacheWriteTokens'] ?? 0)
      known.outputTokens = usage['outputTokens'] ?? 0
    } else if (entry.title.startsWith('Streamed answer') && entry.durationMs !== undefined) {
      known.durationMs = entry.durationMs
    }
    numbers.set(entry.step, known)
  }
  return numbers
}

function markTurn(turn: TranscriptItem[], calls: number[], numbers: Map<number, Numbers>): TranscriptItem[] | null {
  const tools = turn.filter((item) => item.kind === 'tool').length
  const summary = turn.find((item) => item.kind === 'turn')
  if (calls.length === 0 || tools !== calls.reduce((a, b) => a + b, 0)) return null
  if (summary?.kind === 'turn' && summary.stats.steps !== calls.length) return null

  const user = turn[0]!
  const marker = (step: number): TranscriptItem => ({ kind: 'step', id: `${user.id}-step-${step}`, step, ...numbers.get(step) })
  const out: TranscriptItem[] = [user]
  let step = 0
  let left = 0
  let next = true
  for (const item of turn.slice(1)) {
    // Notices before the first request came from getting ready (the model's window, compacting).
    if (next && item.kind !== 'turn' && (step > 0 || item.kind !== 'notice')) {
      step++
      out.push(marker(step))
      left = calls[step - 1]!
      next = false
    }
    out.push(item)
    if (item.kind === 'tool' && --left === 0 && step < calls.length) next = true
  }
  return step === calls.length ? out : null
}
