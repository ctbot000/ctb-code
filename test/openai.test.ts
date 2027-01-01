import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Effort } from '@shared/types'
import { OpenAIProvider } from '../src/main/providers/openai'
import { ContextOverflowError, OutOfMemoryError, ProviderError, type StreamSink } from '../src/main/providers/types'
import { TOOLS } from '../src/main/tools'
import { startMockOpenAI, type MockScript, type MockServer } from './helpers/mock-openai'

// Servers that speak OpenAI's format, each a little differently. What oMLX
// does here is what version 0.8.9 did when we asked it.

let mock: MockServer | undefined
afterEach(() => mock?.close())

/** What the transcript would show of the answer. */
const shown: string[] = []
beforeEach(() => void (shown.length = 0))
const show = (delta: string) => void shown.push(delta)
const sink: StreamSink = { text: show, thinking: show, restart() {}, toolCallStart() {}, toolCallDelta() {} }
const tools = TOOLS.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: { type: 'object' as const } }))

async function ask(script: MockScript, options: { apiKey?: string; effort?: Effort } = {}, offered = tools) {
  mock = await startMockOpenAI(script, 0)
  const provider = new OpenAIProvider('m', { baseURL: mock.url, apiKey: 'k', flavor: 'generic', ...options })
  return provider.stream({ system: '', messages: [], tools: offered, maxTokens: 4096, signal: new AbortController().signal }, sink)
}
const failing = (status: number, message: string, code: string | null = null): MockScript => () => ({ error: { status, body: { error: { message, code } } } })

describe('an answer that is cut off', () => {
  it('has lost a call when it took more tokens than there is text', async () => {
    const lost = async (answer: ReturnType<MockScript>, offered = tools) => (await ask(() => ({ cut: true, ...answer }), {}, offered)).lostCall ?? false
    // A Write of 200 lines, of which oMLX kept nothing.
    expect(await lost({ outputTokens: 900 })).toBe(true)
    expect(await lost({ text: 'I will write the file.', outputTokens: 900 })).toBe(true)
    expect(await lost({ thinking: 'Hm. '.repeat(400), text: 'Now.', outputTokens: 900, reasoningTokens: 400 })).toBe(true)
    // All of it is there, or was thinking.
    expect(await lost({ text: 'On and on. '.repeat(300), outputTokens: 900 })).toBe(false)
    expect(await lost({ text: '스티커를 만들었어요. '.repeat(80), outputTokens: 900 })).toBe(false)
    expect(await lost({ thinking: 'Hm. '.repeat(400), outputTokens: 900 })).toBe(false)
    expect(await lost({ thinking: 'Hm.', outputTokens: 900, reasoningTokens: 900 })).toBe(false)
    expect(await lost({ call: { name: 'Write', args: { file_path: 'a' } }, outputTokens: 900 })).toBe(false)
    expect(await lost({ outputTokens: 900, cut: false })).toBe(false)
    expect(await lost({ outputTokens: 900 }, [])).toBe(false)
  })
})

describe('an effort level', () => {
  it('is left out for a server that refuses it, which the transcript says', async () => {
    const answer = await ask((body) => ('reasoning_effort' in body ? { error: { status: 400, body: { error: { message: 'reasoning_effort: Extra inputs are not permitted' } } } } : { text: 'Hello.' }), { effort: 'max' })
    expect(answer.notes).toEqual(['This server refuses the effort "max", so the model thinks as much as it does by itself.'])
    expect(mock!.requests.map((r) => r['reasoning_effort'])).toEqual(['max', undefined])
  })
})

describe('a connection that breaks', () => {
  it('in the middle of an answer is said to have done so, and is worth another try', async () => {
    const answer = ask(() => ({ text: 'On and on. '.repeat(2000) }))
    await expect.poll(() => shown.length).toBeGreaterThan(5)
    void mock!.vanish()
    expect(await answer.catch((e: unknown) => e)).toEqual(new ProviderError(`The connection to ${mock!.url} broke in the middle of the answer.`, undefined, true))
  })
})

describe('a server that refuses', () => {
  it('for its memory or its window, has the prompt shortened', async () => {
    const guard = 'oMLX prefill memory guard rejected this prompt: Prefill would require ~26.10 GB peak.'
    await expect(ask(failing(400, guard, 'prefill_memory_exceeded'))).rejects.toMatchObject({ name: 'OutOfMemoryError', hint: expect.stringContaining(guard) })
    // Given up in the middle: the stream has begun, and ends with the error.
    const abort = 'Request aborted mid-prefill: process memory limit exceeded (usage 23.5 GB).'
    const error = { status: 200, body: { error: { message: `oMLX memory guard: ${abort}`, code: 'prefill_memory_aborted' } } }
    await expect(ask(() => ({ thinking: `\n\n[Error: ${abort}]`, text: 'The rewards', error }))).rejects.toBeInstanceOf(OutOfMemoryError)
    // It has the error in the answer, too, where it would look like the model's own words.
    expect(shown).toEqual(['The ', 'rewards'])
    await expect(ask(failing(400, 'Prompt is too long: 70000 tokens > 65536 maximum context length', 'context_length_exceeded'))).rejects.toMatchObject({ promptTokens: 70000, window: 65536 })
    await expect(ask(failing(400, 'Too long.', 'context_length_exceeded'))).rejects.toBeInstanceOf(ContextOverflowError)
    // Z.ai, as it answered on 1 January 2027.
    await expect(ask(failing(400, 'Prompt exceeds max length', '1261'))).rejects.toBeInstanceOf(ContextOverflowError)
  })

  // As others have recorded them in public.
  it.each([
    ['NVIDIA', "This model's maximum context length is 131072 tokens. However, you requested 16 output tokens and your prompt contains at least 131057 input tokens, for a total of at least 131073 tokens.", 131057],
    ['OpenRouter', 'This endpoint’s maximum context length is 131072 tokens. However, you requested about 135349 tokens (60662 of text input, 10687 of tool input, 64000 in the output). Please reduce the length of either one.', undefined],
    ['Google', 'The input token count exceeds the maximum number of tokens allowed (131072); input token count: 131215.', 131215],
    ['Google, before', 'The input token count (131215) exceeds the maximum number of tokens allowed (131072).', 131215]
  ])('for its window in words of its own: %s', async (_, message, promptTokens) => {
    await expect(ask(failing(400, message))).rejects.toMatchObject({ name: 'ContextOverflowError', window: 131072, promptTokens })
  })

  it('for the key, says whether there was one', async () => {
    await expect(ask(failing(401, 'Invalid API key'))).rejects.toThrow('rejected the API key (401)')
    await expect(ask(failing(401, 'API key required'), { apiKey: '' })).rejects.toMatchObject({ message: expect.stringContaining('asks for an API key (401)'), hint: expect.stringContaining("in this model's profile") })
  })
})
