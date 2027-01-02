import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hostProfile, type HostModel } from '@shared/host-models'
import { hostBy, hostOf, isTranslated } from '@shared/hosts'
import { RETRY_WAITS } from '@shared/loop-limits'
import { DEFAULT_PROFILES, VARYING_PRICE } from '@shared/models'
import type { AppSettings, ModelProfile } from '@shared/types'
import type { AssistantMessage, Message } from '../src/main/agent/conversation'
import { AgentLoop } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { AnthropicProvider } from '../src/main/providers/anthropic'
import { createProvider, mayTrim } from '../src/main/providers/registry'
import type { ProviderError, StreamSink } from '../src/main/providers/types'
import { TOOLS } from '../src/main/tools'
import { toolSpec } from '../src/main/tools/types'
import { says, serve, stream, type Body } from './helpers/hosted'
import { recordingHost } from './helpers/loop-host'

// The hosted APIs with a free plan. All speak OpenAI's format, and each does
// something in its own way. The answers here are theirs, as we got them, as
// their docs have them, or as others have recorded them in public.

/** What the loop wanted to wait, in milliseconds. Here it never does. */
const waits = vi.hoisted((): number[] => [])
vi.mock('node:timers/promises', () => ({ setTimeout: async (ms: number) => void waits.push(ms) }))

const settings = { servers: [] } as unknown as AppSettings
const sink: StreamSink = { text() {}, thinking() {}, restart() {}, toolCallStart() {}, toolCallDelta() {} }
const profile = (id: string): ModelProfile => DEFAULT_PROFILES.find((p) => p.id === id)!
const FREE = DEFAULT_PROFILES.filter((p) => p.badge === 'free' && p.engine === 'builtin')

let dir: string
beforeEach(() => {
  waits.length = 0
  for (const { apiKeyEnv } of FREE) vi.stubEnv(apiKeyEnv!, 'a-key')
  dir = mkdtempSync(join(tmpdir(), 'ctb-hosted-'))
  writeFileSync(join(dir, 'README.md'), '# Demo\n')
  writeFileSync(join(dir, 'main.js'), 'export {}\n')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

/** One request, without the loop. */
async function ask(p: ModelProfile, messages: Message[] = []) {
  const provider = await createProvider(p, settings, { request() {}, response() {} })
  return provider.stream({ system: 'Be good.', messages, tools: [], maxTokens: 100, signal: new AbortController().signal }, sink)
}
const errorOf = (p: ModelProfile) => ask(p).then(() => Promise.reject(new Error('It answered.')), (e: ProviderError) => e)

/** A lane with the model, on CTB Code's own loop. */
async function lane(p: ModelProfile) {
  const recorded = recordingHost()
  const provider = await createProvider(p, settings, { request() {}, response() {} })
  const loop = new AgentLoop(
    { provider, tools: TOOLS, cwd: dir, system: () => 'Be good.', gate: new PermissionGate('default'), maxSteps: 5, maxTokens: 1000, contextWindow: p.contextWindow, env: process.env, canTrimHistory: false },
    recorded.host
  )
  return { ...recorded, loop, send: (text: string) => loop.runTurn(text, new AbortController().signal) }
}

describe('the free models', () => {
  it('each go to the host that has their key, with it', async () => {
    const asked = serve(() => says('Hello.'))
    for (const p of FREE) await ask(p)
    expect(FREE.map((p, i) => [hostOf(p)?.label, asked[i]!.url, asked[i]!.headers.get('authorization')])).toEqual([
      ['Kilo Gateway', 'https://ai-gateway.kilo.ai/api/v1/chat/completions', 'Bearer a-key'],
      ['OpenRouter', 'https://openrouter.ai/api/v1/chat/completions', 'Bearer a-key'],
      ['NVIDIA', 'https://integrate.api.nvidia.com/v1/chat/completions', 'Bearer a-key'],
      ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', 'Bearer a-key'],
      ['Z.ai (GLM)', 'https://api.z.ai/api/paas/v4/chat/completions', 'Bearer a-key']
    ])
  })

  it('without a key say where to make one, except Kilo’s, which gets no key at all', async () => {
    const asked = serve(() => says('Hello.'))
    for (const { apiKeyEnv } of FREE) vi.stubEnv(apiKeyEnv!, '')
    await expect(ask(profile('openrouter-glm-5.3'))).rejects.toMatchObject({
      message: 'No API key: the environment variable OPENROUTER_API_KEY is not set.',
      hint: 'Make a key at openrouter.ai/settings/keys. Export it in the shell you start CTB Code from, then restart the app.'
    })
    await ask(profile('kilo-nemotron-3.5-super-vl'))
    expect(asked).toHaveLength(1)
    expect(asked[0]!.headers.has('authorization')).toBe(false)
  })

  it('each come in Claude Code’s harness, too, right behind, in Anthropic’s format where the host speaks it', () => {
    const inHarness = FREE.map((p) => DEFAULT_PROFILES[DEFAULT_PROFILES.indexOf(p) + 1]!)
    for (const [i, { id, label, model, contextWindow, pricing, badge, apiKeyEnv, effort }] of FREE.entries())
      expect(inHarness[i]).toMatchObject({ id: `claude-code-${id}`, label: `Claude Code harness · ${label}`, engine: 'claude-agent-sdk', model, contextWindow, pricing, badge, apiKeyEnv, ...(effort && { effort }) })
    expect(inHarness.map((p) => [p.provider, p.baseUrl, isTranslated(p)])).toEqual([
      ['anthropic', 'https://ai-gateway.kilo.ai/api', false],
      ['anthropic', 'https://openrouter.ai/api', false],
      ['openai', 'https://integrate.api.nvidia.com/v1', true],
      ['openai', 'https://generativelanguage.googleapis.com/v1beta/openai', true],
      ['anthropic', 'https://api.z.ai/api/anthropic', false]
    ])
  })
})

describe('a server in Anthropic’s format that needs no key', () => {
  it('gets none, not even your Anthropic one', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'yours')
    const asked = serve(() => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'No.' } }, { status: 400 }))
    await errorOf({ ...profile('claude-api-haiku'), baseUrl: 'https://models.example.com', apiKeyEnv: '' })
    expect([...asked[0]!.headers.keys()].filter((name) => /key|authorization/.test(name))).toEqual([])
  })
})

describe('Gemini', () => {
  const gemini = profile('gemini-helium')
  const SIGNED = { google: { thought_signature: 'c2lnbmVk' } }
  const read = (id: string, file_path: string, more = {}) => ({ function: { arguments: JSON.stringify({ file_path }), name: 'Read' }, id, type: 'function', ...more })
  // Each call comes whole, without an index. Of several only the first is signed. The reason to stop is "stop".
  const twoCalls = () =>
    stream(
      { choices: [{ delta: { role: 'assistant', tool_calls: [read('call_1', 'README.md', { extra_content: SIGNED })] }, index: 0 }] },
      { choices: [{ delta: { role: 'assistant', tool_calls: [read('call_2', 'main.js')] }, index: 0 }] },
      { choices: [{ delta: { role: 'assistant' }, finish_reason: 'stop', index: 0 }] }
    )
  const unsigned = { code: 400, message: 'Function call is missing a thought_signature in functionCall parts.', status: 'INVALID_ARGUMENT' }

  it('gets each signature back with its call, or it would refuse the next request', async () => {
    const asked = serve(({ body }) => {
      const calls = body.messages.findLast((m) => m.role === 'assistant')?.tool_calls
      if (!calls) return twoCalls()
      return calls[0]!['extra_content'] ? says('Both read.') : Response.json([{ error: unsigned }], { status: 400 })
    })
    const { send, items } = await lane(gemini)
    await send('Read both files.')
    expect(asked).toHaveLength(2)
    expect(asked[1]!.body.messages.find((m) => m.role === 'assistant')!.tool_calls).toEqual([read('call_1', 'README.md', { extra_content: SIGNED }), read('call_2', 'main.js')])
    expect([...items.values()].findLast((item) => item.kind === 'assistant')).toMatchObject({ text: 'Both read.' })
  })

  it('gets Google’s stand-in for a call that is not as Gemini made it', async () => {
    const asked = serve(() => says('Fine.'))
    const call = (id: string) => ({ type: 'tool_call' as const, id, name: 'Read', input: {} })
    const rebuilt: AssistantMessage = { role: 'assistant', blocks: [call('a'), call('b')] }
    await ask(gemini, [rebuilt])
    await ask(profile('openrouter-glm-5.3'), [rebuilt])
    const extras = asked.map(({ body }) => body.messages.at(-1)!.tool_calls!.map((c) => c['extra_content']))
    expect(extras).toEqual([[{ google: { thought_signature: 'skip_thought_signature_validator' } }, undefined], [undefined, undefined]])
  })

  it('is asked for nothing that it would refuse', async () => {
    const provider = await createProvider({ ...gemini, effort: 'max' }, settings, { request() {}, response() {} })
    const specs = TOOLS.map(toolSpec)
    const body = provider.buildBody({ system: '', messages: [], tools: specs, maxTokens: 100 }) as Body
    expect(body.reasoning_effort).toBe('xhigh')
    // Nothing else is missing.
    const without = JSON.parse(JSON.stringify(specs, (key, value: unknown) => (key === 'additionalProperties' ? undefined : value))) as typeof specs
    expect(JSON.stringify(specs)).toContain('additionalProperties')
    expect(body.tools).toEqual(without.map(({ name, description, inputSchema: parameters }) => ({ type: 'function', function: { name, description, parameters } })))
  })

  it('gets the tools of others in words that its own schemas have', async () => {
    const text = { type: 'string' }
    const inputSchema = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object' as const,
      properties: {
        // These two are names here, not words of the schema.
        propertyNames: { ...text, const: 'x' },
        limit: { type: 'integer', exclusiveMinimum: 0, minimum: 0 },
        list: { type: 'array', items: { type: 'object', properties: { a: { ...text, $comment: '' } }, required: ['a'], additionalProperties: false } },
        either: { anyOf: [text, { type: 'object' }, { type: 'number', exclusiveMaximum: 9 }] },
        // Google wants to know a type, and the parts of an object or a list.
        anything: { description: 'Any value' },
        map: { type: 'object', propertyNames: text, additionalProperties: text },
        items: { type: 'array', items: {} }
      },
      required: ['propertyNames', 'map'],
      additionalProperties: false
    }
    const provider = await createProvider(gemini, settings, { request() {}, response() {} })
    const nothing = { name: 'List', description: 'Takes nothing.', inputSchema: { type: 'object' as const, properties: {} } }
    const { tools } = JSON.parse(JSON.stringify(provider.buildBody({ system: '', messages: [], tools: [{ name: 'T', description: 'D', inputSchema }, nothing], maxTokens: 100 }))) as Body
    expect(tools).toEqual([
      {
        type: 'function',
        function: {
          name: 'T',
          description: 'D',
          parameters: {
            type: 'object',
            properties: {
              propertyNames: text,
              limit: { type: 'integer', minimum: 0 },
              list: { type: 'array', items: { type: 'object', properties: { a: text }, required: ['a'] } },
              either: { anyOf: [text, { type: 'number' }] }
            },
            required: ['propertyNames']
          }
        }
      },
      { type: 'function', function: { name: 'List', description: 'Takes nothing.' } }
    ])
  })
})

describe('OpenRouter and Kilo', () => {
  const picked = (host: string, id: string, more: Partial<HostModel> = {}): ModelProfile =>
    hostProfile(hostBy(host), { id, name: id, contextWindow: 1_000_000, efforts: ['high'], pricing: { input: 1, output: 4, source: 'a list' }, ...more }, 'builtin')
  const thinks = (...reasoning_details: object[]) => ({ choices: [{ index: 0, delta: { reasoning: 'Hm', reasoning_details } }] })
  const text = (text: string | undefined, more = {}) => ({ type: 'reasoning.text', text, format: 'anthropic-claude-v1', index: 0, ...more })
  const reads = { index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'Read', arguments: '{"file_path":"README.md"}' } }] }, finish_reason: 'tool_calls' }

  it('get back what a model thought, as they sent it, with the calls it made', async () => {
    const asked = serve((_, n) =>
      n > 1
        ? says('Read.')
        : stream(
            thinks(text('The ', { signature: null })),
            thinks(text('README'), text(' first.')),
            thinks({ type: 'reasoning.text', signature: 'c2ln', format: 'anthropic-claude-v1', index: 0 }),
            // A signature ends what it signs, and each of these is whole, though all have the same index.
            thinks(text('Then the rest.')),
            thinks({ type: 'reasoning.encrypted', data: 'QQ==', id: 'a', index: 0 }, { type: 'reasoning.encrypted', data: 'Qg==', id: 'b', index: 0 }),
            thinks({ type: 'reasoning.summary', summary: 'Two ', index: 0 }),
            thinks({ type: 'reasoning.summary', summary: 'steps.', index: 0 }),
            { choices: [reads] }
          )
    )
    const { send, items } = await lane(picked('openrouter', 'anthropic/claude-opus-5.6'))
    await send('Read it.')
    expect(asked).toHaveLength(2)
    expect(asked[1]!.body.messages.find((m) => m.role === 'assistant')).toMatchObject({
      tool_calls: [{ id: 'call_1' }],
      reasoning_details: [
        text('The README first.', { signature: 'c2ln' }),
        text('Then the rest.'),
        { type: 'reasoning.encrypted', data: 'QQ==', id: 'a', index: 0 },
        { type: 'reasoning.encrypted', data: 'Qg==', id: 'b', index: 0 },
        { type: 'reasoning.summary', summary: 'Two steps.', index: 0 }
      ]
    })
    // You see what it thought once.
    expect([...items.values()].filter((item) => item.kind === 'thinking')).toMatchObject([{ text: 'Hm'.repeat(7) }])
  })

  it('are asked to remember the prompt for Claude, which others do by themselves', async () => {
    const asked = serve(() => says('Fine.'))
    for (const id of ['anthropic/claude-opus-5.6', '~anthropic/claude-sonnet-latest', 'openai/gpt-6.2-sol']) await ask(picked('openrouter', id))
    expect(asked.map(({ body }) => (body as Body & { cache_control?: object }).cache_control)).toEqual([{ type: 'ephemeral' }, { type: 'ephemeral' }, undefined])
  })

  it('say what an answer cost, and CTB Code takes their word for it', async () => {
    const usage = { prompt_tokens: 1000, completion_tokens: 10, cost: 0.0123, is_byok: false, prompt_tokens_details: { cached_tokens: 300, cache_write_tokens: 600 }, cost_details: { upstream_inference_cost: 0.0123 } }
    serve((_, n) => stream({ choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: 'stop' }] }, { choices: [], usage: n === 1 ? usage : { ...usage, cost: 0.001, is_byok: true } }))
    // A router has no price of its own.
    const auto = picked('openrouter', 'openrouter/auto', { pricing: VARYING_PRICE })
    expect((await ask(auto)).usage).toEqual({ inputTokens: 100, cacheReadTokens: 300, cacheWriteTokens: 600, outputTokens: 10, reasoningTokens: 0, costUsd: 0.0123 })
    // With your own key at the model's maker, you pay there, too.
    expect((await ask(auto)).usage.costUsd).toBeCloseTo(0.0133, 9)
  })

  it('take no other words for a cost than theirs', async () => {
    serve(() => stream({ choices: [{ index: 0, delta: { content: 'Hi' }, finish_reason: 'stop' }] }, { choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 5 } }))
    expect((await ask(profile('nvidia-nemotron-3.5-super-vl'))).usage).not.toHaveProperty('costUsd')
  })

  it('may lose old results on the way, unless their maker wants the conversation as it was', () => {
    const may = (id: string) => mayTrim(picked('kilo', id))
    expect(['openai/gpt-6.2-sol', 'google/gemma-4-31b-it:free', 'kilo-auto/free'].map(may)).toEqual([true, true, true])
    expect(['anthropic/claude-opus-5.6', '~anthropic/claude-sonnet-latest', 'google/gemini-helium', 'z-ai/glm-5.3:free'].map(may)).toEqual([false, false, false, false])
    // And as before, for the makers themselves, and for any other server.
    expect(['glm-5.4', 'gemini-helium', 'claude-api-haiku', 'nvidia-nemotron-3.5-super-vl'].map((id) => mayTrim(profile(id)))).toEqual([false, false, false, true])
  })

  it('a model of Kilo that costs something is not asked for without a key', async () => {
    const asked = serve(() => says('Hello.'))
    vi.stubEnv('KILO_API_KEY', '')
    for (const p of [picked('kilo', 'anthropic/claude-opus-5.6'), picked('kilo', 'kilo-auto/balanced', { pricing: VARYING_PRICE })]) {
      await expect(ask(p)).rejects.toMatchObject({ message: 'No API key: the environment variable KILO_API_KEY is not set.' })
    }
    expect(asked).toHaveLength(0)
  })
})

describe('an error', () => {
  const NOW = Date.UTC(2026, 11, 31, 3, 0)
  beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }))
  afterEach(() => void vi.useRealTimers())

  const quota = (retryDelay: string) => [
    { error: { code: 429, message: 'You exceeded your current quota.', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.Help' }, { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay }] } }
  ]
  const behind = (raw: string) => ({ error: { message: 'Provider returned error', code: 429, metadata: { raw, provider_name: 'Decart' } } })
  const BUSY = 'z-ai/glm-5.3:free is temporarily rate-limited upstream. Please retry shortly.'
  const again = { retryable: true, hint: 'Wait a moment and send again.' }

  it.each([
    ['Google’s limit a minute', 'gemini-helium', 429, quota('13s'), {}, { ...again, message: 'Rate limited (429): You exceeded your current quota.', waitMs: 13_000 }],
    ['Google’s limit a day', 'gemini-helium', 429, quota('45706s'), {}, { retryable: false, hint: 'The server takes requests again in 12 h 42 min.' }],
    ['Google’s word for a wrong key', 'gemini-helium', 400, [{ error: { code: 400, message: 'Please pass a valid API key' } }], {}, { retryable: false, message: 'API error 400: Please pass a valid API key' }],
    ['OpenRouter’s limit a day, until midnight UTC', 'openrouter-glm-5.3', 429, { error: { code: 429, message: 'Rate limit exceeded: free-models-per-day' } }, { 'x-ratelimit-reset': String(Date.UTC(2027, 0, 1)) }, { retryable: false, hint: 'The server takes requests again in 21 h.' }],
    ['a server behind OpenRouter', 'openrouter-glm-5.3', 429, behind(BUSY), { 'retry-after': '1' }, { ...again, message: `Rate limited (429): ${BUSY}`, waitMs: 1000 }],
    ['one that answers in JSON', 'openrouter-glm-5.3', 429, behind('{"error":{"message":"Slow down."}}'), {}, { ...again, message: 'Rate limited (429): Slow down.', waitMs: undefined }],
    ['Kilo’s limit without a key', 'kilo-nemotron-3.5-super-vl', 429, { error: { code: 'PROMOTION_MODEL_LIMIT_REACHED', message: 'Sign up for free to continue.' } }, { 'x-should-retry': 'false' }, { retryable: false, message: 'Rate limited (429): Sign up for free to continue.', hint: undefined }],
    ['Kilo’s limit with one', 'kilo-nemotron-3.5-super-vl', 429, { error: 'Rate limit exceeded', message: 'Free model usage limit reached.' }, { 'x-should-retry': 'false' }, { retryable: false, message: 'Rate limited (429): Free model usage limit reached.' }],
    ['NVIDIA’s trouble', 'nvidia-nemotron-3.5-super-vl', 503, { message: 'content safety screening is temporarily unavailable' }, {}, { retryable: true, message: 'API error 503: content safety screening is temporarily unavailable', hint: 'The trouble is at NVIDIA, and may last for hours. To go on now, add a lane with another model: More models… there shows all that NVIDIA has.' }],
    ['a request that took Kilo too long', 'kilo-nemotron-3.5-super-vl', 408, { error: { message: 'Request timed out.' } }, {}, { retryable: true, message: 'API error 408: Request timed out.', hint: undefined }],
    ['NVIDIA’s end of a model', 'nvidia-nemotron-3.5-super-vl', 404, { status: 404, title: 'Not Found', detail: 'Function not found for account.' }, {}, { retryable: false, message: 'API error 404: Function not found for account.' }]
  ])('is told in the server’s words, with what it says of the next try: %s', async (_, id, status, body, headers, expected) => {
    serve(() => Response.json(body, { status, headers: headers as Record<string, string> }))
    expect(await errorOf(profile(id))).toMatchObject(expected)
  })

  it('in an answer that had begun counts by the code inside', async () => {
    const fails = (code: number, message: string, metadata = {}) =>
      serve(() => stream({ choices: [{ index: 0, delta: { content: 'Let' } }] }, { error: { code, message, metadata }, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] }))
    fails(502, 'Provider disconnected')
    expect(await errorOf(profile('openrouter-glm-5.3'))).toMatchObject({ retryable: true, message: 'API error 502: Provider disconnected' })
    fails(429, 'Provider returned error', { raw: BUSY })
    expect(await errorOf(profile('openrouter-glm-5.3'))).toMatchObject({ ...again, message: `Rate limited (429): ${BUSY}` })
    fails(403, 'Flagged')
    expect(await errorOf(profile('openrouter-glm-5.3'))).toMatchObject({ retryable: false, message: 'API error 403: Flagged' })
  })
})

describe('a request that fails', () => {
  const busy = (headers = {}) => Response.json({ error: { message: 'Too many requests.' } }, { status: 429, headers })
  /** What it waited, in seconds, without the random quarter on top. */
  const seconds = (asked: readonly number[]) => {
    expect(waits).toHaveLength(asked.length)
    for (const [i, s] of asked.entries()) {
      expect(waits[i]).toBeGreaterThanOrEqual(s * 1000)
      expect(waits[i]).toBeLessThanOrEqual(s * 1250)
    }
  }

  it('is sent again a few times, later each time, and by nobody else', async () => {
    const asked = serve(() => busy())
    const { send, notices } = await lane(profile('nvidia-nemotron-3.5-super-vl'))
    await send('Hello?')
    expect(asked).toHaveLength(1 + RETRY_WAITS.length)
    seconds(RETRY_WAITS)
    const words = 'Rate limited (429): Too many requests.'
    expect(notices()).toEqual([...RETRY_WAITS.map((s) => `${words} Trying again in ${s} s.`), `${words}\nWait a moment and send again.`])
    // Longer than a limit a minute lasts.
    expect(RETRY_WAITS.reduce((sum, s) => sum + s)).toBeGreaterThan(60)
  })

  it('waits as long as the server says, if that is longer', async () => {
    serve((_, n) => (n === 1 ? busy({ 'retry-after': '41' }) : n === 2 ? busy({ 'retry-after': '1' }) : says('Here I am.')))
    const { send, notices } = await lane(profile('nvidia-nemotron-3.5-super-vl'))
    await send('Hello?')
    seconds([41, 4])
    expect(notices()[0]).toBe('Rate limited (429): Too many requests. Trying again in 41 s.')
  })

  it('is not sent again when the server will not take it for hours', async () => {
    const asked = serve(() => busy({ 'retry-after': '7200' }))
    const { send, notices } = await lane(profile('nvidia-nemotron-3.5-super-vl'))
    await send('Hello?')
    expect(asked).toHaveLength(1)
    expect(notices()).toEqual(['Rate limited (429): Too many requests.\nThe server takes requests again in 2 h.'])
  })

  it('to sum the conversation up is no exception', async () => {
    serve((_, n) => (n === 2 ? busy() : says('We said hello.')))
    const { send, loop } = await lane(profile('nvidia-nemotron-3.5-super-vl'))
    await send('Hello?')
    await loop.compact(new AbortController().signal, 'manual')
    seconds([2])
    expect(JSON.stringify(loop.history)).toContain('We said hello.')
  })

  it('to Claude is sent again by the loop alone, too', async () => {
    const asked = serve(() => Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, { status: 529, headers: { 'retry-after': '3' } }))
    const provider = new AnthropicProvider('claude-haiku-5-5', { baseURL: 'https://api.anthropic.com', apiKey: 'k', fetch })
    const failed = provider.stream({ system: '', messages: [], tools: [], maxTokens: 100, signal: new AbortController().signal }, sink)
    await expect(failed).rejects.toMatchObject({ retryable: true, waitMs: 3000 })
    expect(asked).toHaveLength(1)
  })
})
