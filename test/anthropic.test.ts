import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AgentLoop } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { AnthropicProvider } from '../src/main/providers/anthropic'
import { TOOLS } from '../src/main/tools'
import { recordingHost } from './helpers/loop-host'

// Claude's adapter against a stand-in for the Messages API: Server-Sent
// Events, a tool call's input in pieces.

/** One answer: a call to Write, its input as much of the JSON as is given, then why it stopped. */
function writeCall(json: string, stopReason: string): string {
  const events: Array<{ type: string } & Record<string, unknown>> = [
    { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name: 'Write', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: json } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 50 } },
    { type: 'message_stop' }
  ]
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
}

const DONE = [
  { type: 'message_start', message: { id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Done.' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 3 } },
  { type: 'message_stop' }
]
  .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
  .join('')

describe('a call that Claude did not finish', () => {
  // The SDK reads what there is of the input, and leaves out a text that has
  // no end: a call that looks as if the model had forgotten an argument.
  const half = '{"file_path":"half.js","content":"export const a = ['

  it.each(['max_tokens', 'model_context_window_exceeded'])('is not run when the answer stopped with %s', async (stopReason) => {
    const cwd = mkdtempSync(join(tmpdir(), 'ctb-anthropic-'))
    try {
      let requests = 0
      const fetch = (async () => new Response(++requests === 1 ? writeCall(half, stopReason) : DONE, { headers: { 'content-type': 'text/event-stream' } })) as typeof globalThis.fetch
      const recorded = recordingHost()
      const loop = new AgentLoop(
        {
          provider: new AnthropicProvider('claude-opus-5-6', { baseURL: 'http://127.0.0.1:1', apiKey: 'test', fetch }),
          tools: TOOLS,
          cwd,
          system: () => 'You are a test agent.',
          gate: new PermissionGate('acceptEdits'),
          maxSteps: 5,
          maxTokens: 1000,
          contextWindow: 200_000,
          env: process.env,
          canTrimHistory: true
        },
        recorded.host
      )
      const stats = await loop.runTurn('Write half.js.', new AbortController().signal)
      expect(existsSync(join(cwd, 'half.js'))).toBe(false)
      const write = [...recorded.items.values()].find((item) => item.kind === 'tool')
      expect(write).toMatchObject({ name: 'Write', status: 'error', result: expect.stringMatching(/^Not run: the answer was too long/) })
      expect(stats).toMatchObject({ steps: 2, stopReason: 'end_turn' })
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })
})

describe('a connection that breaks', () => {
  const ask = (fetch: typeof globalThis.fetch) =>
    new AnthropicProvider('m', { baseURL: 'http://127.0.0.1:1', apiKey: 'test', fetch })
      .stream({ system: '', messages: [], tools: [], maxTokens: 100, signal: new AbortController().signal }, { text() {}, thinking() {}, restart() {}, toolCallStart() {}, toolCallDelta() {} })
      .catch((e: unknown) => e)

  it('is worth another try, and says where', async () => {
    const half = DONE.slice(0, DONE.indexOf('event: content_block_stop'))
    const breaks = new ReadableStream({
      start: (controller) => controller.enqueue(new TextEncoder().encode(half)),
      // What undici says of it.
      pull: (controller) => controller.error(new TypeError('terminated'))
    })
    expect(await ask(async () => new Response(breaks, { headers: { 'content-type': 'text/event-stream' } }))).toMatchObject({
      message: 'The connection to http://127.0.0.1:1 broke in the middle of the answer.',
      retryable: true
    })
    expect(await ask(async () => Promise.reject(new TypeError('fetch failed')))).toMatchObject({ message: 'Could not reach http://127.0.0.1:1.', retryable: true })
  })
})
