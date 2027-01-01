import { addressOn, hostOf, isTranslated } from './hosts'
import { FREE_PRICE, LIST_PRICES, LOCAL_PRICE, VARYING_PRICE } from './models'
import { baseUrlOn, serverAt } from './servers'
import type { EngineKind, ModelProfile, ModelServer, Pricing, ProviderKind } from './types'

// What the form for a model profile (Settings) fills in by itself.
//
// Address, key, window, longest answer and prices belong to the server that a
// model runs on. So they start over when you pick another engine or API
// format, and they follow the model's id and the address until you type your
// own. In the fourth scored run they did neither: the form had filled itself
// in for LM Studio, and left that there when Claude Code was picked. The lane
// looked for Claude at LM Studio's address, and then showed $0.00 for a turn
// that cost $0.03.

type ServerFields = Pick<ModelProfile, 'baseUrl' | 'apiKeyEnv' | 'contextWindow' | 'maxOutputTokens' | 'pricing'>

const LM_STUDIO = 'http://127.0.0.1:1234/v1'
const NO_PRICE: Pricing = { input: 0, output: 0 }

/** What a profile starts with on a kind of server. With Anthropic's format, an address means a server that is not Anthropic's. */
function startOn(provider: ProviderKind, engine: EngineKind, model: string, baseUrl: string): ServerFields {
  const pricing = LIST_PRICES[model.trim()] ?? NO_PRICE
  switch (provider) {
    case 'openai':
      return { baseUrl: LM_STUDIO, apiKeyEnv: '', contextWindow: 32_768, maxOutputTokens: 8192, pricing }
    case 'ollama':
      return { baseUrl: '', apiKeyEnv: '', contextWindow: 16_384, maxOutputTokens: 4096, pricing: LOCAL_PRICE }
    case 'anthropic': {
      const apiKeyEnv = engine === 'builtin' ? 'ANTHROPIC_API_KEY' : ''
      // Claude's own window would be far too large for a model on your computer:
      // Ollama would try to make room for all of it.
      return baseUrl ? { baseUrl, apiKeyEnv, contextWindow: 65_536, maxOutputTokens: 16_384, pricing } : { baseUrl, apiKeyEnv, contextWindow: 1_000_000, maxOutputTokens: 64_000, pricing }
    }
  }
}

/** Whether CTB Code put this price in, or nobody did: a price you type has no source. */
const isFilledIn = (pricing: Pricing | undefined): boolean => !pricing || pricing.source !== undefined || (pricing.input === 0 && pricing.output === 0)

export function blankProfile(): ModelProfile {
  return { id: `custom-${Date.now().toString(36)}`, label: 'New model', description: '', engine: 'builtin', provider: 'openai', model: '', ...startOn('openai', 'builtin', '', '') }
}

export function ollamaProfile(model: string): ModelProfile {
  return {
    id: `ollama-${model.replace(/[^a-z0-9]+/gi, '-')}`,
    label: `Local · ${model}`,
    description: `${model} through Ollama, in CTB Code's loop.`,
    engine: 'builtin',
    provider: 'ollama',
    model,
    ...startOn('ollama', 'builtin', model, ''),
    badge: 'local'
  }
}

/**
 * Another engine or API format: what belongs to the server starts over. Back at
 * what was `saved`, it is as saved. One of your own `servers` may speak several
 * formats, and so may a hosted API, so there only the base URL changes.
 */
export function onServer(draft: ModelProfile, saved: ModelProfile, engine: EngineKind, format: ProviderKind, servers: ModelServer[] = []): ModelProfile {
  const provider = engine !== 'claude-agent-sdk' ? format : saved.engine === engine ? saved.provider : 'anthropic'
  if (engine === saved.engine && provider === saved.provider) {
    const { model, baseUrl, apiKeyEnv, contextWindow, maxOutputTokens, pricing } = saved
    return withModel({ ...draft, engine, provider, model, baseUrl, apiKeyEnv, contextWindow, maxOutputTokens, pricing }, draft.model)
  }
  const server = serverAt(draft.baseUrl, servers)
  if (server) return { ...draft, engine, provider, baseUrl: baseUrlOn(server, provider) }
  const host = hostOf(draft)
  const there = host && addressOn(host, engine)
  if (there && (engine !== draft.engine || there.provider === provider)) return { ...draft, engine, ...there }
  return { ...draft, engine, provider, ...startOn(provider, engine, draft.model, '') }
}

/** Another model id: with it comes its price, when CTB Code knows it and you have not typed one. */
export function withModel(draft: ModelProfile, model: string): ModelProfile {
  const { pricing } = draft
  if (!isFilledIn(pricing) || draft.provider === 'ollama') return { ...draft, model }
  const known = LIST_PRICES[model.trim()]
  // The list price of one model says nothing about another.
  const stale = model !== draft.model && pricing?.source !== LOCAL_PRICE.source
  return { ...draft, model, pricing: known ?? (stale ? NO_PRICE : pricing) }
}

/** Another address: the window and the longest answer follow, unless you have typed your own. */
export function withAddress(draft: ModelProfile, typed: string): ModelProfile {
  const baseUrl = typed.trim()
  const before = startOn(draft.provider, draft.engine, draft.model, draft.baseUrl ?? '')
  const after = startOn(draft.provider, draft.engine, draft.model, baseUrl)
  return {
    ...draft,
    baseUrl,
    contextWindow: draft.contextWindow === before.contextWindow ? after.contextWindow : draft.contextWindow,
    maxOutputTokens: draft.maxOutputTokens === before.maxOutputTokens ? after.maxOutputTokens : draft.maxOutputTokens
  }
}

/** A price you typed. What goes with it, such as the one for cached input, stays. */
export function withPrice(draft: ModelProfile, part: 'input' | 'output', value: number): ModelProfile {
  const { source: _, ...pricing } = draft.pricing ?? NO_PRICE
  return { ...draft, pricing: { ...pricing, [part]: value } }
}

/** What the form says below the two prices it shows. */
export function priceNote(pricing: Pricing | undefined): string {
  if (!pricing || (!pricing.input && !pricing.output)) {
    if (pricing?.source === LOCAL_PRICE.source) return 'Free: it runs locally.'
    if (pricing?.source === FREE_PRICE.source) return 'Free, up to the limits of its plan.'
    if (pricing?.source === VARYING_PRICE.source) return 'It varies with the model that answers. Each answer says what it cost.'
    return 'CTB Code knows no price for this model. Left at 0, its costs show as $0.'
  }
  return [
    pricing.source ? `${pricing.source}.` : 'Your own.',
    pricing.cacheRead === undefined ? 'Cached input counts at the full price.' : `Cached input: $${pricing.cacheRead}.`,
    pricing.longPrompt ? longPromptNote(pricing.longPrompt) : ''
  ]
    .filter(Boolean)
    .join(' ')
}

function longPromptNote({ over, times, timesOutput }: NonNullable<Pricing['longPrompt']>): string {
  return `A request with over ${over.toLocaleString('en-US')} tokens in its prompt costs ${times} times as much${timesOutput === undefined ? '' : `, and its answer ${timesOutput} times`}.`
}

/**
 * A saved profile, put right. Prices that CTB Code filled in are brought up to
 * date. And a profile for Claude Code that says it speaks another format than
 * Anthropic's, on a host where nobody translates, was made with the older
 * form: what that had filled in for another server goes, and what you typed
 * stays.
 */
export function repairProfile(saved: ModelProfile): ModelProfile {
  let profile = saved
  if (saved.engine === 'claude-agent-sdk' && saved.provider !== 'anthropic' && !isTranslated(saved)) {
    const old = startOn('openai', 'builtin', '', '')
    const baseUrl = saved.baseUrl === old.baseUrl ? '' : (saved.baseUrl ?? '')
    const now = startOn('anthropic', saved.engine, saved.model, baseUrl)
    profile = {
      ...saved,
      provider: 'anthropic',
      baseUrl,
      contextWindow: saved.contextWindow === old.contextWindow ? now.contextWindow : saved.contextWindow,
      maxOutputTokens: saved.maxOutputTokens === old.maxOutputTokens ? now.maxOutputTokens : saved.maxOutputTokens
    }
  }
  return withModel(profile, profile.model)
}
