import { describe, expect, it } from 'vitest'
import { OllamaProvider } from '../src/main/providers/ollama'
import { ContextOverflowError, type StreamSink } from '../src/main/providers/types'

// The local lane's adapter against a stand-in for Ollama: /api/show for what
// the model can do, and /api/chat streaming newline-delimited JSON.

function fakeOllama(chat: object[] | Response, sent: Array<Record<string, unknown>> = []): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.endsWith('/api/show')) {
      return Response.json({ capabilities: ['completion', 'tools'], model_info: { 'qwen35.context_length': 262144 } })
    }
    if (url.endsWith('/api/chat')) {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      if (chat instanceof Response) return chat
      return new Response(chat.map((line) => JSON.stringify(line) + '\n').join(''), { headers: { 'content-type': 'application/x-ndjson' } })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

const sink: StreamSink = { text() {}, thinking() {}, toolCallStart() {}, toolCallDelta() {} }

function ask(fetch: typeof globalThis.fetch) {
  const provider = new OllamaProvider('ornith-1.5:9b', { host: 'http://127.0.0.1:11434', numCtx: 32768, fetch })
  return provider.stream(
    { system: 'You are a test.', messages: [{ role: 'user', blocks: [{ type: 'text', text: 'Hi' }] }], tools: [], maxTokens: 100, signal: new AbortController().signal },
    sink
  )
}

const chatOf = (final: Record<string, unknown>) => [
  { model: 'ornith-1.5:9b', message: { role: 'assistant', content: 'Hello' }, done: false },
  { model: 'ornith-1.5:9b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', ...final }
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
