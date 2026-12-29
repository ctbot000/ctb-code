import { LOCAL_PRICE } from './models'
import type { ModelProfile, ModelServer, ProviderKind, ServerModel, ServerStatus } from './types'

// Servers of your own (Settings): a computer in your network that runs models,
// with oMLX, LM Studio, vLLM, llama.cpp or Ollama on it. You give its address
// and the name of the variable that holds its key. What it runs it says itself
// (src/main/providers/own-servers.ts), and here that becomes a profile.

/** Where a server's own address ends, and one of its pages or another API begins. */
const PAGES = /\/(api|admin|chat|docs|ui|health|openapi\.json)(\/.*)?$/

/**
 * A server's address, from whatever you copied: its dashboard's, or the one
 * that ends in /v1. '' when it is no address.
 */
export function serverAddress(typed: string): string {
  const text = typed.trim()
  const url = text.includes('://') ? text : `http://${text}`
  if (!text || !URL.canParse(url)) return ''
  const { protocol, host, pathname } = new URL(url)
  if (!/^https?:$/.test(protocol)) return ''
  const root = /\/v1(\/|$)/.test(pathname) ? pathname.replace(/\/v1(\/.*)?$/, '') : pathname.replace(PAGES, '')
  return `${protocol}//${host}${root.replace(/\/+$/, '')}`
}

/** A server as it is saved, or null when its address is none. */
export function tidyServer({ id, name, url: typed, apiKeyEnv }: ModelServer): ModelServer | null {
  const url = serverAddress(typed)
  return url ? { id, name: name.trim() || new URL(url).hostname, url, apiKeyEnv: apiKeyEnv.trim() } : null
}

/** The base URL for an API format: OpenAI's has the /v1 in it, and clients of the others add it themselves. */
export function baseUrlOn(server: Pick<ModelServer, 'url'>, format: ProviderKind): string {
  return format === 'openai' ? `${server.url}/v1` : server.url
}

/** Which of your servers a base URL belongs to. */
export function serverAt(baseUrl: string | undefined, servers: ModelServer[]): ModelServer | undefined {
  const url = baseUrl?.trim().replace(/\/+$/, '')
  return servers.find((server) => url === server.url || url === baseUrlOn(server, 'openai'))
}

/** The most a lane asks for by itself, unless the memory is set aside anyway: a longer prompt takes more of it. */
const WINDOW = 65_536
/** The longest answer: more would only take room from the prompt. */
const ANSWER = 16_384
/** The window on a server that does not say what it takes. */
const UNKNOWN_WINDOW = 32_768

/** The least that Claude Code can work in, with a quarter of it for the answer (smallestWindow in src/main/engines/claude-code-lane.ts). */
export const CLAUDE_CODE_WINDOW = 49_152

/** Whether a model's window is known to be too small for Claude Code's harness. */
export const tooSmallForClaudeCode = ({ contextWindow }: ServerModel): boolean => contextWindow !== undefined && contextWindow < CLAUDE_CODE_WINDOW

/** A profile for a model on one of your servers. The format says what runs it: Anthropic's Claude Code's harness, the others CTB Code's own loop. */
export function serverProfile(server: ModelServer, model: ServerModel, format: ProviderKind): ModelProfile {
  const claudeCode = format === 'anthropic'
  const contextWindow = Math.min(model.reserved ? Infinity : WINDOW, model.contextWindow ?? (claudeCode ? WINDOW : UNKNOWN_WINDOW))
  return {
    id: `${server.id}-${format}-${model.id}`.replace(/[^a-z0-9]+/gi, '-'),
    label: claudeCode ? `Claude Code harness · ${model.id}` : `${server.name} · ${model.id}`,
    description: `${model.id} on ${server.name}, in ${claudeCode ? 'Claude Code’s harness' : 'CTB Code’s loop'}.`,
    engine: claudeCode ? 'claude-agent-sdk' : 'builtin',
    provider: format,
    model: model.id,
    baseUrl: baseUrlOn(server, format),
    apiKeyEnv: server.apiKeyEnv,
    // Not left to the model, which may think as hard as it can by itself.
    ...(model.efforts?.includes('high') ? { effort: 'high' } : {}),
    contextWindow,
    maxOutputTokens: Math.min(ANSWER, Math.floor(contextWindow / 4), model.maxOutputTokens ?? Infinity),
    pricing: LOCAL_PRICE,
    badge: 'server'
  }
}

/**
 * What llama.cpp's server calls a model unless it was given a name for it: the
 * path of its file, on that computer. This is the file's own name.
 */
export const fileName = (path: string): string => path.replace(/^.*[\\/]([^\\/]+)\.gguf$/i, '$1')

/** Whether a profile's model is this one of a server's. Ollama has two names for a model's latest version. */
export function isModel(profile: ModelProfile, { id }: ServerModel): boolean {
  const name = (model: string) => fileName(model).replace(/:latest$/, '')
  return name(profile.model) === name(id)
}

/** The profiles that a server's models could have and do not: one for each format it speaks, but none in which the model could do nothing. */
export function missingProfiles(server: ModelServer, { models, formats }: Pick<ServerStatus, 'models' | 'formats'>, profiles: ModelProfile[]): ModelProfile[] {
  const own = profiles.filter((p) => serverAt(p.baseUrl, [server]))
  return models.flatMap((model) =>
    formats
      .filter((format) => !(format === 'anthropic' && tooSmallForClaudeCode(model)) && !own.some((p) => p.provider === format && isModel(p, model)))
      .map((format) => serverProfile(server, model, format))
  )
}

/** The profiles after a server moved to another address, or got another key: its own go along. */
export function movedTo(profiles: ModelProfile[], from: ModelServer, to: ModelServer): ModelProfile[] {
  return profiles.map((p) => (serverAt(p.baseUrl, [from]) ? { ...p, baseUrl: baseUrlOn(to, p.provider), apiKeyEnv: to.apiKeyEnv } : p))
}
