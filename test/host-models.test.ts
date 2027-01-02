import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hostProfile, missingKey, profileFor, tooSmallForHarness, type HostModel } from '@shared/host-models'
import { hostBy, hostOf, HOSTS, isTranslated } from '@shared/hosts'
import { DEFAULT_PROFILES, FREE_PRICE, VARYING_PRICE } from '@shared/models'
import { repairProfile } from '@shared/profiles'
import type { ModelProfile } from '@shared/types'
import { inTrouble } from '../src/main/providers/gateway-trouble'
import { hostModels } from '../src/main/providers/host-lists'
import { hostStatus, providerStatus } from '../src/main/settings'
import lists from './helpers/host-lists.json'

// All that the hosted APIs have for an agent. In helpers/host-lists.json are a
// few entries of each list, as they came on 2027-01-01, without what CTB Code
// does not read.

const AT = {
  openrouter: 'https://openrouter.ai/api/v1/models',
  kilo: 'https://ai-gateway.kilo.ai/api/v1/models',
  nvidia: 'https://integrate.api.nvidia.com/v1/models',
  google: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
  catalogue: 'https://models.dev/api.json'
}

let asked: { url: string; key: string | null }[]
/** What the addresses answer with, where a test has something else than the lists. */
let instead: Record<string, () => Response>

beforeEach(() => {
  asked = []
  instead = {}
  const as: Record<string, unknown> = { [AT.openrouter]: lists.openrouter, [AT.kilo]: lists.kilo, [AT.nvidia]: lists.nvidia, [AT.catalogue]: lists.catalogue }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push({ url, key: new Headers(init?.headers).get('authorization') })
    return instead[url]?.() ?? Response.json(as[url], { status: as[url] ? 200 : 404 })
  })
  for (const { apiKeyEnv } of HOSTS) vi.stubEnv(apiKeyEnv, '')
  vi.useFakeTimers({ now: new Date(2027, 0, 1, 12), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const model = async (host: string, id: string): Promise<HostModel> => (await hostModels()).find((offer) => offer.host === host)!.models.find((m) => m.id === id)!

describe('the lists of the hosts', () => {
  beforeEach(async () => {
    await hostModels(true)
    asked = []
  })

  it('say which models can work as an agent, the newest first', async () => {
    const offers = await hostModels()
    expect(offers.map(({ host, models, leftOut, problem }) => [host, models.map(({ id }) => id), leftOut, problem])).toEqual([
      ['zai', ['glm-5.3-flash', 'glm-4.5-flash'], 0, undefined],
      ['kilo', ['recursive/flint-v1.1', 'anthropic/claude-sonnet-4.5', 'upstage/solar-mini-4-5-free', 'kilo-auto/balanced'], 1, undefined],
      // One answers only in batches, one speaks, and one calls no tools.
      ['openrouter', ['openrouter/auto', 'anthropic/claude-haiku-5.5', 'z-ai/glm-5.3:free'], 3, undefined],
      // One watches what others say, and nobody describes the third.
      ['nvidia', ['thinkingmachines/inkling-2-small'], 2, undefined],
      // One paints, and one speaks.
      ['gemini', ['gemini-4-argon', 'gemini-3.1-pro-preview'], 2, undefined]
    ])
  })

  it('leave out what calls tools and writes no text, should there be one', async () => {
    const [router] = lists.openrouter.data
    instead[AT.openrouter] = () => Response.json({ data: [router, { ...router, id: 'openrouter/paints', architecture: { output_modalities: ['image'] } }] })
    const [, , openrouter] = await hostModels(true)
    expect(openrouter).toMatchObject({ models: [{ id: 'openrouter/auto' }], leftOut: 1 })
  })

  it('say what there is to know of each', async () => {
    const levels = ['low', 'medium', 'high', 'xhigh', 'max']
    expect(await model('openrouter', 'anthropic/claude-haiku-5.5')).toEqual({
      id: 'anthropic/claude-haiku-5.5',
      name: 'Claude Haiku 5.5',
      released: '2026-10-07',
      contextWindow: 1_000_000,
      maxOutputTokens: 128_000,
      efforts: levels,
      pricing: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, cacheWrite1h: 0.2, longPrompt: { over: 100_000, times: 5 }, source: 'OpenRouter’s list, 2027-01-01' }
    })
    expect(await model('nvidia', 'thinkingmachines/inkling-2-small')).toEqual({
      id: 'thinkingmachines/inkling-2-small',
      name: 'Inkling 2 Small',
      released: '2026-11-05',
      contextWindow: 1_048_576,
      maxOutputTokens: 131_072,
      efforts: levels,
      pricing: FREE_PRICE
    })
    expect(await model('gemini', 'gemini-3.1-pro-preview')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      pricing: { input: 2, output: 12, cacheRead: 0.2, longPrompt: { over: 200_000, times: 2, timesOutput: 1.5 }, source: 'models.dev, 2027-01-01' }
    })
    expect(await model('kilo', 'upstage/solar-mini-4-5-free')).toMatchObject({ name: 'Solar Mini 4.5 (free)', learns: true, onlyOpenAI: true, pricing: FREE_PRICE, efforts: ['low', 'medium', 'high'] })
    expect(await model('kilo', 'anthropic/claude-sonnet-4.5')).toMatchObject({ until: '2027-03-30' })
    expect(await model('gemini', 'gemini-4-argon')).toMatchObject({ deprecated: true })
  })

  it('tell what is free from what only has no price there', async () => {
    expect((await model('openrouter', 'z-ai/glm-5.3:free')).pricing).toEqual(FREE_PRICE)
    expect((await model('zai', 'glm-4.5-flash')).pricing).toEqual(FREE_PRICE)
    // It costs what the model costs that it picks.
    expect((await model('openrouter', 'openrouter/auto')).pricing).toEqual(VARYING_PRICE)
    expect((await model('kilo', 'kilo-auto/balanced')).pricing).toEqual(VARYING_PRICE)
    // Without a key, Kilo refuses this one.
    expect((await model('kilo', 'recursive/flint-v1.1')).pricing).toEqual({ input: 0, output: 0, source: 'Kilo’s list, 2027-01-01' })
  })

  it('are asked for once an hour, or when you say so', async () => {
    await hostModels()
    expect(asked).toEqual([])
    vi.setSystemTime(Date.now() + 3_600_000)
    await hostModels()
    expect(asked.map(({ url }) => url).sort()).toEqual([AT.kilo, AT.nvidia, AT.catalogue, AT.openrouter].sort())
    await hostModels(true)
    expect(asked).toHaveLength(8)
  })

  it('that do not come leave the others alone, and are asked for again', async () => {
    instead = { [AT.kilo]: () => new Response('Busy', { status: 503 }), [AT.openrouter]: () => { throw new TypeError('fetch failed') }, [AT.nvidia]: () => Response.json({ data: [{ id: 'new/model' }] }) }
    const offers = await hostModels(true)
    expect(offers.map(({ host, models, problem }) => [host, models.length, problem])).toEqual([
      ['zai', 2, undefined],
      ['kilo', 0, 'Kilo’s models are not to be had now: HTTP 503.'],
      ['openrouter', 0, 'OpenRouter’s models are not to be had now: no connection.'],
      ['nvidia', 0, 'NVIDIA’s models are not to be had now: its list is in a form that CTB Code does not know.'],
      ['gemini', 2, undefined]
    ])
    instead = {}
    asked = []
    expect((await hostModels()).filter(({ problem }) => problem).map(({ host }) => host)).toEqual(['nvidia'])
    expect(asked.map(({ url }) => url)).toEqual([AT.kilo, AT.openrouter])
  })

  it('want no key, but for Google’s, which gets yours, and nobody else does', async () => {
    for (const { apiKeyEnv } of HOSTS) vi.stubEnv(apiKeyEnv, `the ${apiKeyEnv}`)
    instead = { [AT.google]: () => Response.json({ object: 'list', data: [{ id: 'models/gemini-3.1-pro-preview' }, { id: 'models/gemini-embedding-2' }] }) }
    const { models, leftOut } = (await hostModels(true)).find(({ host }) => host === 'gemini')!
    // What Google has taken away is still in the catalogue.
    expect([models.map(({ id }) => id), leftOut]).toEqual([['gemini-3.1-pro-preview'], 1])
    expect(asked.filter(({ key }) => key)).toEqual([{ url: AT.google, key: 'Bearer the GEMINI_API_KEY' }])
  })
})

describe('a model of a host', () => {
  const profiles = async (host: string, id: string) => {
    const known = await model(host, id)
    return [hostProfile(hostBy(host), known, 'builtin'), hostProfile(hostBy(host), known, 'claude-agent-sdk')] as const
  }

  it('becomes a profile, on CTB Code’s loop or in Claude Code’s harness', async () => {
    const [own, inHarness] = await profiles('openrouter', 'anthropic/claude-haiku-5.5')
    const { pricing } = await model('openrouter', 'anthropic/claude-haiku-5.5')
    expect(own).toEqual({
      id: 'openrouter/anthropic/claude-haiku-5.5',
      label: 'Claude Haiku 5.5 · OpenRouter',
      description: '$0.1 in and $0.5 out per million tokens.',
      engine: 'builtin',
      provider: 'openai',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'anthropic/claude-haiku-5.5',
      apiKeyEnv: 'OPENROUTER_API_KEY',
      contextWindow: 1_000_000,
      maxOutputTokens: 32_768,
      effort: 'high',
      pricing,
      badge: 'cloud'
    })
    expect(inHarness).toEqual({
      ...own,
      id: 'claude-code-openrouter/anthropic/claude-haiku-5.5',
      label: 'Claude Code harness · Claude Haiku 5.5 · OpenRouter',
      description: 'In Claude Code\'s harness. $0.1 in and $0.5 out per million tokens.',
      engine: 'claude-agent-sdk',
      provider: 'anthropic',
      baseUrl: 'https://openrouter.ai/api'
    })
  })

  it('goes through the translator in Claude Code where it knows OpenAI’s format alone', async () => {
    const reached = async (host: string, id: string) => {
      const [, inHarness] = await profiles(host, id)
      return [inHarness.provider, inHarness.baseUrl, isTranslated(inHarness), inHarness.description.includes('translator')]
    }
    expect(await reached('kilo', 'upstage/solar-mini-4-5-free')).toEqual(['openai', 'https://ai-gateway.kilo.ai/api/v1', true, true])
    expect(await reached('kilo', 'kilo-auto/balanced')).toEqual(['anthropic', 'https://ai-gateway.kilo.ai/api', false, false])
    expect(await reached('nvidia', 'thinkingmachines/inkling-2-small')).toEqual(['openai', 'https://integrate.api.nvidia.com/v1', true, true])
    expect(await reached('gemini', 'gemini-4-argon')).toEqual(['openai', 'https://generativelanguage.googleapis.com/v1beta/openai', true, true])
  })

  it('of Z.ai is paid for with credit or with a Coding Plan, whichever the key has, unless it is free', async () => {
    expect((await profiles('zai', 'glm-5.3-flash')).map(({ baseUrl }) => baseUrl)).toEqual(['', 'https://api.z.ai/api/anthropic'])
    expect((await profiles('zai', 'glm-4.5-flash')).map(({ baseUrl }) => baseUrl)).toEqual(['https://api.z.ai/api/paas/v4', 'https://api.z.ai/api/anthropic'])
  })

  it('says what it costs, and what else you should know', async () => {
    const said = async (host: string, id: string) => (await profiles(host, id))[0].description
    expect(await said('kilo', 'upstage/solar-mini-4-5-free')).toBe('Free: up to an hourly limit. Your prompts may be used for training.')
    expect(await said('kilo', 'kilo-auto/balanced')).toBe('The price varies with the model that answers.')
    expect(await said('kilo', 'anthropic/claude-sonnet-4.5')).toMatch(/^\$3 in and \$15 out per million tokens\. .*Kilo takes it away on 2027-03-30\.$/)
    expect(await said('gemini', 'gemini-4-argon')).toBe(
      '$4 in and $20 out per million tokens. Without billing, some models cost nothing, up to a limit a day, and Google learns from your prompts. Google may take it away soon.'
    )
  })

  it('answers no longer than its window and its host allow, and says how hard it thinks only if it knows that', () => {
    const small: HostModel = { id: 'a/b', name: 'B', contextWindow: 32_768, efforts: ['low'], pricing: FREE_PRICE }
    const made = (more: Partial<HostModel>) => hostProfile(hostBy('openrouter'), { ...small, ...more }, 'builtin')
    expect(made({}).maxOutputTokens).toBe(8192)
    expect(made({ maxOutputTokens: 4096 }).maxOutputTokens).toBe(4096)
    expect(made({ contextWindow: 1_000_000 }).maxOutputTokens).toBe(32_768)
    expect(made({})).not.toHaveProperty('effort')
    expect([tooSmallForHarness(small), tooSmallForHarness({ ...small, contextWindow: 200_000 })]).toEqual([true, false])
  })

  it('is found among your profiles when it is there already', () => {
    for (const profile of DEFAULT_PROFILES.filter((p) => hostOf(p) && p.badge === 'free')) {
      const known = { id: profile.model } as HostModel
      expect(profileFor(DEFAULT_PROFILES, hostOf(profile)!, known, profile.engine)).toBe(profile)
      // Another host may have a model of the same name.
      for (const other of HOSTS) if (other !== hostOf(profile)) expect(profileFor(DEFAULT_PROFILES, other, known, profile.engine)).toBeUndefined()
    }
  })

  it('stays as it is when the settings are read again, and has an id of its own', async () => {
    const all = (await hostModels()).flatMap(({ host, models }) => models.flatMap((m) => [hostProfile(hostBy(host), m, 'builtin'), hostProfile(hostBy(host), m, 'claude-agent-sdk')]))
    expect(all).toHaveLength(24)
    for (const profile of all) expect(repairProfile(profile)).toEqual(profile)
    expect(new Set([...all, ...DEFAULT_PROFILES].map(({ id }) => id)).size).toBe(all.length + DEFAULT_PROFILES.length)
  })

  it('wants a key, except the free ones of Kilo', async () => {
    const wants = async (host: string, id: string) => missingKey(hostStatus(hostBy(host)), (await model(host, id)).pricing)
    expect(await wants('kilo', 'upstage/solar-mini-4-5-free')).toBeNull()
    for (const id of ['recursive/flint-v1.1', 'kilo-auto/balanced', 'anthropic/claude-sonnet-4.5']) expect(await wants('kilo', id)).toContain('set KILO_API_KEY')
    expect(await wants('openrouter', 'z-ai/glm-5.3:free')).toContain('set OPENROUTER_API_KEY')
    vi.stubEnv('KILO_API_KEY', 'a-key')
    expect(await wants('kilo', 'kilo-auto/balanced')).toBeNull()
  })
})

describe('what a gateway says of a model’s servers', () => {
  const GLYPH: HostModel = { id: '', name: 'Glyph', contextWindow: 1_000_000, efforts: [], pricing: FREE_PRICE }
  const on = (host: string, id: string): ModelProfile => ({ ...hostProfile(hostBy(host), { ...GLYPH, id }, 'builtin'), id })
  const servers = (...statuses: number[]) => () => Response.json({ data: { id: 'x', endpoints: statuses.map((status) => ({ name: 'Acme', status })) } })
  const at = (host: string, id: string) => `${hostBy(host).openaiUrl}/models/${id}/endpoints`

  it('tells of trouble when none of them is well, in whichever harness, and of nothing that nobody knows', async () => {
    instead = {
      [at('kilo', 'acme/down')]: servers(-2),
      [at('openrouter', 'acme/down')]: servers(-2, -5),
      [at('openrouter', 'acme/one-left')]: servers(-2, 0),
      [at('openrouter', 'acme/chooses')]: servers(),
      [at('openrouter', 'acme/odd')]: () => new Response('<html>')
    }
    const kilo = on('kilo', 'acme/down')
    const harness: ModelProfile = { ...kilo, id: 'harness', engine: 'claude-agent-sdk', provider: 'anthropic', baseUrl: hostBy('kilo').anthropicUrl }
    const asOpenAI = { ...kilo, id: 'other-key', apiKeyEnv: 'MY_KEY' }
    const well = ['acme/one-left', 'acme/chooses', 'acme/odd', 'acme/unknown'].map((id) => on('openrouter', id))
    const down = { ...on('openrouter', 'acme/down'), id: 'twice' }
    const others = [on('nvidia', 'acme/down'), ...DEFAULT_PROFILES.filter((p) => !p.baseUrl || p.baseUrl.includes('localhost'))]
    expect(await inTrouble([kilo, harness, asOpenAI, down, ...well, ...others])).toEqual(['acme/down', 'harness', 'other-key', 'twice'])
    // One request for each model, without a key, and none to any other host.
    expect(asked.map(({ url }) => url).sort()).toEqual([at('kilo', 'acme/down'), ...['acme/chooses', 'acme/down', 'acme/odd', 'acme/one-left', 'acme/unknown'].map((id) => at('openrouter', id))].sort())
    expect(asked.every(({ key }) => key === null)).toBe(true)
  })

  it('is asked again after a minute', async () => {
    const profile = on('kilo', 'acme/for-a-while')
    const now = async (...statuses: number[]) => {
      instead[at('kilo', 'acme/for-a-while')] = servers(...statuses)
      return inTrouble([profile])
    }
    expect(await now(-2)).toEqual(['acme/for-a-while'])
    vi.setSystemTime(Date.now() + 59_000)
    expect(await now(0)).toEqual(['acme/for-a-while'])
    vi.setSystemTime(Date.now() + 2000)
    expect(await now(0)).toEqual([])
    expect(asked).toHaveLength(2)
  })

  it('is part of what the start page asks for', async () => {
    instead[at('kilo', 'acme/down-today')] = servers(-2)
    const found = await providerStatus({ profiles: [on('kilo', 'acme/down-today')], ollamaUrl: 'http://127.0.0.1:1', servers: [], claudeCodeUserSettings: false, maxStepsPerTurn: 40, lanesTakeTurns: true })
    expect(found.troubled).toEqual(['acme/down-today'])
  })
})
