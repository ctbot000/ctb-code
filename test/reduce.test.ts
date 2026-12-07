import { describe, expect, it } from 'vitest'
import { applyLaneEvent, coalesce, MAX_TRACE } from '@shared/reduce'
import type { LaneEventBody, LaneSnapshot } from '@shared/types'

// The reducer both processes use, and the batching that merges streamed text.

function lane(): LaneSnapshot {
  return {
    id: 'L1',
    profile: { id: 'p', label: 'P', description: '', engine: 'builtin', provider: 'openai', model: 'm', contextWindow: 1000, maxOutputTokens: 100 },
    workdir: '/w',
    isolation: 'shared',
    status: 'idle',
    phase: 'done',
    permissionMode: 'default',
    stepMode: false,
    items: [],
    trace: [],
    meters: { requests: 0, totals: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 }, costUsd: 0, contextUsed: 0, contextWindow: 1000 },
    pending: null,
    seq: 0
  } as LaneSnapshot
}

type Ev = { laneId: string; seq: number; from?: number; body: LaneEventBody }

const append = (seq: number, text: string, id = 'a1', field: 'text' | 'inputPreview' = 'text', laneId = 'L1'): Ev => ({
  laneId,
  seq,
  body: { type: 'item_append', id, field, text }
})

function fold(start: LaneSnapshot, events: Ev[]): LaneSnapshot {
  return events.reduce((s, e) => applyLaneEvent(s, e.body, e.seq), start)
}

describe('coalesce', () => {
  it('merges consecutive appends to the same field and remembers the first seq', () => {
    const merged = coalesce([append(1, 'Hel'), append(2, 'lo'), append(3, ', world')])
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ seq: 3, from: 1, body: { text: 'Hello, world' } })
  })

  it('keeps appends to different items, fields or lanes apart', () => {
    const events = [append(1, 'a'), append(2, 'b', 'a2'), append(3, 'c', 'a2', 'inputPreview'), append(4, 'd', 'a2', 'inputPreview', 'L2')]
    expect(coalesce(events)).toHaveLength(4)
  })

  it('folds to the same state as the events one by one', () => {
    const add: Ev = { laneId: 'L1', seq: 1, body: { type: 'item_add', item: { kind: 'assistant', id: 'a1', text: '', streaming: true } } }
    const patch: Ev = { laneId: 'L1', seq: 5, body: { type: 'item_patch', id: 'a1', patch: { streaming: false } } }
    const events = [add, append(2, 'one '), append(3, 'two '), append(4, 'three'), patch]
    const one = fold(lane(), events)
    const merged = fold(lane(), coalesce(events))
    expect(merged).toEqual(one)
    expect(merged.items[0]).toMatchObject({ text: 'one two three', streaming: false })
    expect(merged.seq).toBe(5)
  })
})

describe('applyLaneEvent', () => {
  it('ignores a patch for an unknown item but still advances seq', () => {
    const next = applyLaneEvent(lane(), { type: 'item_patch', id: 'nope', patch: {} }, 7)
    expect(next.items).toEqual([])
    expect(next.seq).toBe(7)
  })

  it(`keeps at most ${MAX_TRACE} trace entries, dropping the oldest`, () => {
    let state = lane()
    for (let i = 1; i <= MAX_TRACE + 5; i++) {
      state = applyLaneEvent(state, { type: 'trace', entry: { id: `t${i}`, seq: i, at: i, kind: 'note', title: `#${i}` } }, i)
    }
    expect(state.trace).toHaveLength(MAX_TRACE)
    expect(state.trace[0]!.title).toBe('#6')
    expect(state.trace.at(-1)!.title).toBe(`#${MAX_TRACE + 5}`)
  })
})
