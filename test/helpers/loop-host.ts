import type { TranscriptItem } from '@shared/types'
import type { LoopHost } from '../../src/main/agent/loop'

/** A LoopHost that keeps the transcript in a map and answers permission questions. */
export function recordingHost(answer: 'allow' | 'deny' = 'allow') {
  const items = new Map<string, TranscriptItem>()
  const asked: string[] = []
  let n = 0
  const host: LoopHost = {
    newId: () => `i${++n}`,
    addItem: (item) => void items.set(item.id, item),
    patchItem: (id, patch) => void items.set(id, { ...items.get(id)!, ...patch } as TranscriptItem),
    appendText: (id, field, text) => {
      const item = items.get(id) as Record<string, unknown>
      items.set(id, { ...item, [field]: String(item[field] ?? '') + text } as TranscriptItem)
    },
    setStatus: () => {},
    setPhase: () => {},
    setStep: () => {},
    trace: () => {},
    usage: () => {},
    askPermission: async (_itemId, prompt) => {
      asked.push(prompt.title)
      return { requestId: 'r', decision: answer }
    },
    gate: async () => {},
    setTodos: () => {},
    setContextWindow: () => {}
  }
  const notices = () => [...items.values()].flatMap((item) => (item.kind === 'notice' ? [item.text] : []))
  return { host, items, asked, notices }
}
