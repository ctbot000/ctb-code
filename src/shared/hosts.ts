import type { ModelProfile } from './types'

// The hosted APIs that CTB Code has models of, besides Anthropic's own: where
// each keeps its key. A profile belongs to the one whose variable it names.
// Settings and the start page say which are ready.

export interface Host {
  id: string
  label: string
  /** The environment variable that holds the key. */
  apiKeyEnv: string
  /** The page where you make one. */
  keysAt: string
  /** What to know about the key. */
  note?: string
  /** What you get without a key, from a host that answers then too; said after how to get one. */
  withoutKey?: string
  /** It speaks OpenAI's format and not Anthropic's, which Claude Code needs: there CTB Code translates (src/main/providers/translator.ts). */
  onlyOpenAI?: true
}

export const HOSTS: Host[] = [
  { id: 'zai', label: 'Z.ai (GLM)', apiKeyEnv: 'ZAI_API_KEY', keysAt: 'z.ai/manage-apikey/apikey-list', note: 'a GLM Coding Plan key works' },
  {
    id: 'kilo',
    label: 'Kilo Gateway',
    apiKeyEnv: 'KILO_API_KEY',
    keysAt: 'app.kilo.ai/profile',
    withoutKey: 'Its free models work without one too, up to an hourly limit for your IP address.'
  },
  { id: 'openrouter', label: 'OpenRouter', apiKeyEnv: 'OPENROUTER_API_KEY', keysAt: 'openrouter.ai/settings/keys' },
  { id: 'nvidia', label: 'NVIDIA', apiKeyEnv: 'NVIDIA_API_KEY', keysAt: 'build.nvidia.com/settings/api-keys', onlyOpenAI: true },
  { id: 'gemini', label: 'Google Gemini', apiKeyEnv: 'GEMINI_API_KEY', keysAt: 'aistudio.google.com/apikey', onlyOpenAI: true }
]

export function hostOf({ apiKeyEnv }: Pick<ModelProfile, 'apiKeyEnv'>): Host | undefined {
  return HOSTS.find((host) => host.apiKeyEnv === apiKeyEnv)
}
