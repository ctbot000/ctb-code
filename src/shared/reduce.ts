import type { LaneEventBody, LaneSnapshot, TranscriptItem } from './types'

// One function folds a lane event into a lane snapshot. The main process uses
// it to keep the state it saves to disk; the renderer uses the same function
// to keep what it draws. Because both sides apply the same events in the same
// order (events carry a sequence number), they always agree.

/** The most trace entries a lane keeps; older ones are dropped. */
export const MAX_TRACE = 600

function findIndex(items: TranscriptItem[], id: string): number {
  // Recent items change most, so search from the end.
  for (let i = items.length - 1; i >= 0; i--) if (items[i]!.id === id) return i
  return -1
}

export function applyLaneEvent(lane: LaneSnapshot, body: LaneEventBody, seq: number): LaneSnapshot {
  switch (body.type) {
    case 'item_add':
      return { ...lane, seq, items: [...lane.items, body.item] }
    case 'item_patch': {
      const i = findIndex(lane.items, body.id)
      if (i < 0) return { ...lane, seq }
      const items = lane.items.slice()
      items[i] = { ...items[i]!, ...body.patch } as TranscriptItem
      return { ...lane, seq, items }
    }
    case 'item_append': {
      const i = findIndex(lane.items, body.id)
      if (i < 0) return { ...lane, seq }
      const items = lane.items.slice()
      const item = items[i]! as TranscriptItem & { text?: string; inputPreview?: string }
      items[i] = { ...item, [body.field]: (item[body.field] ?? '') + body.text } as TranscriptItem
      return { ...lane, seq, items }
    }
    case 'status':
      return { ...lane, seq, status: body.status, statusDetail: body.detail }
    case 'phase':
      return { ...lane, seq, phase: body.phase }
    case 'meters':
      return { ...lane, seq, meters: body.meters }
    case 'trace': {
      const trace = lane.trace.length >= MAX_TRACE ? lane.trace.slice(lane.trace.length - MAX_TRACE + 1) : lane.trace.slice()
      trace.push(body.entry)
      return { ...lane, seq, trace }
    }
    case 'pending':
      return { ...lane, seq, pending: body.pending }
    case 'settings':
      return { ...lane, seq, permissionMode: body.permissionMode, stepMode: body.stepMode }
  }
}

/**
 * Merge consecutive appends to the same item into one event, so a burst of
 * streamed tokens crosses the IPC bridge as one message instead of hundreds.
 */
export function coalesce<T extends { laneId: string; seq: number; from?: number; body: LaneEventBody }>(events: T[]): T[] {
  const out: T[] = []
  for (const event of events) {
    const last = out.at(-1)
    if (
      last &&
      last.laneId === event.laneId &&
      last.body.type === 'item_append' &&
      event.body.type === 'item_append' &&
      last.body.id === event.body.id &&
      last.body.field === event.body.field
    ) {
      out[out.length - 1] = { ...last, from: last.from ?? last.seq, seq: event.seq, body: { ...last.body, text: last.body.text + event.body.text } }
    } else {
      out.push(event)
    }
  }
  return out
}
