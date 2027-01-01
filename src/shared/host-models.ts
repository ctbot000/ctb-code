import { addressOn, hostOf, type Host } from './hosts'
import { FREE_PRICE, inClaudeCode, isFree, VARYING_PRICE } from './models'
import { CLAUDE_CODE_WINDOW } from './servers'
import type { Effort, EngineKind, ModelProfile, Pricing, ProviderStatus } from './types'

// All that the hosted APIs (hosts.ts) have for an agent: some 800 models. Each
// host's list says what it has (src/main/providers/host-lists.ts), you pick one
// (ModelPicker.tsx), and here that becomes a profile.

/** A model that can work as an agent, as its host describes it. */
export interface HostModel {
  id: string
  name: string
  /** When it came out (YYYY-MM-DD), if the list says. */
  released?: string
  /** The most it takes, prompt and answer together, in tokens. */
  contextWindow: number
  maxOutputTokens?: number
  /** The levels of effort it knows. */
  efforts: Effort[]
  pricing: Pricing
  /** The day on which the host takes it away (YYYY-MM-DD). */
  until?: string
  /** The host will, some day. */
  deprecated?: true
  /** The host may learn from what you send it. */
  learns?: true
  /** It answers in OpenAI's format alone, though its host speaks Anthropic's, too. */
  onlyOpenAI?: true
}

/** What a host has for you to pick from. */
export interface HostOffer {
  /** Host.id. */
  host: string
  /** Whether its key is there. */
  status: ProviderStatus
  models: HostModel[]
  /** How many more it lists. They cannot work as an agent, or nobody says that they can. */
  leftOut: number
  /** Why its models are missing. */
  problem?: string
}

/** The longest answer that a lane asks for. A host may want the credit for all of it beforehand. */
const ANSWER = 32_768

/** A profile for one of a host's models, in the harness of your choice. */
export function hostProfile(host: Host, model: HostModel, engine: EngineKind): ModelProfile {
  const { contextWindow, pricing } = model
  const free = pricing.source === FREE_PRICE.source
  const translated = !host.anthropicUrl || model.onlyOpenAI === true
  const own: ModelProfile = {
    id: `${host.id}/${model.id}`,
    label: `${model.name} · ${host.name}`,
    description: describe(host, model),
    engine: 'builtin',
    ...addressOn(host, 'builtin'),
    // A key for the Coding Plan works at an address of its own, which an empty one finds. What is free is not there.
    ...(host.id === 'zai' && !free ? { baseUrl: '' } : {}),
    model: model.id,
    apiKeyEnv: host.apiKeyEnv,
    contextWindow,
    maxOutputTokens: Math.min(ANSWER, Math.floor(contextWindow / 4), model.maxOutputTokens ?? Infinity),
    // As on a server of your own (serverProfile): named, and not left to the model.
    ...(model.efforts.includes('high') ? { effort: 'high' } : {}),
    pricing,
    badge: free ? 'free' : 'cloud'
  }
  return engine === 'builtin' ? own : { ...own, ...addressOn(host, engine, translated), ...inClaudeCode(own, translated) }
}

function describe(host: Host, { pricing, learns, until, deprecated }: HostModel): string {
  return [
    ...(pricing.source === FREE_PRICE.source ? [`Free: ${host.free}.`] : [`${priceOf(pricing)}.`, host.prices]),
    learns ? 'Your prompts may be used for training.' : '',
    until ? `${host.name} takes it away on ${until}.` : deprecated ? `${host.name} may take it away soon.` : ''
  ]
    .filter(Boolean)
    .join(' ')
}

/** What a million tokens cost, in a few words. */
function priceOf({ input, output, source }: Pricing): string {
  return source === VARYING_PRICE.source ? `The price ${source}` : `$${input} in and $${output} out per million tokens`
}

/** The profile that you already have for a model in a harness. */
export function profileFor(profiles: ModelProfile[], host: Host, model: HostModel, engine: EngineKind): ModelProfile | undefined {
  return profiles.find((p) => hostOf(p) === host && p.model === model.id && p.engine === engine)
}

/** Whether a model's window is too small for Claude Code's harness. */
export const tooSmallForHarness = ({ contextWindow }: HostModel): boolean => contextWindow < CLAUDE_CODE_WINDOW

/** Why a model on a host cannot answer yet: its key is missing, and this one is not for those without. */
export function missingKey(status: ProviderStatus | undefined, pricing: Pricing | undefined): string | null {
  return status && (!status.ok || (status.onlyFree && !isFree(pricing))) ? status.detail : null
}
