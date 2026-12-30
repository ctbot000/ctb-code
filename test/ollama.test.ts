import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CUT_OFF_TIMES } from '@shared/loop-limits'
import { AgentLoop } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { OllamaProvider } from '../src/main/providers/ollama'
import { ContextOverflowError, ProviderError, type StreamSink } from '../src/main/providers/types'
import { TOOLS } from '../src/main/tools'
import { recordingHost } from './helpers/loop-host'

// The local lane's adapter against a stand-in for Ollama: /api/show for what
// the model can do, and /api/chat streaming newline-delimited JSON.

function fakeOllama(chat: object[] | Response | ((request: number) => object[]), sent: Array<Record<string, unknown>> = [], can: string[] = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.endsWith('/api/show')) {
      return Response.json({ capabilities: ['completion', 'tools', ...can], model_info: { 'qwen35.context_length': 262144 } })
    }
    if (url.endsWith('/api/chat')) {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      if (chat instanceof Response) return chat
      const lines = typeof chat === 'function' ? chat(sent.length) : chat
      return new Response(lines.map((line) => JSON.stringify(line) + '\n').join(''), { headers: { 'content-type': 'application/x-ndjson' } })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

const sink: StreamSink = { text() {}, thinking() {}, restart() {}, toolCallStart() {}, toolCallDelta() {} }

function ask(fetch: typeof globalThis.fetch, into: StreamSink = sink) {
  const provider = new OllamaProvider('qwen4:8b', { host: 'http://127.0.0.1:11434', numCtx: 32768, fetch })
  return provider.stream(
    { system: 'You are a test.', messages: [{ role: 'user', blocks: [{ type: 'text', text: 'Hi' }] }], tools: [], maxTokens: 100, signal: new AbortController().signal },
    into
  )
}

const chatOf = (final: Record<string, unknown>) => [
  { model: 'qwen4:8b', message: { role: 'assistant', content: 'Hello' }, done: false },
  { model: 'qwen4:8b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', ...final }
]
const answer = (final: Record<string, unknown>) => ask(fakeOllama(chatOf(final)))

describe('Ollama token counts', () => {
  it('splits the prompt into what was read and what came from the cache', async () => {
    // Request 15 of the first scored run: 24,847 tokens, 24,315 of them still processed from request 14.
    const response = await answer({ prompt_eval_count: 24847, prompt_eval_cached_count: 24315, eval_count: 398 })
    expect(response.usage).toMatchObject({ inputTokens: 532, cacheReadTokens: 24315, outputTokens: 398 })
  })

  it('counts the whole prompt as read when Ollama says nothing of a cache', async () => {
    const response = await answer({ prompt_eval_count: 2153, eval_count: 12 })
    expect(response.usage).toMatchObject({ inputTokens: 2153, cacheReadTokens: 0, outputTokens: 12 })
  })
})

describe('a full window', () => {
  it('asks Ollama to cut nothing: not the prompt before the answer, nor its start to make room for more of it', async () => {
    const sent: Array<Record<string, unknown>> = []
    await ask(fakeOllama(chatOf({ prompt_eval_count: 30 }), sent))
    expect(sent[0]).toMatchObject({ truncate: false, shift: false, options: { num_ctx: 32768 } })
  })

  const refusal = (error: string) => ask(fakeOllama(Response.json({ error }, { status: 400 }))).then(
    () => null,
    (e: unknown) => e
  )

  it('reports a prompt that is too long, with both sizes when the server gives them', async () => {
    // Ollama 0.40.22, word for word: what llama.cpp's server says, passed on…
    const sized = await refusal('request (3260 tokens) exceeds the available context size (2048 tokens), try increasing it')
    expect(sized).toBeInstanceOf(ContextOverflowError)
    expect(sized).toMatchObject({ promptTokens: 3260, window: 2048, message: "The prompt is 3260 tokens long, and the model's window holds 2048." })
    // …and its own words, for a model it could have shifted.
    const plain = await refusal(
      'the prompt is longer than the context length currently available to the model; shorten the prompt, adjust the context length in settings, or use a model with a longer context length'
    )
    expect(plain).toBeInstanceOf(ContextOverflowError)
    expect(plain).toMatchObject({ promptTokens: undefined, message: "The prompt is longer than the model's window." })
  })

  it('keeps other errors as they are', async () => {
    expect(await refusal('something else went wrong')).not.toBeInstanceOf(ContextOverflowError)
  })
})

/** A turn of the loop: what the model is sent, and what the transcript shows. */
async function turn(chat: (request: number) => object[], can: string[] = [], cwd = tmpdir()) {
  const sent: Array<Record<string, unknown>> = []
  const { host, items, notices } = recordingHost()
  const loop = new AgentLoop(
    {
      provider: new OllamaProvider('qwen4:8b', { host: 'http://127.0.0.1:11434', numCtx: 32768, fetch: fakeOllama(chat, sent, can) }),
      tools: TOOLS,
      cwd,
      system: () => 'You are a test.',
      gate: new PermissionGate('acceptEdits'),
      maxSteps: 12,
      maxTokens: 16384,
      contextWindow: 32768,
      env: process.env,
      canTrimHistory: true
    },
    host
  )
  const stats = await loop.runTurn('Write a poem of 400 lines.', new AbortController().signal)
  return { loop, stats, sent, notices: notices(), items: [...items.values()] }
}

describe('an answer that was all thinking', () => {
  const thought = [
    { model: 'qwen4:8b', message: { role: 'assistant', content: '', thinking: 'A rhyme for "orange"…' }, done: false },
    { model: 'qwen4:8b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'length', prompt_eval_count: 9382, eval_count: 16384 }
  ]

  it('has the model answer without thinking for the rest of the turn, and think again in the next', async () => {
    const { loop, stats, sent, notices } = await turn((n) => (n === 1 ? thought : chatOf({ prompt_eval_count: 9528 })), ['thinking'])
    expect(stats).toMatchObject({ steps: 2, stopReason: 'stop' })
    expect(notices.at(-1)).toMatch(/Asked it to take one small step now, and to go on without thinking first for the rest of this turn\.$/)
    await loop.runTurn('And now one of 10 lines.', new AbortController().signal)
    expect(sent.map((body) => body.think)).toEqual([true, false, true])
  })

  it('asks a model that cannot think for no such thing', async () => {
    const { sent, notices } = await turn((n) => (n === 1 ? thought : chatOf({ prompt_eval_count: 9528 })))
    expect(sent.map((body) => 'think' in body)).toEqual([false, false])
    expect(notices.at(-1)).toMatch(/Asked it to take one small step now\.$/)
  })
})

describe('a full window, before old results go', () => {
  const reading = (tokens: number, file_path = 'package-lock.json') => [
    { model: 'qwen4:8b', message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'Read', arguments: { file_path } } }] }, done: false },
    { model: 'qwen4:8b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: tokens, eval_count: 40 }
  ]

  it('asks for notes with the thinking off, since what a local model thinks is not sent back to it', async () => {
    const { sent } = await turn((n) => (n < 5 ? reading([0, 4000, 9000, 18000, 24000][n]!) : chatOf({ prompt_eval_count: 8000, eval_count: 12 })), ['thinking'], join(import.meta.dirname, '..'))
    const asks = sent.map((body) => JSON.stringify((body.messages as object[]).at(-1)).includes('So first say, before any tool call'))
    expect(asks).toEqual([false, false, false, true, false])
    expect(sent.map((body) => body.think)).toEqual([true, true, true, false, true])
  })

  it('asks a model that only reads to begin in the same way', async () => {
    // Five requests before its last, which is the twelfth.
    const { sent } = await turn((n) => reading(1000 + 200 * n, 'tsconfig.json'), ['thinking'], join(import.meta.dirname, '..'))
    const asks = sent.map((body) => JSON.stringify((body.messages as object[]).at(-1)).includes('Nothing is written yet. First say, before any tool call'))
    expect(asks.indexOf(true)).toBe(7)
    expect(sent.map((body) => body.think)).toEqual(sent.map((_, i) => i !== 7))
  })
})

describe('an answer cut off in the middle of a tool call', () => {
  // Ollama 0.40.22, word for word, for a Write cut off by num_predict: the
  // text, then this in place of the last chunk.
  const cutOff = (error: string) => [
    { model: 'qwen4:8b', message: { role: 'assistant', content: '', thinking: 'A poem, then.' }, done: false },
    { model: 'qwen4:8b', message: { role: 'assistant', content: "I'll write it." }, done: false },
    { error }
  ]

  it('is a cut-off call, not an error, and keeps what came before it', async () => {
    const started: string[] = []
    const response = await ask(fakeOllama(cutOff('llama-server returned invalid tool call arguments for "Write": unexpected end of JSON input')), {
      ...sink,
      toolCallStart: (_index, _id, name) => void started.push(name)
    })
    expect(response).toMatchObject({ stopReason: 'max_tokens', rawStopReason: 'length' })
    expect(response.message.blocks).toEqual([
      { type: 'thinking', text: 'A poem, then.' },
      { type: 'text', text: "I'll write it." },
      { type: 'tool_call', id: expect.any(String), name: 'Write', input: {} }
    ])
    expect(started).toEqual(['Write'])
    expect(response.notes).toEqual(["The answer was cut off in the middle of its call to Write. Ollama reports that as an error, without the answer's token counts."])
  })

  it('is told apart from a call that is broken in another way', async () => {
    const broken = 'llama-server returned invalid tool call arguments for "Write": invalid character \'}\' after object key'
    await expect(ask(fakeOllama(cutOff(broken)))).rejects.toThrow(new ProviderError(`Ollama error: ${broken}`))
  })

  it('is told apart from a connection that broke, which is worth another try', async () => {
    // The client misses the last chunk, whose `done` says that there is no more.
    const error = await ask(fakeOllama(chatOf({}).slice(0, 1))).catch((e: unknown) => e)
    expect(error).toEqual(new ProviderError('The connection to http://127.0.0.1:11434 broke in the middle of the answer.', undefined, true))
    const refused = (async (input: string) => (String(input).endsWith('/api/show') ? Response.json({}) : Promise.reject(new TypeError('fetch failed')))) as typeof globalThis.fetch
    await expect(ask(refused)).rejects.toMatchObject({ message: 'Could not reach Ollama at http://127.0.0.1:11434.', retryable: true })
  })

  const cutIn = (tool: string) => cutOff(`llama-server returned invalid tool call arguments for "${tool}": unexpected end of JSON input`)

  it('does not end the turn: the model hears how to go on', async () => {
    const { stats, sent, items } = await turn((n) => (n === 1 ? cutIn('Write') : n === 2 ? cutIn('Edit') : chatOf({ prompt_eval_count: 900, eval_count: 12 })))
    expect(stats).toMatchObject({ steps: 3, stopReason: 'stop' })
    const told = (sent[2]!.messages as Array<{ role: string; content: string; tool_name?: string }>).filter((m) => m.role === 'tool')
    expect(told.map((m) => [m.tool_name, m.content])).toEqual([
      [
        'Write',
        'Not run: the answer was too long, and was cut off before this call was complete. Write the file without its long parts first ' +
          '(empty lists, empty functions). It may be incomplete for now: add those parts with Edit, about 200 lines in each answer.'
      ],
      [
        'Edit',
        'Not run: the answer was too long, and was cut off before this call was complete. Send an Edit with just the first 200 lines of the change now. ' +
          'The file may be incomplete for now: add the next 200 with another Edit in your next answer, and so on.'
      ]
    ])
    // The transcript has one card for each call, and no made-up token counts.
    expect(items.flatMap((i) => (i.kind === 'tool' ? [[i.name, i.status]] : []))).toEqual([['Write', 'error'], ['Edit', 'error']])
    expect(items.flatMap((i) => (i.kind === 'step' ? [[i.promptTokens, i.outputTokens]] : []))).toEqual([[undefined, undefined], [undefined, undefined], [900, 12]])
  })

  it('ends the turn when it keeps happening', async () => {
    const { loop, stats, notices } = await turn(() => cutIn('Write'))
    expect(stats).toMatchObject({ steps: CUT_OFF_TIMES, stopReason: 'max_tokens' })
    expect(notices.at(-1)).toMatch(/^3 answers in a row were too long and were cut off before they did anything, so the loop stopped\./)
    // Every call has its result, so the conversation can go on.
    expect(loop.history.at(-1)!.blocks).toMatchObject([{ type: 'tool_result', name: 'Write', isError: true }])
  })

  it('counts only cuts in a row', async () => {
    const read = [{ model: 'qwen4:8b', message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'Glob', arguments: { pattern: 'no-such-file' } } }] }, done: true, done_reason: 'stop', prompt_eval_count: 900 }]
    const { stats } = await turn((n) => (n === 6 ? chatOf({ prompt_eval_count: 900 }) : n === 3 ? read : cutIn('Write')))
    expect(stats).toMatchObject({ steps: 6, stopReason: 'stop' })
  })
})
