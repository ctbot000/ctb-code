import type { AppSettings, ModelProfile } from '@shared/types'
import { hostOf, isGateway } from '@shared/hosts'
import { isFree, ZAI_OPENAI_URLS } from '@shared/models'
import { AnthropicProvider } from './anthropic'
import { isLocalServer, isOwnServer, patientFetch, PATIENT_TIMEOUT } from './local-server'
import { OllamaProvider } from './ollama'
import { NO_CREDIT, OpenAIProvider, type OpenAIFlavor } from './openai'
import type { Provider } from './types'
import { ProviderError } from './types'
import { tracingFetch, type WireTap } from './wire'

// Builds the right Provider for a model profile. API keys are read from the
// environment variable the profile names; they never pass through the UI.

const zaiEndpointByKey = new Map<string, string>()

/**
 * Z.ai has two OpenAI-compatible endpoints: pay-as-you-go and the GLM Coding
 * Plan. A key works on only one of them (the other answers 401, or 429 with
 * code 1113 "insufficient balance"), so ask each with a one-token request.
 */
export async function findZaiEndpoint(apiKey: string): Promise<string> {
  const cached = zaiEndpointByKey.get(apiKey)
  if (cached) return cached
  const problems: string[] = []
  let noCredit = 0
  for (const url of ZAI_OPENAI_URLS) {
    try {
      const res = await fetch(`${url}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: 'glm-5.4', messages: [{ role: 'user', content: 'hi' }], max_tokens: 1, stream: false }),
        signal: AbortSignal.timeout(30_000)
      })
      if (res.ok) {
        zaiEndpointByKey.set(apiKey, url)
        return url
      }
      const answer = await res.text()
      if (answer.includes(`"${NO_CREDIT}"`)) noCredit++
      problems.push(`${url}: HTTP ${res.status} ${answer.slice(0, 160)}`)
    } catch (error) {
      problems.push(`${url}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (noCredit === ZAI_OPENAI_URLS.length) {
    throw new ProviderError(
      `Z.ai finds neither an active GLM Coding Plan nor any pay-as-you-go credit for this key (code ${NO_CREDIT}).`,
      'Renew the plan or add credit at z.ai, then send again.'
    )
  }
  throw new ProviderError('No Z.ai endpoint accepted the key.', problems.join('\n'))
}

/** The value of the environment variable that a profile or a server names for its key. */
export function keyIn(variable: string | undefined): string | undefined {
  return (variable && process.env[variable]?.trim()) || undefined
}

/** How a key gets to the app, which has the environment it was started with. */
export const EXPORT_KEY = 'Export it in the shell you start CTB Code from, then restart the app.'

/** The key for a profile, or undefined when it names no variable for one. One that is not set is an error: the server would only say that it wants a key. */
export function apiKeyFor(profile: ModelProfile): string | undefined {
  const { apiKeyEnv } = profile
  const key = keyIn(apiKeyEnv)
  const host = hostOf(profile)
  if (apiKeyEnv && !key) throw new ProviderError(`No API key: the environment variable ${apiKeyEnv} is not set.`, `${host ? `Make a key at ${host.keysAt}. ` : ''}${EXPORT_KEY}`)
  return key
}

/** Whether a model answers without a key, and there is none: one that its host gives to anybody. */
export const goesWithoutKey = (profile: ModelProfile): boolean => hostOf(profile)?.withoutKey !== undefined && isFree(profile.pricing) && !keyIn(profile.apiKeyEnv)

/** GLM on Z.ai, or on a server that passes its model on. The same model on a server of your own has none of Z.ai's extras. */
function isZai({ provider, baseUrl, model }: ModelProfile): boolean {
  return provider === 'openai' && (!baseUrl || baseUrl.includes('z.ai') || (model.startsWith('glm-') && !isLocalServer(baseUrl)))
}

/** Which server wants something of its own in OpenAI's format. */
function flavorOf(profile: ModelProfile): OpenAIFlavor {
  if (isZai(profile)) return 'zai'
  return profile.baseUrl?.includes('googleapis.com') ? 'gemini' : isGateway(profile.baseUrl) ? 'gateway' : 'generic'
}

/** Claude and Gemini sign what they think, and GLM wants all of it kept: on OpenRouter and Kilo, too. */
const WANTS_IT_EXACT = /^~?(anthropic\/|google\/gemini|z-ai\/)/

/** Whether old parts of a conversation may be shortened before a model gets them back. Some need it exactly as it was. */
export function mayTrim(profile: ModelProfile): boolean {
  if (profile.provider === 'anthropic') return false
  const flavor = flavorOf(profile)
  return flavor === 'generic' || (flavor === 'gateway' && !WANTS_IT_EXACT.test(profile.model))
}

export async function createProvider(profile: ModelProfile, settings: AppSettings, tap: WireTap): Promise<Provider> {
  // A server of your own may be silent for many minutes and still be at work.
  // A hosted one streams all the time, so there five minutes of silence means
  // that the connection is dead.
  const own = profile.provider === 'ollama' || isOwnServer(profile.baseUrl, settings)
  const fetch = tracingFetch(tap, own ? patientFetch : undefined)
  const timeout = own ? PATIENT_TIMEOUT : undefined
  switch (profile.provider) {
    case 'anthropic': {
      // Without a key, the SDK looks for your Anthropic login. That is not for another server.
      const elsewhere = profile.baseUrl && !profile.baseUrl.includes('api.anthropic.com')
      const apiKey = elsewhere ? (apiKeyFor(profile) ?? '') : keyIn(profile.apiKeyEnv)
      return new AnthropicProvider(profile.model, { baseURL: profile.baseUrl, apiKey, fetch, timeout })
    }
    case 'ollama':
      return new OllamaProvider(profile.model, {
        host: profile.baseUrl || settings.ollamaUrl,
        numCtx: profile.contextWindow,
        fetch
      })
    case 'openai': {
      const zai = isZai(profile)
      const apiKey = zai ? keyIn(profile.apiKeyEnv) : goesWithoutKey(profile) ? undefined : apiKeyFor(profile)
      if (zai && !apiKey) {
        throw new ProviderError(
          `No API key: the environment variable ${profile.apiKeyEnv || 'ZAI_API_KEY'} is not set.`,
          'Create a key at z.ai (a GLM Coding Plan key works), export it, and restart CTB Code from that shell.'
        )
      }
      const baseURL = profile.baseUrl || (await findZaiEndpoint(apiKey!))
      return new OpenAIProvider(profile.model, {
        baseURL,
        apiKey: apiKey ?? '',
        flavor: flavorOf(profile),
        effort: profile.effort,
        fetch,
        timeout,
        // The plan ended or the credit ran out: ask both endpoints again next time.
        onNoCredit: profile.baseUrl ? undefined : () => zaiEndpointByKey.delete(apiKey!)
      })
    }
    default:
      throw new ProviderError(`Unknown provider "${String(profile.provider)}" in profile ${profile.id}.`)
  }
}
