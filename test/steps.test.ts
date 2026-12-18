import { describe, expect, it } from 'vitest'
import type { LaneSnapshot, TraceEntry, TranscriptItem } from '@shared/types'
import type { Message } from '../src/main/agent/conversation'
import { markSteps, withStepMarkers } from '../src/main/agent/steps'

// Sessions saved before transcripts marked each model request get their
// markers back from the saved conversation.

const user = (id: string, at: number): TranscriptItem => ({ kind: 'user', id, text: id, at })
const thought = (id: string): TranscriptItem => ({ kind: 'thinking', id, text: 'hm' })
const said = (id: string): TranscriptItem => ({ kind: 'assistant', id, text: 'ok' })
const tool = (id: string): TranscriptItem => ({ kind: 'tool', id, callId: `streamed-${id}`, name: 'Read', input: {}, status: 'done' })
const notice = (id: string): TranscriptItem => ({ kind: 'notice', id, level: 'info', text: 'Context nearly full' })
const turn = (id: string, steps: number): TranscriptItem => ({
  kind: 'turn',
  id,
  stats: { steps, toolCalls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, costUsd: 0, durationMs: 0, stopReason: 'stop' }
})

const prompt = (text: string): Message => ({ role: 'user', blocks: [{ type: 'text', text }] })
const answer = (calls: string[], text = ''): Message => ({
  role: 'assistant',
  blocks: [...(text ? [{ type: 'text' as const, text }] : []), ...calls.map((id) => ({ type: 'tool_call' as const, id, name: 'Read', input: {} }))]
})
const results = (calls: string[], reminder = false): Message => ({
  role: 'user',
  blocks: [...calls.map((callId) => ({ type: 'tool_result' as const, callId, name: 'Read', content: '…' })), ...(reminder ? [{ type: 'text' as const, text: '[CTB Code: 5 requests left]' }] : [])]
})

// Two turns: three requests (two calls, one call, the answer), then two.
const items: TranscriptItem[] = [
  user('u1', 1000),
  thought('t1'),
  said('s1'),
  tool('a'),
  tool('b'),
  notice('n1'),
  tool('c'),
  said('s2'),
  turn('end1', 3),
  user('u2', 5000),
  thought('t2'),
  tool('d'),
  said('s3'),
  turn('end2', 2)
]
const history: Message[] = [
  prompt('u1'),
  answer(['a', 'b'], 'reading'),
  results(['a', 'b']),
  answer(['c']),
  results(['c'], true),
  answer([], 'done'),
  prompt('u2'),
  answer(['d']),
  results(['d']),
  answer([], 'done')
]

const shape = (list: TranscriptItem[]) => list.map((i) => (i.kind === 'step' ? `#${i.step}` : i.id))

describe('markSteps', () => {
  it('puts a marker before each request, after the last call of the one before', () => {
    expect(shape(markSteps(items, history))).toEqual(
      ['u1', '#1', 't1', 's1', 'a', 'b', '#2', 'n1', 'c', '#3', 's2', 'end1', 'u2', '#1', 't2', 'd', '#2', 's3', 'end2']
    )
  })

  it("takes each request's tokens and time from the trace of its own turn", () => {
    const at = (time: number, step: number, rest: Partial<TraceEntry>): TraceEntry => ({ id: `${time}`, seq: time, at: time, kind: 'note', step, title: '', ...rest })
    const trace = [
      at(1500, 2, { title: 'Streamed answer #2 in 900 ms', durationMs: 900 }),
      at(1600, 2, { title: 'Answer #2: tool_calls', data: { usage: { inputTokens: 100, cacheReadTokens: 50, cacheWriteTokens: 0, outputTokens: 7 } } }),
      at(6000, 2, { title: 'Answer #2: stop', data: { usage: { inputTokens: 999, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1 } } })
    ]
    const marked = markSteps(items, history, trace).filter((i) => i.kind === 'step')
    expect(marked[1]).toMatchObject({ step: 2, promptTokens: 150, outputTokens: 7, durationMs: 900 })
    expect(marked[0]).not.toHaveProperty('promptTokens')
    expect(marked[4]).toMatchObject({ step: 2, promptTokens: 999, outputTokens: 1 })
  })

  it('leaves notices from getting ready before the first request', () => {
    const ready = [items[0]!, notice('ready'), ...items.slice(1)]
    expect(shape(markSteps(ready, history)).slice(0, 4)).toEqual(['u1', 'ready', '#1', 't1'])
  })

  it('leaves a turn unmarked when its calls do not add up', () => {
    const missing = items.filter((i) => i.id !== 'd')
    expect(shape(markSteps(missing, history)).slice(11)).toEqual(['end1', 'u2', 't2', 's3', 'end2'])
    expect(shape(markSteps(missing, history)).slice(0, 4)).toEqual(['u1', '#1', 't1', 's1'])
  })

  it('lines turns up from the end when the conversation was compacted', () => {
    const compacted: Message[] = [prompt('[This conversation was compacted…]'), ...history.slice(6)]
    expect(shape(markSteps(items, compacted))).toEqual(
      ['u1', 't1', 's1', 'a', 'b', 'n1', 'c', 's2', 'end1', 'u2', '#1', 't2', 'd', '#2', 's3', 'end2']
    )
  })
})

describe('withStepMarkers', () => {
  const lane = (list: TranscriptItem[]) => ({ items: list, trace: [] }) as unknown as LaneSnapshot

  it('marks a lane saved without markers, and only that', () => {
    expect(withStepMarkers(lane(items), { history }).items.filter((i) => i.kind === 'step')).toHaveLength(5)
    const marked = lane(markSteps(items, history))
    expect(withStepMarkers(marked, { history })).toBe(marked)
    expect(withStepMarkers(lane(items), { sessionId: 'claude' })).toEqual(lane(items))
    expect(withStepMarkers(lane(items), { history: ['not a message'] })).toEqual(lane(items))
  })
})
