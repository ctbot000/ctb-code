import { setTimeout as sleep } from 'node:timers/promises'
import Anthropic from '@anthropic-ai/sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { AppSettings, ModelProfile } from '@shared/types'
import { createProvider } from '../src/main/providers/registry'
import { openTranslator } from '../src/main/providers/translator'
import { says, serve, stream } from './helpers/hosted'

// Claude Code on a server that speaks only OpenAI's format. Anthropic's own
// client stands in for Claude Code: it has to understand what comes back. What
// the real one sends (2.1.358) was recorded, and is here in short.

type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming
type Message = Params['messages'][number]

/** To the translator. The tests replace the global one, by which the translator reaches the server. */
const fetch = globalThis.fetch
const gaveUp = vi.fn()
const note = vi.fn()
let translator: Awaited<ReturnType<typeof openTranslator>>
afterEach(() => {
  translator.close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})

const HI: Message[] = [{ role: 'user', content: 'Read both.' }]
const NVIDIA = 'claude-code-nvidia-nemotron-3.5-super-vl'
const GEMINI = 'claude-code-gemini-helium'

/** A translator for the profile, and Anthropic's client to ask it. */
async function open(id = NVIDIA, more: Partial<ModelProfile> = {}) {
  const profile = { ...DEFAULT_PROFILES.find((p) => p.id === id)!, ...more }
  vi.stubEnv(profile.apiKeyEnv!, 'yours')
  const provider = await createProvider(profile, { servers: [] } as unknown as AppSettings, { request() {}, response() {} })
  translator = await openTranslator(provider, { gaveUp, note })
  const { messages } = new Anthropic({ baseURL: translator.url, authToken: translator.key, apiKey: null, maxRetries: 0, fetch }).beta
  const params = (more: Partial<Params>): Params => ({ model: 'm', max_tokens: 100, messages: HI, ...more })
  return {
    ask: (more: Partial<Params> = {}, hears: (event: Anthropic.Beta.Messages.BetaRawMessageStreamEvent) => void = () => {}) => messages.stream(params(more)).on('streamEvent', hears).finalMessage(),
    askWhole: (more: Partial<Params> = {}) => messages.create(params(more))
  }
}

const delta = (delta: object, finish_reason: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason }] })
const call = (index: number, more: object, args: string) => ({ index, ...more, function: { ...('id' in more ? { name: 'Read' } : {}), arguments: args } })
const calls = (...tool_calls: object[]) => delta({ tool_calls })
const END = delta({}, 'tool_calls')
const [A, B] = ['{"file_path":"a.js"}', '{"file_path":"b.js"}']
const result = (tool_use_id: string, content: string | object[] = 'ok') => ({ role: 'user', content: [{ type: 'tool_result', tool_use_id, content }] }) as Message

describe('an answer', () => {
  const usage = { prompt_tokens: 900, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 800 } }
  // The pieces of two calls may come mixed.
  const answer = () =>
    stream(
      delta({ role: 'assistant', content: '' }),
      delta({ reasoning_content: 'Two ' }),
      delta({ reasoning_content: 'files.' }),
      delta({ content: '\n' }),
      delta({ content: 'I read ' }),
      delta({ content: 'both.' }),
      calls(call(0, { id: 'call_a' }, '{"file_path"')),
      calls(call(1, { id: 'call_b' }, B.slice(0, 5))),
      calls(call(0, {}, ':"a.js"}'), call(1, {}, B.slice(5))),
      END,
      { choices: [], usage }
    )

  it('comes as Anthropic’s API would give it, in one piece as well as in a stream', async () => {
    serve(answer)
    const { ask, askWhole } = await open()
    const expected = {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Two files.', signature: '' },
        { type: 'text', text: expect.stringMatching(/^\n?I read both\.$/) },
        { type: 'tool_use', id: 'call_a', name: 'Read', input: { file_path: 'a.js' } },
        { type: 'tool_use', id: 'call_b', name: 'Read', input: { file_path: 'b.js' } }
      ],
      stop_reason: 'tool_use',
      usage: { input_tokens: 100, cache_read_input_tokens: 800, output_tokens: 30 }
    }
    const [started, stopped]: [number[], number[]] = [[], []]
    const answered = await ask({}, (event) => {
      if (event.type === 'content_block_start') started.push(event.index)
      if (event.type === 'content_block_stop') stopped.push(event.index)
    })
    expect(answered).toMatchObject(expected)
    // Claude Code runs a call when its block ends.
    expect([started, stopped]).toEqual([[0, 1, 2, 3], [0, 1, 2, 3]])
    expect(await askWhole()).toMatchObject(expected)
  })

  it('says what it cost, if the host does', async () => {
    serve(() => stream(delta({ content: 'Hi' }), END, { choices: [], usage: { ...usage, prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 60 }, cost: 0.002 } }))
    const { ask, askWhole } = await open(NVIDIA, { baseUrl: 'https://ai-gateway.kilo.ai/api/v1' })
    const expected = { input_tokens: 40, cache_read_input_tokens: 800, cache_creation_input_tokens: 60, output_tokens: 30, cost: 0.002 }
    // Anthropic's client puts the message together without the cost. Claude Code hands on each event as it came.
    const ends: object[] = []
    await ask({}, (event) => void (event.type === 'message_delta' && ends.push(event.usage)))
    expect(ends).toEqual([expected])
    expect((await askWhole()).usage).toEqual(expected)
  })

  it('has no text that is only white space', async () => {
    serve(() => stream(delta({ content: '\n\n' }), calls(call(0, { id: 'call_a' }, A)), END))
    const { ask, askWhole } = await open()
    for (const { content } of [await ask(), await askWhole()]) expect(content.map(({ type }) => type)).toEqual(['tool_use'])
  })

  it('says why it ended', async () => {
    const ends = (reason: string) => stream(delta({ content: 'So' }), delta({}, reason))
    serve((_, n) => ends(n === 1 ? 'stop' : 'length'))
    const { ask } = await open()
    expect([(await ask()).stop_reason, (await ask()).stop_reason]).toEqual(['end_turn', 'max_tokens'])
  })

  it('has an id for each call that no other has, and that can be in the name of a file', async () => {
    serve(() => stream(calls(call(0, { id: 'call_0' }, A)), calls(call(1, { id: 'functions.Read:1' }, B)), END))
    const { ask } = await open()
    const first = await ask()
    const second = await ask({ messages: [...HI, { role: 'assistant', content: first.content }, result('call_0')] })
    const ids = [...first.content, ...second.content].map((block) => block.type === 'tool_use' && block.id)
    expect(ids).toEqual(['call_0', ...Array<unknown>(3).fill(expect.stringMatching(/^toolu_\w+$/))])
    expect(new Set(ids).size).toBe(4)
  })

  it('has a call that the model wrote as text among its calls', async () => {
    serve(() => says(`{"name": "Read", "arguments": ${A}}`))
    const { ask } = await open()
    const read = { name: 'Read', description: 'Reads a file.', input_schema: { type: 'object' as const, properties: { file_path: { type: 'string' } } } }
    expect(await ask({ tools: [read] })).toMatchObject({ content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a.js' } }], stop_reason: 'tool_use' })
    expect(note).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('as plain text'))
  })

  describe('that takes its time', () => {
    const ask = (signal?: AbortSignal) =>
      fetch(`${translator.url}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${translator.key}` }, body: JSON.stringify({ model: 'm', max_tokens: 9, messages: HI, stream: true }), signal })
    /** A server that says one word, or none, and then nothing until it is hung up on. */
    const slow = (word?: string) =>
      serve(({ signal }) => {
        const gone = (then: (why: unknown) => void) => signal!.addEventListener('abort', () => then(signal!.reason))
        if (!word) return new Promise((_, reject) => gone(reject))
        const begin = (c: ReadableStreamDefaultController) => {
          c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(delta({ content: word }))}\n\n`))
          gone((why) => c.error(why))
        }
        return new Response(new ReadableStream({ start: begin }), { headers: { 'content-type': 'text/event-stream' } })
      })

    it('shows signs of life, for Claude Code hangs up on a silent one', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
      slow('Well')
      await open()
      const reader = (await ask()).body!.pipeThrough(new TextDecoderStream()).getReader()
      let text = ''
      while (!text.includes('Well')) text += (await reader.read()).value
      vi.advanceTimersByTime(20_000)
      vi.useRealTimers()
      expect((await reader.read()).value).toBe('event: ping\ndata: {"type":"ping"}\n\n')
    })

    it.each([['before it has begun', undefined], ['in the middle', 'Well']])('ends at the server, too, when Claude Code hangs up %s, and that is no error', async (_, word) => {
      const asked = slow(word)
      await open()
      const you = new AbortController()
      const text = ask(you.signal).then((answer) => answer.text())
      await vi.waitFor(() => expect(asked).toHaveLength(1))
      await sleep(20)
      you.abort()
      await expect(text).rejects.toThrow()
      await vi.waitFor(() => expect(asked[0]!.signal!.aborted).toBe(true))
      await sleep(20)
      expect([gaveUp.mock.calls, note.mock.calls, translator.complaint()]).toEqual([[], [], undefined])
    })
  })
})

describe('a request', () => {
  const tool = (name: string, more = {}) => ({ name, description: `${name}.`, input_schema: { type: 'object' as const, properties: { a: { type: 'string' } } }, ...more })
  const said = (text: string, more = {}) => ({ role: 'system', content: text, ...more }) as Message

  it('asks the server as CTB Code’s own loop does, with a place for what OpenAI’s format has none for', async () => {
    const asked = serve(() => says('Fine.'))
    const { ask } = await open()
    await ask({
      system: [
        { type: 'text', text: 'You are an agent.' },
        { type: 'text', text: 'Be good.' }
      ],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'What is this?' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }] },
        said('Search for tools.'),
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'Hm.', signature: '' },
            { type: 'text', text: 'I look.' },
            { type: 'tool_use', id: 'call_1', name: 'ToolSearch', input: { query: 'web' } }
          ]
        },
        result('call_1', [{ type: 'tool_reference', tool_name: 'WebFetch' }]),
        said('Until you say more.', { clear_at: 'next_user_message' }),
        said('The time is up.'),
        { role: 'user', content: 'Go on.' },
        said('Until then.', { clear_at: 'next_user_message' })
      ],
      tools: [tool('Read'), tool('WebFetch', { defer_loading: true }), tool('CronList', { defer_loading: true })],
      output_config: { effort: 'high' }
    })
    const { url, headers, body } = asked[0]!
    expect([url, headers.get('authorization')]).toEqual(['https://integrate.api.nvidia.com/v1/chat/completions', 'Bearer yours'])
    const reminder = (text: string) => `<system-reminder>\n${text}\n</system-reminder>`
    expect(body).toMatchObject({ model: 'nvidia/nemotron-3.5-super-vl-120b-a12b', stream: true })
    expect(body.messages).toEqual([
      { role: 'system', content: 'You are an agent.\nBe good.\n\nSearch for tools.' },
      { role: 'user', content: 'What is this?\n(Here was something that CTB Code cannot pass on to this model: image.)' },
      { role: 'assistant', content: 'I look.', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'ToolSearch', arguments: '{"query":"web"}' } }] },
      { role: 'tool', tool_call_id: 'call_1', content: 'WebFetch is now among your tools.' },
      { role: 'user', content: [reminder('The time is up.'), 'Go on.', reminder('Until then.')].join('\n') }
    ])
    expect((body.tools as { function: { name: string } }[]).map((t) => t.function.name)).toEqual(['Read', 'WebFetch'])
    // The profile's effort counts, not the one that Claude Code has for a model it does not know.
    expect(body).not.toHaveProperty('reasoning_effort')
  })

  it('gives Gemini back its calls as it wrote them, signatures included, as long as they are known', async () => {
    const signed = { id: 'call_0', type: 'function', function: { name: 'Read', arguments: '{"file_path": "a.js"}' }, extra_content: { google: { thought_signature: 'c2lnbmVk' } } }
    const asked = serve(() => stream(delta({ tool_calls: [signed] }), delta({}, 'stop')))
    const { ask } = await open(GEMINI)
    const messages = [...HI]
    // It counts anew in every answer.
    for (let i = 0; i < 2; i++) {
      const { content } = await ask({ messages })
      messages.push({ role: 'assistant', content }, result((content[0] as { id: string }).id))
    }
    await ask({ messages })
    const callsIn = (n: number) => asked[n]!.body.messages.filter((m) => m.role === 'assistant').map((m) => m.tool_calls![0]!)
    const [first, second] = callsIn(2)
    expect(first).toEqual(signed)
    expect(second).toEqual({ ...signed, id: expect.stringMatching(/^toolu_/) })
    expect(asked[2]!.body.messages.findLast((m) => m.role === 'tool')).toMatchObject({ tool_call_id: second!['id'] })

    // Not after a restart.
    translator.close()
    const again = await open(GEMINI)
    await again.ask({ messages })
    expect(callsIn(3).map((c) => c['extra_content'])).toEqual(Array(2).fill({ google: { thought_signature: 'skip_thought_signature_validator' } }))
  })
})

describe('an error', () => {
  const failed = async (ask: () => Promise<unknown>) => {
    const error = (await ask().then(() => undefined, (e: unknown) => e)) as InstanceType<typeof Anthropic.APIError>
    return [error.status, (error.error as { error: { message: string } }).error.message, error.headers?.get('x-should-retry'), error.headers?.get('retry-after')]
  }
  const refuses = (status: number, message: string, headers = {}) => () => Response.json({ error: { message } }, { status, headers })
  const TOO_LONG = 'The input token count exceeds the maximum number of tokens allowed (131072); input token count: 140000.'
  const WITH_ANSWER = "This model's maximum context length is 131072 tokens. However, you requested 32768 output tokens and your prompt contains at least 98305 input tokens."

  it.each([
    ['a limit a minute', refuses(429, 'Slow down.', { 'retry-after': '13' }), [429, 'Rate limited (429): Slow down.', 'true', '13']],
    // After more than a minute it would not try again.
    ['a longer one', refuses(429, 'Slow down.', { 'retry-after': '90' }), [429, 'Rate limited (429): Slow down.', 'true', '60']],
    ['trouble at the server', refuses(503, 'Overloaded.'), [503, 'API error 503: Overloaded.', 'true', null]],
    ['a prompt that is too long, which it can make shorter', refuses(400, TOO_LONG), [400, 'prompt is too long: 140000 tokens > 131072 maximum', 'false', null]],
    ['one that leaves no room for the answer', refuses(400, WITH_ANSWER), [400, 'prompt is too long', 'false', null]]
  ])('that Claude Code can do something about is its own business: %s', async (_, answer, expected) => {
    serve(answer)
    const { ask, askWhole } = await open()
    expect(await failed(ask)).toEqual(expected)
    expect(await failed(askWhole)).toEqual(expected)
    expect(translator.complaint()).toBeDefined()
    expect(gaveUp).not.toHaveBeenCalled()
  })

  it.each([
    ['a limit a day', refuses(429, 'No more today.', { 'retry-after': '7200' }), 429, { hint: 'The server takes requests again in 2 h.' }],
    ['a wrong key', refuses(401, 'Who?'), 401, { message: expect.stringContaining('rejected the API key') }],
    ['a request that it does not take', refuses(400, 'No.'), 400, { message: 'API error 400: No.' }],
    // Claude Code would say that it is against Anthropic's rules.
    ['an answer that its filter stopped', () => stream(delta({}, 'content_filter')), 400, { message: 'The server’s content filter stopped this answer (content_filter).' }]
  ])('that no other try would change ends the turn: %s', async (_, answer, status, error) => {
    serve(answer)
    const { ask } = await open()
    expect((await failed(ask)).slice(0, 3)).toEqual([status, expect.any(String), 'false'])
    expect(gaveUp).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(error))
  })

  it('in the middle of an answer ends it there, and says why', async () => {
    let code = 502
    serve(() => stream(delta({ content: 'Let' }), { error: { code, message: 'Gone.' } }))
    const { ask } = await open()
    await expect(ask()).rejects.toThrow('API error 502: Gone.')
    expect(note).toHaveBeenCalledExactlyOnceWith('The answer broke off: API error 502: Gone. Claude Code asks for it again.')
    expect(gaveUp).not.toHaveBeenCalled()
    code = 403
    await expect(ask()).rejects.toThrow('API error 403: Gone.')
    expect(note).toHaveBeenCalledOnce()
    expect(gaveUp).toHaveBeenCalledOnce()
  })
})

describe('the address', () => {
  it('is for one lane only, and for messages', async () => {
    const asked = serve(() => says('Fine.'))
    await open()
    const post = async (path: string, authorization = `Bearer ${translator.key}`) =>
      (await fetch(translator.url + path, { method: 'POST', headers: { authorization }, body: JSON.stringify({ model: 'm', max_tokens: 9, messages: HI }) })).status
    expect(await post('/v1/messages?beta=true')).toBe(200)
    expect([await post('/v1/messages', ''), await post('/v1/messages', 'Bearer yours'), await post('/v1/messages/count_tokens')]).toEqual([401, 401, 404])
    expect(asked).toHaveLength(1)
  })

  it('has nothing of what Anthropic’s servers do themselves, and lets the turn go on without', async () => {
    const asked = serve(() => says('I searched.'))
    const { ask } = await open()
    await expect(ask({ tools: [{ type: 'web_search_20250305', name: 'web_search' }] })).rejects.toMatchObject({ status: 400 })
    expect(asked).toHaveLength(0)
    expect(gaveUp).not.toHaveBeenCalled()
  })
})
