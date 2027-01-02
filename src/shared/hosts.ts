import type { EngineKind, ModelProfile } from './types'

// The hosted APIs that CTB Code has models of, besides Anthropic's own: where
// each answers, and where it keeps its key. A profile belongs to the one whose
// variable it names. Settings and the start page say which are ready, and what
// models each has it says itself (host-models.ts).

export interface Host {
  id: string
  label: string
  /** Its name in a model's label, as in "GLM-5.3 · OpenRouter". */
  name: string
  /** The environment variable that holds the key. */
  apiKeyEnv: string
  /** The page where you make one. */
  keysAt: string
  /** What to know about the key. */
  note?: string
  /** What you get without a key, from a host that answers then too; said after how to get one. */
  withoutKey?: string
  /** How much of its free models you get. */
  free: string
  /** What the prices of the others leave out. */
  prices?: string
  /** Where it speaks OpenAI's format. */
  openaiUrl: string
  /** Where it speaks Anthropic's, which Claude Code needs. For a host without, CTB Code translates (src/main/providers/translator.ts). */
  anthropicUrl?: string
}

export const HOSTS: Host[] = [
  {
    id: 'zai',
    label: 'Z.ai (GLM)',
    name: 'Z.ai',
    apiKeyEnv: 'ZAI_API_KEY',
    keysAt: 'z.ai/manage-apikey/apikey-list',
    note: 'a GLM Coding Plan key works',
    free: 'often overloaded',
    openaiUrl: 'https://api.z.ai/api/paas/v4',
    anthropicUrl: 'https://api.z.ai/api/anthropic'
  },
  {
    id: 'kilo',
    label: 'Kilo Gateway',
    name: 'Kilo',
    apiKeyEnv: 'KILO_API_KEY',
    keysAt: 'app.kilo.ai/profile',
    withoutKey: 'Its free models work without one too, up to an hourly limit for your IP address.',
    free: 'up to an hourly limit',
    openaiUrl: 'https://ai-gateway.kilo.ai/api/v1',
    anthropicUrl: 'https://ai-gateway.kilo.ai/api'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    keysAt: 'openrouter.ai/settings/keys',
    free: '50 requests a day, or 1,000 once you have bought $10 of credit',
    openaiUrl: 'https://openrouter.ai/api/v1',
    anthropicUrl: 'https://openrouter.ai/api'
  },
  {
    id: 'nvidia',
    label: 'NVIDIA',
    name: 'NVIDIA',
    apiKeyEnv: 'NVIDIA_API_KEY',
    keysAt: 'build.nvidia.com/settings/api-keys',
    free: 'for evaluation, up to 40 requests a minute. NVIDIA logs your prompts',
    openaiUrl: 'https://integrate.api.nvidia.com/v1'
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    name: 'Google',
    apiKeyEnv: 'GEMINI_API_KEY',
    keysAt: 'aistudio.google.com/apikey',
    free: 'up to a limit a day. Google learns from your prompts',
    prices: 'Without billing, some models cost nothing, up to a limit a day, and Google learns from your prompts.',
    openaiUrl: 'https://generativelanguage.googleapis.com/v1beta/openai'
  }
]

export const hostBy = (id: string): Host => HOSTS.find((host) => host.id === id)!

export function hostOf({ apiKeyEnv }: Pick<ModelProfile, 'apiKeyEnv'>): Host | undefined {
  return HOSTS.find((host) => host.apiKeyEnv === apiKeyEnv)
}

/** The host that answers at an address. */
export const hostAt = (url: string): Host | undefined => HOSTS.find(({ openaiUrl }) => new URL(openaiUrl).origin === new URL(url).origin)

/** What a lane is told that got nothing but errors of the host's own. Kilo had them for most of a day with a free model of NVIDIA's, and for none of its others. */
export const troubleAt = ({ name }: Host): string =>
  `The trouble is at ${name}, and may last for hours. To go on now, add a lane with another model: More models… there shows all that ${name} has.`

/** Where a host answers an engine, and in which format. `translated`: in OpenAI's, whatever else it speaks, for a model that answers in no other. */
export function addressOn(host: Host, engine: EngineKind, translated = !host.anthropicUrl): Pick<ModelProfile, 'provider' | 'baseUrl'> {
  return engine === 'claude-agent-sdk' && !translated ? { provider: 'anthropic', baseUrl: host.anthropicUrl } : { provider: 'openai', baseUrl: host.openaiUrl }
}

/** Whether Claude Code reaches a profile's model through CTB Code's translator. Only on a host that we know: in others, the older form for a profile left OpenAI's format by mistake. */
export function isTranslated(profile: ModelProfile): boolean {
  const host = hostOf(profile)
  return profile.engine === 'claude-agent-sdk' && profile.provider === 'openai' && host !== undefined && (!host.anthropicUrl || profile.baseUrl === host.openaiUrl)
}

/**
 * OpenRouter and Kilo: one address for the models of many others. They say with
 * each answer what it cost, and want back what a model thought, as they sent it.
 */
export const isGateway = (baseUrl: string | undefined): boolean => /^https:\/\/(openrouter|ai-gateway\.kilo)\.ai\//.test(baseUrl ?? '')
