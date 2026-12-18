import { describe, expect, it } from 'vitest'
import { OllamaProvider } from '../src/main/providers/ollama'
import type { StreamSink } from '../src/main/providers/types'

// The local lane's adapter against a stand-in for Ollama: /api/show for what
// the model can do, and /api/chat streaming newline-delimited JSON.

function fakeOllama(chat: object[]): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.endsWith('/api/show')) {
      return Response.json({ capabilities: ['completion', 'tools'], model_info: { 'qwen35.context_length': 262144 } })
    }
    if (url.endsWith('/api/chat')) {
      return new Response(chat.map((line) => JSON.stringify(line) + '\n').join(''), { headers: { 'content-type': 'application/x-ndjson' } })
    }
    return new Response('not found', { status: 404 })
  }) as typeof fetch
}

const sink: StreamSink = { text() {}, thinking() {}, toolCallStart() {}, toolCallDelta() {} }

async function answer(final: Record<string, unknown>) {
  const provider = new OllamaProvider('ornith-1.5:9b', {
    host: 'http://127.0.0.1:11434',
    numCtx: 32768,
    fetch: fakeOllama([
      { model: 'ornith-1.5:9b', message: { role: 'assistant', content: 'Hello' }, done: false },
      { model: 'ornith-1.5:9b', message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', ...final }
    ])
  })
  return provider.stream(
    { system: 'You are a test.', messages: [{ role: 'user', blocks: [{ type: 'text', text: 'Hi' }] }], tools: [], maxTokens: 100, signal: new AbortController().signal },
    sink
  )
}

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
