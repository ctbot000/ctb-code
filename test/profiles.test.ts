import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PROFILES, DEFAULT_SESSION_PROFILES, LIST_PRICES, VARYING_PRICE } from '@shared/models'
import { blankProfile, ollamaProfile, onServer, priceNote, repairProfile, withAddress, withModel, withPrice } from '@shared/profiles'
import { serverProfile } from '@shared/servers'
import type { ModelProfile } from '@shared/types'
import { SettingsStore } from '../src/main/settings'

// The form for a model profile. In the fourth scored run, a profile for Claude
// Code was made with it: it kept LM Studio's address, a window of 32,768 and
// prices of zero.

const HAIKU = LIST_PRICES['claude-haiku-5-5']!
const blank = blankProfile()
const claudeCode = (draft: ModelProfile, saved = blank) => onServer(draft, saved, 'claude-agent-sdk', draft.provider)

/** What that run's profile looked like, once its address had been emptied by hand. */
const OLD_FORM: ModelProfile = {
  id: 'custom-1',
  label: 'Claude Code / Haiku 5.5',
  description: '',
  engine: 'claude-agent-sdk',
  provider: 'openai',
  model: 'claude-haiku-5-5',
  baseUrl: '',
  apiKeyEnv: '',
  effort: 'low',
  contextWindow: 32768,
  maxOutputTokens: 8192,
  pricing: { input: 0, output: 0 }
}

describe('a new profile for Claude Code', () => {
  const wanted = { engine: 'claude-agent-sdk', provider: 'anthropic', baseUrl: '', apiKeyEnv: '', contextWindow: 1_000_000, maxOutputTokens: 64_000, pricing: HAIKU }

  it('has nothing of another server, and the price of its model, whichever you choose first', () => {
    expect(blank).toMatchObject({ provider: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', contextWindow: 32768 })
    expect(withModel(claudeCode(blank), 'claude-haiku-5-5')).toMatchObject(wanted)
    expect(claudeCode(withModel(blank, 'claude-haiku-5-5'))).toMatchObject(wanted)
  })

  it('is what the built-in ones are', () => {
    // The free ones have a price of their own: none.
    for (const { model, baseUrl = '', contextWindow, maxOutputTokens, pricing } of DEFAULT_PROFILES.filter((p) => p.engine === 'claude-agent-sdk' && p.badge !== 'free')) {
      const made = withModel(withAddress(claudeCode(blank), baseUrl), model)
      if (!baseUrl) expect(made, model).toMatchObject({ contextWindow, maxOutputTokens })
      expect(made.pricing, model).toEqual(pricing)
    }
  })

  it('takes a smaller window with an address, for a model of your own', () => {
    let draft = claudeCode(blank)
    for (const typed of ['h', 'http://127.0.0.1:1', 'http://127.0.0.1:11434']) draft = withAddress(draft, typed)
    expect(draft).toMatchObject({ baseUrl: 'http://127.0.0.1:11434', contextWindow: 65536, maxOutputTokens: 16384 })
    expect(withAddress(draft, '')).toMatchObject({ contextWindow: 1_000_000, maxOutputTokens: 64_000 })
    // A window you typed stays.
    expect(withAddress({ ...draft, contextWindow: 98304 }, '')).toMatchObject({ contextWindow: 98304, maxOutputTokens: 64_000 })
  })
})

describe('changing a profile', () => {
  const opus = DEFAULT_PROFILES.find((p) => p.id === 'claude-code-opus')!

  it('gets back what was saved, at the engine and format it was saved with', () => {
    const saved = { ...opus, contextWindow: 200_000 }
    const away = onServer(saved, saved, 'builtin', 'ollama')
    expect(away).toMatchObject({ provider: 'ollama', contextWindow: 16384, pricing: { input: 0, output: 0, source: 'runs locally' } })
    expect(claudeCode(away, saved)).toEqual({ ...saved, baseUrl: undefined, apiKeyEnv: undefined })
    // But the price is that of the model it has now.
    expect(claudeCode(withModel(away, 'claude-haiku-5-5'), saved).pricing).toEqual(HAIKU)
    expect(claudeCode(withModel(away, 'some-model'), saved).pricing).toEqual({ input: 0, output: 0 })
  })

  it('brings along the price of a model CTB Code knows, and none of another', () => {
    expect(withModel(opus, 'claude-sonnet-5-6').pricing).toEqual(LIST_PRICES['claude-sonnet-5-6'])
    expect(withModel(opus, 'claude-opus-5-').pricing).toEqual({ input: 0, output: 0 })
    const own = serverProfile({ id: 's', name: 'Mac mini', url: 'http://192.168.0.10:8000', apiKeyEnv: '' }, { id: 'qwen4-35b' }, 'anthropic')
    expect(withModel(own, 'gemma4-12b').pricing).toEqual({ input: 0, output: 0, source: 'runs locally' })
    expect(withModel(ollamaProfile('gemma4:12b'), 'glm-5.4').pricing!.input).toBe(0)
  })

  it('leaves a price you typed alone', () => {
    const typed = withPrice(withPrice(opus, 'input', 3), 'output', 15)
    expect(typed.pricing).toEqual({ input: 3, output: 15, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 })
    expect(withModel(typed, 'claude-haiku-5-5').pricing).toEqual(typed.pricing)
  })

  it('says what a price holds beyond the two numbers in the form', () => {
    expect(priceNote(HAIKU)).toBe('Anthropic list price, 2026-12. Cached input: $0.01. A request with over 100,000 tokens in its prompt costs 5 times as much.')
    expect(priceNote(withPrice(opus, 'input', 3).pricing)).toBe('Your own. Cached input: $0.2.')
    expect(priceNote({ input: 1, output: 2 })).toBe('Your own. Cached input counts at the full price.')
    expect(priceNote(blank.pricing)).toContain('its costs show as $0')
    expect(priceNote(ollamaProfile('x').pricing)).toBe('Free: it runs locally.')
    const gemini = DEFAULT_PROFILES.find((p) => p.id === 'gemini-helium')!
    expect(priceNote(gemini.pricing)).toBe('Free, up to the limits of its plan.')
    // Another model of the same host may cost something.
    expect(priceNote(withModel(gemini, 'gemini-4-neon').pricing)).toContain('CTB Code knows no price')
    expect(priceNote(VARYING_PRICE)).toBe('It varies with the model that answers. Each answer says what it cost.')
    expect(priceNote({ input: 2, output: 12, cacheRead: 0.2, longPrompt: { over: 200_000, times: 2, timesOutput: 1.5 }, source: 'models.dev, 2027-01-01' })).toBe(
      'models.dev, 2027-01-01. Cached input: $0.2. A request with over 200,000 tokens in its prompt costs 2 times as much, and its answer 1.5 times.'
    )
  })
})

it('a built-in one that CTB Code translates for keeps its format, also when you look at the other engine first', () => {
  const nvidia = DEFAULT_PROFILES.find((p) => p.id === 'claude-code-nvidia-nemotron-3.5-super-vl')!
  const own = onServer(nvidia, nvidia, 'builtin', nvidia.provider)
  expect(own).toMatchObject({ engine: 'builtin', provider: 'openai' })
  for (const draft of [nvidia, own]) expect(onServer(draft, nvidia, 'claude-agent-sdk', draft.provider)).toEqual(nvidia)
})

it('a model of a hosted API stays there when you look at the other engine, and may still go elsewhere', () => {
  const own = DEFAULT_PROFILES.find((p) => p.id === 'openrouter-glm-5.3')!
  const inHarness = claudeCode(own, own)
  expect(inHarness).toEqual({ ...own, engine: 'claude-agent-sdk', provider: 'anthropic', baseUrl: 'https://openrouter.ai/api' })
  expect(onServer(inHarness, own, 'builtin', 'anthropic')).toEqual(own)
  // Another format than the host's: you mean another server.
  expect(onServer(own, own, 'builtin', 'ollama')).toMatchObject({ provider: 'ollama', baseUrl: '', apiKeyEnv: '', contextWindow: 16384 })
})

describe('profiles saved before', () => {
  it('lose what the older form had left in one for Claude Code', () => {
    const { pricing: _, ...rest } = OLD_FORM
    expect(repairProfile(OLD_FORM)).toEqual({ ...rest, provider: 'anthropic', contextWindow: 1_000_000, maxOutputTokens: 64_000, pricing: HAIKU })
    expect(repairProfile({ ...OLD_FORM, baseUrl: 'http://127.0.0.1:1234/v1' }).baseUrl).toBe('')
    // What you had typed stays.
    const yours = { ...OLD_FORM, model: 'qwen4:8b', baseUrl: 'http://127.0.0.1:11434', contextWindow: 98304, pricing: { input: 1, output: 2 } }
    expect(repairProfile(yours)).toEqual({ ...yours, provider: 'anthropic', maxOutputTokens: 16384 })
  })

  it('get the prices as they are now, when CTB Code had filled them in', () => {
    const { longPrompt: _, ...before } = HAIKU
    const haiku = DEFAULT_PROFILES.find((p) => p.id === 'claude-api-haiku')!
    expect(repairProfile({ ...haiku, pricing: before })).toEqual(haiku)
    // A model that is no longer on the list keeps the price it had.
    const older = { ...haiku, model: 'claude-opus-5', pricing: { input: 5, output: 25, source: 'Anthropic list price, 2026-09' } }
    expect(repairProfile(older)).toEqual(older)
    for (const profile of DEFAULT_PROFILES) expect(repairProfile(profile), profile.id).toEqual(profile)
  })

  describe('when the settings are read', () => {
    let dir: string
    beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'ctb-settings-'))))
    afterEach(() => rmSync(dir, { recursive: true, force: true }))
    const read = (...profiles: ModelProfile[]) => {
      writeFileSync(join(dir, 'settings.json'), JSON.stringify({ profiles }))
      return new SettingsStore(join(dir, 'settings.json'))
    }

    it('are put right', () => {
      expect(read(OLD_FORM).profile('custom-1')).toMatchObject({ provider: 'anthropic', contextWindow: 1_000_000, pricing: HAIKU })
    })

    it('go when CTB Code no longer has them built in, unless you gave them another model', () => {
      const retired = { ...ollamaProfile('ornith-1.5:9b'), id: 'local-ornith-1.5' }
      const yours = { ...retired, id: 'claude-code-local', model: 'gemma4:12b' }
      const own = { ...retired, id: 'ollama-ornith-1-5-9b' }
      const { profiles } = read(retired, yours, own).get()
      expect(profiles.map((p) => p.id)).toEqual(['claude-code-local', 'ollama-ornith-1-5-9b', ...DEFAULT_PROFILES.map((p) => p.id)])
      for (const id of DEFAULT_SESSION_PROFILES) expect(profiles.map((p) => p.id)).toContain(id)
    })
  })
})
