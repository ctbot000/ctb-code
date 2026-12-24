import type { AppSettings, ModelProfile } from '@shared/types'
import { ZAI_OPENAI_URLS } from '@shared/models'
import { AnthropicProvider } from './anthropic'
import { isLocalServer, patientFetch, PATIENT_TIMEOUT } from './local-server'
import { OllamaProvider } from './ollama'
import { NO_CREDIT, OpenAIProvider } from './openai'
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

export function apiKeyFor(profile: ModelProfile): string | undefined {
  if (!profile.apiKeyEnv) return undefined
  const value = process.env[profile.apiKeyEnv]
  return value && value.trim() ? value.trim() : undefined
}

export async function createProvider(profile: ModelProfile, settings: AppSettings, tap: WireTap): Promise<Provider> {
  // A local server may be silent for many minutes and still be at work. A
  // hosted one streams all the time, so there five minutes of silence means
  // that the connection is dead.
  const local = profile.provider === 'ollama' || isLocalServer(profile.baseUrl)
  const fetch = tracingFetch(tap, local ? patientFetch : undefined)
  const timeout = local ? PATIENT_TIMEOUT : undefined
  switch (profile.provider) {
    case 'anthropic':
      return new AnthropicProvider(profile.model, { baseURL: profile.baseUrl, apiKey: apiKeyFor(profile), fetch, timeout })
    case 'ollama':
      return new OllamaProvider(profile.model, {
        host: profile.baseUrl || settings.ollamaUrl,
        numCtx: profile.contextWindow,
        fetch
      })
    case 'openai': {
      const apiKey = apiKeyFor(profile)
      const isZai = !profile.baseUrl || profile.baseUrl.includes('z.ai') || profile.model.startsWith('glm-')
      if (isZai && !apiKey) {
        throw new ProviderError(
          `No API key: the environment variable ${profile.apiKeyEnv || 'ZAI_API_KEY'} is not set.`,
          'Create a key at z.ai (a GLM Coding Plan key works), export it, and restart CTB Code from that shell.'
        )
      }
      const baseURL = profile.baseUrl || (await findZaiEndpoint(apiKey!))
      return new OpenAIProvider(profile.model, {
        baseURL,
        apiKey: apiKey ?? '',
        flavor: isZai ? 'zai' : 'generic',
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
