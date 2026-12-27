import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZAI_OPENAI_URLS } from '@shared/models'
import type { AppSettings, ModelProfile } from '@shared/types'
import { createProvider, findZaiEndpoint } from '../src/main/providers/registry'
import type { ProviderError, StreamSink } from '../src/main/providers/types'

// What CTB Code says when Z.ai will not serve a key. The first body is the
// answer the GLM lane of the second scored run got, on the Coding Plan's
// endpoint; the others are from Z.ai's list of errors.

const [GENERAL, CODING] = ZAI_OPENAI_URLS as [string, string]
const NO_CREDIT = { error: { code: '1113', message: 'Insufficient balance or no resource package. Please recharge.' } }

const sink: StreamSink = { text() {}, thinking() {}, restart() {}, toolCallStart() {}, toolCallDelta() {} }
const refuse = (body: unknown) => Response.json(body, { status: 429, headers: { 'x-should-retry': 'false' } })

/** Z.ai as `answer` has it, by endpoint; returns the endpoints asked. */
function zai(answer: (url: string) => Response): string[] {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input).replace('/chat/completions', '')
    asked.push(url)
    return answer(url)
  })
  return asked
}

let n = 0
/** Each test has a key of its own, as the endpoint found for one is remembered. */
function profile(baseUrl = ''): ModelProfile {
  process.env['ZAI_TEST_KEY'] = `key-${++n}`
  return { id: 'glm', label: 'GLM', description: '', engine: 'builtin', provider: 'openai', model: 'glm-5.4', baseUrl, apiKeyEnv: 'ZAI_TEST_KEY', contextWindow: 1_000_000, maxOutputTokens: 100 }
}
const tap = { request() {}, response() {} }
const settings = { servers: [] } as unknown as AppSettings

async function errorOf(p: ModelProfile): Promise<ProviderError> {
  const provider = await createProvider(p, settings, tap)
  return provider.stream({ system: '', messages: [], tools: [], maxTokens: 1, signal: new AbortController().signal }, sink).then(
    () => Promise.reject(new Error('It answered.')),
    (e: ProviderError) => e
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('code 1113', () => {
  it('on the Coding Plan’s endpoint, is about the plan', async () => {
    zai(() => refuse(NO_CREDIT))
    const error = await errorOf(profile(CODING))
    expect(error.message).toBe('Z.ai finds no active GLM Coding Plan for this key (code 1113).')
    expect(error.hint).toContain('Renew the plan at z.ai')
    expect(error.hint).not.toContain('use a GLM Coding Plan key')
    expect(error.retryable).toBe(false)
  })

  it('on the general endpoint, is about credit, or a plan’s key in the wrong place', async () => {
    zai(() => refuse(NO_CREDIT))
    const error = await errorOf(profile(GENERAL))
    expect(error.message).toBe('Z.ai says the account has no credit left (code 1113).')
    expect(error.hint).toContain('leave the model\'s address empty in Settings')
  })

  it('makes the next session look for an endpoint again', async () => {
    let served = CODING
    const p = profile()
    const asked = zai((url) => (url === served ? Response.json({}) : refuse(NO_CREDIT)))
    expect((await createProvider(p, settings, tap)).endpoint()).toBe(`POST ${CODING}/chat/completions`)
    // Found once, it is remembered…
    asked.length = 0
    await createProvider(p, settings, tap)
    expect(asked).toEqual([])
    // …until the plan ends, and the account has credit instead.
    served = GENERAL
    await errorOf(p)
    expect((await createProvider(p, settings, tap)).endpoint()).toBe(`POST ${GENERAL}/chat/completions`)
  })

  it('from both endpoints, says the key can pay for nothing', async () => {
    zai(() => refuse(NO_CREDIT))
    await expect(findZaiEndpoint('key-empty')).rejects.toMatchObject({
      message: 'Z.ai finds neither an active GLM Coding Plan nor any pay-as-you-go credit for this key (code 1113).',
      hint: 'Renew the plan or add credit at z.ai, then send again.'
    })
  })
})

describe('a plan’s limits', () => {
  it('are told in Z.ai’s words, and not tried again', async () => {
    zai(() => refuse({ error: { code: '1308', message: 'Usage limit reached for 5 hours. Your limit will reset at 2026-12-22 18:00' } }))
    const error = await errorOf(profile(CODING))
    expect(error).toMatchObject({ message: 'Z.ai: Usage limit reached for 5 hours. Your limit will reset at 2026-12-22 18:00 (code 1308)', hint: undefined, retryable: false })
  })

  it('are not the ordinary rate limit, which is', async () => {
    zai(() => refuse({ error: { code: '1302', message: 'Rate limit reached for requests' } }))
    expect(await errorOf(profile(CODING))).toMatchObject({ retryable: true, hint: 'Wait a moment and send again.' })
  })
})
