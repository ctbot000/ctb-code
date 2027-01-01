import { addressOn, hostBy } from './hosts'
import type { ModelProfile, Pricing, Usage } from './types'

// The models CTB Code knows out of the box. Prices are list prices in US
// dollars per million tokens, as published on the date in `source`; they move,
// so treat costs in the UI as estimates.

const CLAUDE_LIST = 'Anthropic list price, 2026-12'
const CLAUDE_PRICES: Record<string, Pricing> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10, cacheWrite1h: 16, source: CLAUDE_LIST },
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8, source: CLAUDE_LIST },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8, source: CLAUDE_LIST },
  'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, cacheWrite1h: 4, source: CLAUDE_LIST },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, cacheWrite1h: 4, source: CLAUDE_LIST },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, cacheWrite1h: 0.2, longPrompt: { over: 100_000, times: 5 }, source: CLAUDE_LIST }
}

const GLM_PRICE: Pricing = { input: 1.4, output: 4.4, cacheRead: 0.26, source: 'docs.z.ai pricing, 2026-12-05' }

/** List prices by model id. */
export const LIST_PRICES: Record<string, Pricing> = { ...CLAUDE_PRICES, 'glm-5.4': GLM_PRICE }
export const LOCAL_PRICE: Pricing = { input: 0, output: 0, source: 'runs locally' }
export const FREE_PRICE: Pricing = { input: 0, output: 0, source: 'free plan' }
/** That of a router, which picks a model for each request. What it took stands in the answer (Usage.costUsd). */
export const VARYING_PRICE: Pricing = { input: 0, output: 0, source: 'varies with the model that answers' }

/** The one that takes credit, and the one for a GLM Coding Plan. */
export const ZAI_OPENAI_URLS = [hostBy('zai').openaiUrl, 'https://api.z.ai/api/coding/paas/v4']
export const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434'

/** A model that a hosted API gives away, up to a limit: on CTB Code's own loop, and in Claude Code's harness. */
function free(
  hostId: string,
  its: Pick<ModelProfile, 'id' | 'label' | 'description' | 'model'> & Partial<Pick<ModelProfile, 'effort' | 'contextWindow'>>
): [ModelProfile, ModelProfile] {
  const host = hostBy(hostId)
  const own: ModelProfile = {
    engine: 'builtin',
    ...addressOn(host, 'builtin'),
    apiKeyEnv: host.apiKeyEnv,
    contextWindow: 1_000_000,
    maxOutputTokens: 32768,
    pricing: FREE_PRICE,
    badge: 'free',
    ...its
  }
  return [own, { ...own, ...addressOn(host, 'claude-agent-sdk'), ...inClaudeCode(own, !host.anthropicUrl) }]
}

/** What a profile for a host's model has of its own in Claude Code's harness. */
export function inClaudeCode({ id, label, description }: Pick<ModelProfile, 'id' | 'label' | 'description'>, translated: boolean): Pick<ModelProfile, 'id' | 'label' | 'description' | 'engine'> {
  return {
    id: `claude-code-${id}`,
    label: `Claude Code harness · ${label}`,
    description: `In Claude Code's harness${translated ? ', through a translator in CTB Code' : ''}. ${description}`,
    engine: 'claude-agent-sdk'
  }
}

export const DEFAULT_PROFILES: ModelProfile[] = [
  {
    id: 'glm-5.4',
    label: 'GLM-5.4 · Z.ai',
    description: "Zhipu's GLM-5.4 over the OpenAI-compatible API, driven by CTB Code's own loop. Always thinks.",
    engine: 'builtin',
    provider: 'openai',
    model: 'glm-5.4',
    // Empty: probe Z.ai's general and Coding Plan endpoints for the one that
    // accepts the key (a Coding Plan key only works on its own endpoint).
    baseUrl: '',
    apiKeyEnv: 'ZAI_API_KEY',
    effort: 'low',
    contextWindow: 1_000_000,
    maxOutputTokens: 32768,
    pricing: GLM_PRICE,
    badge: 'cloud'
  },
  {
    id: 'claude-code-opus',
    label: 'Claude Code · Opus 5.6',
    description: 'The real Claude Code harness (Claude Agent SDK), as the Code tab in Claude Desktop runs it.',
    engine: 'claude-agent-sdk',
    provider: 'anthropic',
    model: 'claude-opus-5-6',
    effort: 'high',
    contextWindow: 1_000_000,
    maxOutputTokens: 64000,
    pricing: CLAUDE_PRICES['claude-opus-5-6'],
    badge: 'harness'
  },
  {
    id: 'claude-code-sonnet',
    label: 'Claude Code · Sonnet 5.6',
    description: 'Claude Code with the faster, cheaper Sonnet 5.6.',
    engine: 'claude-agent-sdk',
    provider: 'anthropic',
    model: 'claude-sonnet-5-6',
    effort: 'medium',
    contextWindow: 1_000_000,
    maxOutputTokens: 64000,
    pricing: CLAUDE_PRICES['claude-sonnet-5-6'],
    badge: 'harness'
  },
  {
    id: 'claude-api-opus',
    label: 'Claude Opus 5.5 · API',
    description: "Claude through the Messages API, driven by CTB Code's own loop instead of Claude Code's.",
    engine: 'builtin',
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    effort: 'high',
    contextWindow: 1_000_000,
    maxOutputTokens: 64000,
    pricing: CLAUDE_PRICES['claude-opus-5-5'],
    badge: 'cloud'
  },
  {
    id: 'claude-api-haiku',
    label: 'Claude Haiku 5.5 · API',
    description: 'The cheapest current Claude, in our own loop. Good for experiments.',
    engine: 'builtin',
    provider: 'anthropic',
    model: 'claude-haiku-5-5',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    effort: 'medium',
    contextWindow: 1_000_000,
    maxOutputTokens: 32000,
    pricing: CLAUDE_PRICES['claude-haiku-5-5'],
    badge: 'cloud'
  },
  {
    id: 'claude-code-glm',
    label: 'Claude Code harness · GLM-5.4',
    description: "Claude Code's harness with GLM-5.4 as its model, through Z.ai's Anthropic-compatible endpoint.",
    engine: 'claude-agent-sdk',
    provider: 'anthropic',
    model: 'glm-5.4',
    baseUrl: hostBy('zai').anthropicUrl,
    apiKeyEnv: 'ZAI_API_KEY',
    contextWindow: 1_000_000,
    maxOutputTokens: 32768,
    pricing: GLM_PRICE,
    badge: 'harness'
  },
  // The free ones, with their limits as of 2026-12-31 (book/comparing-models.md).
  ...free('kilo', {
    id: 'kilo-nemotron-3.5-super-vl',
    label: 'Nemotron 3.5 Super VL · Kilo',
    description: 'Free, and works without a key, up to an hourly limit. Your prompts may be used for training.',
    model: 'nvidia/nemotron-3.5-super-vl:free'
  }),
  ...free('openrouter', {
    id: 'openrouter-glm-5.3',
    label: 'GLM-5.3 · OpenRouter',
    description: 'Free: 50 requests a day, or 1,000 once you have bought $10 of credit. A big task can take 40.',
    model: 'z-ai/glm-5.3:free',
    effort: 'low'
  }),
  ...free('nvidia', {
    id: 'nvidia-nemotron-3.5-super-vl',
    label: 'Nemotron 3.5 Super VL · NVIDIA',
    description: 'Free for evaluation: up to 40 requests a minute. NVIDIA logs your prompts.',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b'
  }),
  ...free('gemini', {
    id: 'gemini-helium',
    label: 'Gemini Helium · Google',
    description: 'Free: about 20 requests a day, a small task or two. Google learns from your prompts. With billing on, you pay.',
    model: 'gemini-helium'
  }),
  // Not on the Coding Plan's address: it is free on the other one, whatever the key can pay for.
  ...free('zai', {
    id: 'glm-4.7-flash',
    label: 'GLM-4.7-Flash · Z.ai',
    description: 'Free with the key for GLM-5.4, but overloaded: it refuses most requests.',
    model: 'glm-4.7-flash',
    contextWindow: 200_000
  })
]

/** What a new session starts with: GLM-5.4 on CTB Code's own loop, and Claude Code. */
export const DEFAULT_SESSION_PROFILES = ['glm-5.4', 'claude-code-opus']

/**
 * Built-in profiles of the past, with the model each ran. They leave your
 * settings with an app update, unless you had given one another model.
 */
export const RETIRED_PROFILES: Record<string, string> = { 'local-ornith-1.5': 'ornith-1.5:9b', 'claude-code-local': 'ornith-1.5:9b' }

/** Accent colours for lanes, in order. */
export const LANE_COLORS = ['#c96442', '#5b7fd6', '#3f9e72', '#b5658f', '#c49a2c']

export function emptyUsage(): Usage {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 }
}

export function addUsage(a: Usage, b: Usage): Usage {
  const hour = (a.cacheWrite1hTokens ?? 0) + (b.cacheWrite1hTokens ?? 0)
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    ...(hour ? { cacheWrite1hTokens: hour } : {}),
    reasoningTokens: a.reasoningTokens + b.reasoningTokens
  }
}

/** Whether a model takes nothing: it is on a free plan, or you typed no price. One that its host lists at 0 may be for its customers only. */
export const isFree = (pricing: Pricing | undefined): boolean => !pricing?.input && !pricing?.output && (pricing?.source ?? FREE_PRICE.source) === FREE_PRICE.source

/**
 * What one request cost: what its server says, when it does, and what the
 * prices come to otherwise. `inputTokens` here are the uncached prompt tokens;
 * cache reads and writes are billed at their own rates, and a write that is
 * kept for an hour costs more than one kept for five minutes: Claude Code asks
 * for the hour. Reasoning tokens are already part of `outputTokens` (both APIs
 * bill thinking as output).
 *
 * A turn costs what its requests cost together. Its total usage does not say,
 * because some models take more for a request with a long prompt.
 */
export function costOf(pricing: Pricing | undefined, usage: Usage): number {
  if (usage.costUsd !== undefined) return usage.costUsd
  if (!pricing) return 0
  const perToken = (perMillion: number | undefined, fallback: number) => (perMillion ?? fallback) / 1_000_000
  const hour = usage.cacheWrite1hTokens ?? 0
  const prompt = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  const { times, timesOutput = times } = pricing.longPrompt && prompt > pricing.longPrompt.over ? pricing.longPrompt : { times: 1 }
  return (
    times *
      (usage.inputTokens * perToken(pricing.input, 0) +
        usage.cacheReadTokens * perToken(pricing.cacheRead, pricing.input) +
        (usage.cacheWriteTokens - hour) * perToken(pricing.cacheWrite, pricing.input) +
        // Profiles saved before this price was known have only the other one.
        hour * perToken(pricing.cacheWrite1h, pricing.cacheWrite === undefined ? pricing.input : 2 * pricing.input)) +
    timesOutput * usage.outputTokens * perToken(pricing.output, 0)
  )
}

export function formatTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10_000) return (n / 1000).toFixed(1) + 'k'
  if (n < 1_000_000) return Math.round(n / 1000) + 'k'
  return (n / 1_000_000).toFixed(n < 10_000_000 ? 2 : 1) + 'M'
}

export function formatCost(usd: number): string {
  if (usd === 0) return '$0'
  if (usd < 0.01) return '<$0.01'
  return '$' + usd.toFixed(usd < 1 ? 3 : 2)
}
