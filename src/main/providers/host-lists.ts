import { z } from 'zod'
import type { HostModel, HostOffer } from '@shared/host-models'
import { HOSTS, type Host } from '@shared/hosts'
import { FREE_PRICE, VARYING_PRICE } from '@shared/models'
import { EFFORTS, type Pricing } from '@shared/types'
import { hostStatus } from '../settings'
import { keyIn } from './registry'

// Which models the hosted APIs have now, for the picker.
//
// OpenRouter and Kilo say all that there is to know of theirs: the window, the
// prices, whether a model can call tools. NVIDIA gives bare names, and Google
// and Z.ai nothing without a key. What those three leave out stands at
// models.dev, an open catalogue of models and their hosts, which OpenCode uses,
// too. None of this needs a key. Google's list is asked for if yours is there,
// since the catalogue may have models that Google has taken away.

const MODELS_DEV = 'https://models.dev/api.json'

/** How long a list may take, in milliseconds. */
const PATIENCE = 20_000
/** How long one is good for. */
const KEPT = 3_600_000

/** A list as it came, by its address: all that is asked for within the hour is asked once. */
const kept = new Map<string, { at: number; body: Promise<unknown> }>()

function fetched(url: string, key?: string): Promise<unknown> {
  const known = kept.get(url)
  if (known && Date.now() - known.at < KEPT) return known.body
  const body = fetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(PATIENCE) }).then(
    (res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))),
    (error: Error) => Promise.reject(new Error(error.name === 'TimeoutError' ? `no answer within ${PATIENCE / 1000} seconds` : 'no connection'))
  )
  kept.set(url, { at: Date.now(), body })
  // One that did not come is asked for again the next time.
  body.catch(() => kept.delete(url))
  return body
}

/** What each host has. `again`: as of now, and not of the last hour. */
export async function hostModels(again = false): Promise<HostOffer[]> {
  if (again) kept.clear()
  return Promise.all(
    HOSTS.map(async (host) => {
      const offer = { host: host.id, status: hostStatus(host) }
      try {
        return { ...offer, ...(await listOf(host)) }
      } catch (error) {
        return { ...offer, models: [], leftOut: 0, problem: `${host.name}’s models are not to be had now: ${error instanceof Error ? error.message : String(error)}.` }
      }
    })
  )
}

type List = Pick<HostOffer, 'models' | 'leftOut'>

async function listOf(host: Host): Promise<List> {
  const own = `${host.openaiUrl}/models`
  switch (host.id) {
    case 'openrouter':
    case 'kilo':
      return read(Listing.parse(await fetched(own)).data, Listed, (model) => fromGateway(model, `${host.name}’s list, ${today()}`))
    default: {
      // The key goes to its own host, and not to the catalogue.
      const key = host.id === 'gemini' ? keyIn(host.apiKeyEnv) : undefined
      const [catalogue, live] = await Promise.all([fetched(MODELS_DEV), host.id === 'nvidia' || key ? fetched(own, key) : undefined])
      const { models } = Catalogued.parse((catalogue as Record<string, unknown>)[host.id === 'gemini' ? 'google' : host.id])
      // Google writes "models/gemini-helium".
      const entries = live ? Named.parse(live).data.map(({ id }) => models[id.replace(/^models\//, '')]) : Object.values(models)
      return read(entries, Described, (model) => fromCatalogue(model, `models.dev, ${today()}`))
    }
  }
}

/** The entries of a list that can work as an agent, the newest first. One in a form that we do not know is none. */
function read<T extends z.ZodType>(entries: unknown[], form: T, take: (entry: z.output<T>) => HostModel | null): List {
  const models = entries.flatMap((entry) => {
    const known = form.safeParse(entry)
    return (known.success && take(known.data)) || []
  })
  if (entries.length && !models.length) throw new Error('its list is in a form that CTB Code does not know')
  models.sort((a, b) => (b.released ?? '').localeCompare(a.released ?? ''))
  return { models, leftOut: entries.length - models.length }
}

/** Today here, as YYYY-MM-DD. */
const today = (): string => new Date().toLocaleDateString('sv')

const effortsIn = (levels: readonly string[] | null | undefined): HostModel['efforts'] => EFFORTS.filter((effort) => levels?.includes(effort))

const Options = z.array(z.object({ type: z.string(), values: z.array(z.string().nullable()).optional() })).nullish()
/** The levels of effort, as Kilo and models.dev have them: among a model's other ways to think. */
const levelsIn = (options: z.output<typeof Options>): string[] => options?.flatMap(({ type, values }) => (type === 'effort' ? (values ?? []).filter((v) => v !== null) : [])) ?? []

// ── OpenRouter and Kilo ──────────────────────────────────────────────────────

const Listing = z.object({ data: z.array(z.unknown()) })
/** Dollars per token, written out. */
const Amount = z.coerce.number()

/** Kilo has the form from OpenRouter, and both add to it. */
const Listed = z.object({
  id: z.string(),
  name: z.string(),
  created: z.number().nullish(),
  context_length: z.number().positive(),
  architecture: z.object({ output_modalities: z.array(z.string()) }),
  supported_parameters: z.array(z.string()),
  pricing: z.object({
    prompt: Amount,
    completion: Amount,
    input_cache_read: Amount.optional(),
    input_cache_write: Amount.optional(),
    input_cache_write_1h: Amount.optional(),
    overrides: z.array(z.object({ min_prompt_tokens: z.number().optional(), prompt: Amount.optional(), completion: Amount.optional() })).nullish()
  }),
  top_provider: z.object({ max_completion_tokens: z.number().nullish() }).nullish(),
  expiration_date: z.string().nullish(),
  // OpenRouter's.
  endpoints: z.array(z.string()).optional(),
  reasoning: z.object({ supported_efforts: z.array(z.string()).nullish() }).nullish(),
  // Kilo's.
  isFree: z.boolean().optional(),
  mayTrainOnYourPrompts: z.boolean().optional(),
  isCustomLlm: z.boolean().optional(),
  opencode: z.object({ reasoning_options: Options }).nullish()
})

function fromGateway(model: z.output<typeof Listed>, source: string): HostModel | null {
  const { id, created, pricing, endpoints } = model
  const writes = model.architecture.output_modalities
  // Some answer only in batches, hours later.
  const answers = !endpoints || endpoints.includes('/api/v1/chat/completions')
  if (!answers || !model.supported_parameters.includes('tools') || !writes.includes('text') || writes.includes('audio')) return null
  return {
    id,
    // "MoonshotAI: Kimi K3.2 Flash"
    name: model.name.replace(/^[^:]+: /, '').replace(/\s+/g, ' '),
    ...(created ? { released: new Date(created * 1000).toISOString().slice(0, 10) } : {}),
    contextWindow: model.context_length,
    ...(model.top_provider?.max_completion_tokens ? { maxOutputTokens: model.top_provider.max_completion_tokens } : {}),
    efforts: effortsIn(model.reasoning?.supported_efforts ?? levelsIn(model.opencode?.reasoning_options)),
    pricing: pricePerToken(pricing, source, model.isFree),
    ...(model.expiration_date ? { until: model.expiration_date.slice(0, 10) } : {}),
    ...(model.mayTrainOnYourPrompts ? { learns: true } : {}),
    // Those that Kilo runs in a way of its own know OpenAI's format alone.
    ...(model.isCustomLlm ? { onlyOpenAI: true } : {})
  }
}

function pricePerToken(pricing: z.output<typeof Listed>['pricing'], source: string, isFree = true): Pricing {
  const { prompt, completion, overrides } = pricing
  if (prompt < 0) return VARYING_PRICE
  // Kilo lists some at 0 and still wants a key.
  if (!prompt && !completion && isFree) return FREE_PRICE
  const long = (overrides ?? []).flatMap(({ min_prompt_tokens: over, prompt, completion }) => (over ? [{ over, input: prompt, output: completion }] : []))
  return priced(
    { input: prompt, output: completion, cacheRead: pricing.input_cache_read, cacheWrite: pricing.input_cache_write, cacheWrite1h: pricing.input_cache_write_1h },
    long,
    source,
    1_000_000
  )
}

// ── models.dev ───────────────────────────────────────────────────────────────

const Named = z.object({ data: z.array(z.object({ id: z.string() })) })
const Catalogued = z.object({ models: z.record(z.string(), z.unknown()) })
/** Dollars per million tokens. */
const Cost = z.object({ input: z.number(), output: z.number(), cache_read: z.number().optional(), cache_write: z.number().optional() })

const Described = z.object({
  id: z.string(),
  name: z.string(),
  release_date: z.string().optional(),
  status: z.string().optional(),
  tool_call: z.boolean(),
  reasoning_options: Options,
  modalities: z.object({ output: z.array(z.string()) }),
  limit: z.object({ context: z.number().positive(), output: z.number().optional() }),
  cost: Cost.extend({ tiers: z.array(Cost.extend({ tier: z.object({ type: z.string(), size: z.number() }) })).optional() })
})

function fromCatalogue(model: z.output<typeof Described>, source: string): HostModel | null {
  const { id, name, release_date, limit, cost } = model
  if (!model.tool_call || String(model.modalities.output) !== 'text') return null
  const long = (cost.tiers ?? []).flatMap(({ tier, input, output }) => (tier.type === 'context' ? [{ over: tier.size, input, output }] : []))
  return {
    id,
    name,
    ...(release_date ? { released: release_date } : {}),
    contextWindow: limit.context,
    ...(limit.output ? { maxOutputTokens: limit.output } : {}),
    efforts: effortsIn(levelsIn(model.reasoning_options)),
    ...(model.status === 'deprecated' ? { deprecated: true } : {}),
    pricing: cost.input || cost.output ? priced({ input: cost.input, output: cost.output, cacheRead: cost.cache_read, cacheWrite: cost.cache_write }, long, source) : FREE_PRICE
  }
}

/** Prices per million tokens, from ones per `1 / times` of that. Of several for a long prompt, the first is taken. */
function priced(each: Omit<Pricing, 'longPrompt' | 'source'>, long: { over: number; input?: number; output?: number }[], source: string, times = 1): Pricing {
  const round = (n: number) => Number(n.toPrecision(6))
  const prices = Object.fromEntries(Object.entries(each).flatMap(([part, price]) => (price === undefined ? [] : [[part, round(price * times)]]))) as unknown as Pricing
  const [first] = long.filter(({ input }) => input && each.input).sort((a, b) => a.over - b.over)
  if (!first) return { ...prices, source }
  const [more, timesOutput] = [round(first.input! / each.input), first.output && each.output ? round(first.output / each.output) : undefined]
  return { ...prices, longPrompt: { over: first.over, times: more, ...(timesOutput !== undefined && timesOutput !== more ? { timesOutput } : {}) }, source }
}
