import type { StreamSink } from './types'

// Small open models often *write* a tool call as text instead of producing a
// structured one:
//
//   {"name": "Read", "arguments": {"file_path": "src/app.ts"}}
//
// The server's parser expects its own template, finds no call, and reports an
// ordinary answer with finish_reason "stop". The agent would then stop,
// thinking the model was done. This module recovers such calls, but only for
// tools the request actually declared, so ordinary JSON in prose is left alone.
// Malformed JSON is refused rather than repaired: a half-guessed call could
// write the wrong file or run the wrong command.

export interface RecoveredCall {
  name: string
  input: Record<string, unknown>
}

/** Every balanced top-level `{...}` span in `text`, as [start, end) pairs. */
export function findJsonObjectSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    // Quotes only matter inside an object: prose around it may hold stray ones.
    if (depth > 0) {
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === '\\' && inString) {
        escaped = true
        continue
      }
      if (ch === '"') {
        inString = !inString
        continue
      }
      if (inString) continue
    }
    if (ch === '{') {
      if (depth === 0) start = i
      depth++
    } else if (ch === '}' && depth > 0) {
      depth--
      if (depth === 0 && start !== -1) {
        spans.push([start, i + 1])
        start = -1
      }
    }
  }
  return spans
}

/**
 * Parse a tool call's arguments. Accepts the JSON wrapped in a code fence or
 * prose (common with small models); returns an error for anything that is not
 * one valid JSON object.
 */
export function parseArguments(raw: unknown): { input: Record<string, unknown> } | { error: string } {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { input: raw as Record<string, unknown> }
  if (typeof raw !== 'string') return { error: 'arguments are not a JSON object' }
  const text = raw.trim()
  if (!text) return { input: {} }
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { input: parsed as Record<string, unknown> }
    return { error: 'arguments are JSON but not an object' }
  } catch {
    const spans = findJsonObjectSpans(text)
    if (spans.length === 1) {
      const [from, to] = spans[0]!
      try {
        return { input: JSON.parse(text.slice(from, to)) as Record<string, unknown> }
      } catch {
        /* fall through */
      }
    }
    return { error: 'arguments are not valid JSON' }
  }
}

export function recoverTextToolCalls(
  text: string,
  knownTools: Set<string>
): { calls: RecoveredCall[]; remainingText: string } {
  if (!text.includes('{')) return { calls: [], remainingText: text }
  const calls: RecoveredCall[] = []
  const consumed: Array<[number, number]> = []
  for (const [from, to] of findJsonObjectSpans(text)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(text.slice(from, to))
    } catch {
      continue
    }
    if (!parsed || typeof parsed !== 'object') continue
    const record = parsed as Record<string, unknown>
    const fn = record['function']
    const name =
      record['name'] ?? record['tool'] ?? (fn && typeof fn === 'object' ? (fn as Record<string, unknown>)['name'] : fn)
    if (typeof name !== 'string' || !knownTools.has(name)) continue
    const rawArgs =
      record['arguments'] ??
      record['parameters'] ??
      record['input'] ??
      (fn && typeof fn === 'object' ? (fn as Record<string, unknown>)['arguments'] : undefined) ??
      {}
    const args = parseArguments(rawArgs)
    if ('error' in args) continue
    calls.push({ name, input: args.input })
    consumed.push([from, to])
  }
  if (calls.length === 0) return { calls: [], remainingText: text }
  let remaining = ''
  let cursor = 0
  for (const [from, to] of consumed) {
    remaining += text.slice(cursor, from)
    cursor = to
  }
  remaining += text.slice(cursor)
  remaining = remaining
    .replace(/<\/?tool_call>/g, '')
    .replace(/```(?:json)?/g, '')
    .trim()
  return { calls, remainingText: remaining }
}

const THINK_OPEN = '<think>'
const THINK_CLOSE = '</think>'

/**
 * Splits streamed content into answer text and reasoning. Some servers put a
 * model's reasoning inside `<think>…</think>` in the content itself, and a tag
 * can be split across chunks, so this buffers the tail that might be a tag.
 *
 * It also holds back an answer that *starts* like a tool call (`{` or
 * `<tool_call>`), so raw JSON does not flash on screen before recovery decides
 * whether it was a call.
 */
export class ContentSplitter {
  answerText = ''
  thinkingText = ''
  heldBack = false
  private buffer = ''
  private inThink = false

  constructor(private readonly sink: Pick<StreamSink, 'text' | 'thinking'>) {}

  pushThinking(delta: string): void {
    this.thinkingText += delta
    this.sink.thinking(delta)
  }

  pushContent(delta: string): void {
    this.buffer += delta
    for (;;) {
      const tag = this.inThink ? THINK_CLOSE : THINK_OPEN
      const at = this.buffer.indexOf(tag)
      if (at !== -1) {
        this.emit(this.buffer.slice(0, at))
        this.buffer = this.buffer.slice(at + tag.length)
        this.inThink = !this.inThink
        continue
      }
      let hold = 0
      for (let k = Math.min(tag.length - 1, this.buffer.length); k > 0; k--) {
        if (tag.startsWith(this.buffer.slice(this.buffer.length - k))) {
          hold = k
          break
        }
      }
      if (this.buffer.length > hold) {
        this.emit(this.buffer.slice(0, this.buffer.length - hold))
        this.buffer = this.buffer.slice(this.buffer.length - hold)
      }
      return
    }
  }

  flush(): void {
    this.emit(this.buffer)
    this.buffer = ''
  }

  private emit(text: string): void {
    if (!text) return
    if (this.inThink) {
      this.thinkingText += text
      this.sink.thinking(text)
      return
    }
    this.answerText += text
    if (!this.heldBack) {
      const head = this.answerText.trimStart()
      if (head.startsWith('{') || head.startsWith('<tool_call>') || head.startsWith('```json')) this.heldBack = true
    }
    if (!this.heldBack) this.sink.text(text)
  }
}
