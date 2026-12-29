// The numbers behind the book's charts, taken from a recorded session
// (docs/sessions/, scripts/export-session.mjs writes them): per lane, every
// model request of the turn with its prompt, what of it came from the cache,
// its timings, what its answer held and the tool calls it asked for, and the
// trims between them. The trims are replayed in the book's own figures
// (src/renderer/src/book/logic/trim.ts), so each lane also keeps what CTB
// Code's estimate counted: the answers' characters, the task, and the system
// prompt with the tool schemas. Where the trace has the request itself, there
// is also what it held, by who wrote it. A Claude Code lane that summed up its
// conversation also has each summary: how long it took, and what it says to do
// next.
//
//   node scripts/book-data.mjs 2026-12-16-daily-reward
//
// writes book/data/<name>.json. test/book.test.ts checks that it still
// matches the session it came from.
import { readFileSync, writeFileSync } from 'node:fs'

export function extractRun(recording) {
  return {
    note: 'Extracted by scripts/book-data.mjs from the recorded session. Do not edit by hand.',
    lanes: recording.session.lanes.map((lane) => extractLane(lane))
  }
}

function extractLane(lane) {
  const requests = []
  let current = null
  let noticed = false
  for (const item of lane.items) {
    if (item.kind === 'step') {
      current = {
        n: item.step,
        prompt: item.promptTokens ?? null,
        output: item.outputTokens ?? null,
        ms: item.durationMs == null ? null : Math.round(item.durationMs),
        cached: null,
        firstByteMs: null,
        readMs: null,
        writeMs: null,
        trimmedBefore: 0,
        said: { thinking: 0, text: 0, calls: 0 },
        reasoning: '',
        tools: []
      }
      requests.push(current)
    } else if (!current) {
      continue
    } else if (item.kind === 'thinking') {
      current.said.thinking += String(item.text ?? '').length
      current.reasoning += String(item.text ?? '')
    } else if (item.kind === 'assistant') {
      current.said.text += String(item.text ?? '').length
      if (current.learned !== undefined) current.learned += String(item.text ?? '')
    } else if (item.kind === 'tool') {
      // As estimateMessageTokens counts a call: its input as JSON, and its name.
      const input = typeof item.input === 'string' ? item.input : JSON.stringify(item.input ?? {})
      current.said.calls += input.length + item.name.length
      current.tools.push({
        name: item.name,
        label: toolLabel(item.name, item.input, lane.workdir),
        chars: String(item.result ?? '').length,
        error: Boolean(item.isError),
        // CTB Code's own loop: how long it ran, and why it was allowed to.
        ...(item.durationMs == null ? {} : { ms: Math.round(item.durationMs) }),
        ...(item.decision ? { why: item.decision } : {})
      })
    } else if (item.kind === 'notice') {
      // "Context nearly full: replaced 6 old tool results with short stubs…",
      // shown after the request begins and before it is sent.
      const match = /replaced (\d+) old tool result/.exec(String(item.text ?? ''))
      if (match) {
        current.trimmedBefore += Number(match[1])
        noticed = true
      }
      // "Context nearly full: before old results are removed, asked the model to…":
      // its answer says what it learned from them.
      if (/^Context nearly full: before old results are removed, asked the model/.test(String(item.text ?? ''))) current.learned = ''
    }
  }

  // The trace holds the newest entries only: what each request's response
  // said about its prompt, and the trims, placed before the request after
  // them. The transcript's notices name every trim, so they win.
  const bySeq = [...lane.trace].sort((a, b) => Number(a.seq) - Number(b.seq))
  const asked = new Set(lane.items.filter((item) => item.kind === 'user').map((item) => item.text))
  let pendingTrim = 0
  for (const entry of bySeq) {
    if (entry.kind === 'context') {
      const match = /Trimmed (\d+) old tool result/.exec(entry.title)
      if (match) pendingTrim += Number(match[1])
    } else if (entry.kind === 'request') {
      const request = requests.find((r) => r.n === Number(entry.step))
      if (request && !noticed) request.trimmedBefore = pendingTrim
      pendingTrim = 0
      // One that was sent again, shorter, counts as it was sent last.
      if (request && Array.isArray(entry.data?.body?.messages)) request.sent = sentOf(entry.data.body, asked)
    } else if (entry.kind === 'note') {
      const match = /^first token after (\d+) ms/.exec(entry.summary ?? '')
      const request = match && requests.find((r) => r.n === Number(entry.step))
      if (request) request.firstTokenMs = Number(match[1])
    } else if (entry.kind === 'response') {
      const request = requests.find((r) => r.n === Number(entry.step))
      if (!request) continue
      const data = entry.data ?? {}
      request.firstByteMs = data.headersMs == null ? null : Math.round(data.headersMs)
      const { prompt, output, ...usage } = usageOf(String(data.body ?? ''))
      Object.assign(request, usage)
      // The response's own count fills in a request the transcript has no numbers for.
      request.prompt ??= prompt ?? null
      request.output ??= output ?? null
    }
  }

  addSummaries(bySeq, requests)

  const turn = lane.items.find((item) => item.kind === 'turn')?.stats ?? {}
  // Claude Code says in its result how much of the output was thinking.
  const result = bySeq.findLast((entry) => entry.data?.type === 'result')?.data
  const task = lane.items.find((item) => item.kind === 'user')?.text ?? ''
  return {
    label: lane.profile.label,
    model: lane.profile.model,
    // Lanes that share a local model all get the largest window one of them needs: the meters have it.
    window: (lane.profile.engine === 'builtin' && lane.meters?.contextWindow) || lane.profile.contextWindow,
    task: task.length,
    fixed: fixedOf(bySeq.find((entry) => entry.kind === 'request' && entry.data?.body?.messages)?.data.body),
    stream: streamOf(bySeq.findLast((entry) => entry.kind === 'response')),
    turn: {
      requests: turn.steps,
      toolCalls: turn.toolCalls,
      input: turn.inputTokens,
      cacheRead: turn.cacheReadTokens,
      output: turn.outputTokens,
      reasoning: turn.reasoningTokens || (result?.usage?.output_tokens_details?.thinking_tokens ?? turn.reasoningTokens),
      costUsd: turn.costUsd,
      ms: turn.durationMs,
      stop: turn.stopReason
    },
    requests
  }
}

/**
 * Claude Code's summaries of the conversation, each on the request after it.
 * Its requests then also get the time from what was sent (last, when a server
 * did not answer at first) to the end of the answer, reading the prompt
 * included (`ms` begins with the answer), and how much of the prompt the server
 * had, where it says so.
 */
function addSummaries(entries, requests) {
  if (!entries.some((entry) => entry.data?.subtype === 'compact_boundary')) return
  const answers = []
  const results = new Map()
  let pending = null
  let sent = null
  let read = 0
  for (const entry of entries) {
    const { data } = entry
    if (entry.title.startsWith('▶') && data?.type === 'user') sent = entry.at
    if (!entry.title.startsWith('◀') || data?.parent_tool_use_id) continue
    if (data?.type === 'assistant') {
      if (answers.at(-1) !== data.message.id) {
        answers.push(data.message.id)
        const request = requests[answers.length - 1]
        if (request && pending) request.summary = pending
        pending = null
      }
      const request = requests[answers.length - 1]
      if (request) {
        request.fullMs = Math.round(entry.at - sent)
        request.cached ??= data.message.usage?.cache_read_input_tokens || null
      }
    } else if (data?.type === 'user') {
      const parts = Array.isArray(data.message.content) ? data.message.content : [{ type: 'text', text: String(data.message.content ?? '') }]
      const count = parts.filter((part) => part.type === 'tool_result').length
      if (count) results.set(data.uuid, count)
      read += count
      const text = parts.map((part) => part.text ?? '').join('')
      if (pending && text.startsWith('This session is being continued')) pending.says = saysNext(text)
      sent = entry.at
    } else if (data?.subtype === 'compact_boundary') {
      const meta = data.compact_metadata
      const kept = (meta.preserved_messages?.all_uuids ?? []).reduce((sum, uuid) => sum + (results.get(uuid) ?? 0), 0)
      pending = { ms: Math.round(meta.duration_ms), before: meta.pre_tokens, after: meta.post_tokens, results: read, kept, says: null }
      sent = entry.at
    } else if (data?.subtype === 'api_retry') {
      sent = entry.at + (data.retry_delay_ms ?? 0)
    }
  }
}

/** The sentence of a summary that says what to read or write next (null: none, or in the middle, which the trace leaves out of a long text). */
function saysNext(text) {
  const lines = text.split('If you need specific details from before')[0].split('\n')
  const line = lines.findLast((l) => /\b(continue reading|finish reading|read the remaining|start writing)\b/i.test(l))
  if (!line) return null
  const said = line.replace(/^[\s-]*(\*\*)?(Note: )?/, '').split(/(?<=\.)\s(?=[A-Z])/)[0]
  return said.length > 260 ? `${said.slice(0, 259).replace(/\s+\S*$/, '')}…` : said
}

/**
 * What a request to a model held, in characters: the system prompt, the tool
 * schemas, what you asked, the loop's own reminders, what the model had
 * written so far, and the tools' results. `stubs` is how many of the results
 * were down to a note that says what was there.
 */
function sentOf(body, asked) {
  const sent = { messages: body.messages.length, system: 0, tools: JSON.stringify(body.tools ?? []).length, task: 0, reminders: 0, model: 0, results: 0, stubs: 0 }
  for (const message of body.messages) {
    const text = String(message.content ?? '')
    if (message.role === 'system') sent.system += text.length
    else if (message.role === 'user') sent[asked.has(text) ? 'task' : 'reminders'] += text.length
    else if (message.role === 'tool') {
      sent.results += text.length
      if (/^\[Earlier output of [\s\S]* removed to save context/.test(text)) sent.stubs++
    } else sent.model += text.length + String(message.reasoning_content ?? '').length + (message.tool_calls ? JSON.stringify(message.tool_calls).length : 0)
  }
  return sent
}

/**
 * What CTB Code's estimate counts before the history, in its own tokens of
 * 3.5 characters: the system prompt and the tool schemas, as the loop holds
 * them ({ name, description, inputSchema }), read back from a request body.
 */
function fixedOf(body) {
  if (!body || typeof body !== 'object') return null
  const system = typeof body.system === 'string' ? body.system : (body.messages ?? []).find((m) => m.role === 'system')?.content
  if (typeof system !== 'string') return null
  const specs = (body.tools ?? []).map((t) => {
    const f = t.function ?? t
    return { name: f.name, description: f.description, inputSchema: f.parameters ?? f.input_schema }
  })
  return Math.ceil(system.length / 3.5) + Math.ceil(JSON.stringify(specs).length / 3.5)
}

/** A response as it streamed in: each chunk's piece of thinking, of text, or of a tool call. */
function streamOf(entry) {
  if (!entry) return null
  const chunks = []
  for (const line of String(entry.data?.body ?? '').split('\n')) {
    const text = line.startsWith('data: ') ? line.slice(6) : line
    if (!text.startsWith('{')) continue
    let chunk
    try {
      chunk = JSON.parse(text)
    } catch {
      continue
    }
    const delta = chunk.choices?.[0]?.delta ?? chunk.message ?? {}
    const thinking = delta.reasoning_content ?? delta.thinking
    if (thinking) chunks.push({ kind: 'thinking', text: thinking })
    if (delta.content) chunks.push({ kind: 'text', text: delta.content })
    for (const call of delta.tool_calls ?? []) {
      const fn = call.function ?? {}
      const args = typeof fn.arguments === 'string' ? fn.arguments : fn.arguments ? JSON.stringify(fn.arguments) : ''
      const piece = `${fn.name ?? ''}${args}`
      if (piece) chunks.push({ kind: 'call', text: piece })
    }
  }
  return { step: Number(entry.step), truncated: Boolean(entry.data?.truncated), chunks }
}

/** What a response's last chunk says about the prompt: Ollama's JSON line, or an OpenAI-style usage block. */
function usageOf(body) {
  for (const line of body.split('\n').reverse()) {
    const text = line.startsWith('data: ') ? line.slice(6) : line
    if (!text.startsWith('{')) continue
    let chunk
    try {
      chunk = JSON.parse(text)
    } catch {
      continue
    }
    if (chunk.done === true && chunk.prompt_eval_count != null) {
      return {
        prompt: chunk.prompt_eval_count,
        output: chunk.eval_count,
        cached: chunk.prompt_eval_cached_count ?? 0,
        readMs: Math.round(chunk.prompt_eval_duration / 1e6),
        writeMs: Math.round(chunk.eval_duration / 1e6)
      }
    }
    if (chunk.usage?.prompt_tokens != null) {
      return { prompt: chunk.usage.prompt_tokens, output: chunk.usage.completion_tokens, cached: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0 }
    }
  }
  return {}
}

/** A call in a few words: the file (from the lane's folder on; one outside it, by its name), the pattern or the command. */
function toolLabel(name, input, workdir) {
  let args = input
  if (typeof input === 'string') {
    try {
      args = JSON.parse(input)
    } catch {
      args = {}
    }
  }
  const own = (path) => (workdir && path?.startsWith(`${workdir}/`) ? path.slice(workdir.length + 1) : path?.replace(/^\/.*\//, '…/'))
  const pick = own(args?.file_path) ?? args?.pattern ?? args?.command ?? args?.path ?? ''
  const text = name === 'TodoWrite' ? 'the plan' : String(pick).replace(/\s+/g, ' ')
  return text.length > 90 ? `${text.slice(0, 89)}…` : text
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const name = process.argv[2]
  if (!name) {
    console.error('Usage: node scripts/book-data.mjs <session name in docs/sessions/>')
    process.exit(1)
  }
  const recording = JSON.parse(readFileSync(`docs/sessions/${name}.json`, 'utf8'))
  writeFileSync(`book/data/${name}.json`, `${JSON.stringify(extractRun(recording), null, 1)}\n`)
  console.log(`Wrote book/data/${name}.json`)
}
