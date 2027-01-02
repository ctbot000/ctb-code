import OpenAI from 'openai'
import { hostAt, troubleAt } from '@shared/hosts'
import { fileName } from '@shared/servers'
import type { Effort, Usage } from '@shared/types'
import { toolCallsOf, type AssistantMessage, type Block, type Message } from '../agent/conversation'
import { ContentSplitter, parseArguments, recoverTextToolCalls } from './text-tool-calls'
import type { ModelRequest, ModelResponse, Provider, StopReason, StreamSink } from './types'
import { abortIn, brokenOff, contextOverflow, ContextOverflowError, errorIn, failedWith, OutOfMemoryError, ProviderError, rejectedKey, wordsIn } from './types'

// Any server that speaks OpenAI Chat Completions (POST /chat/completions):
// GLM on Z.ai, Gemini, OpenRouter, LM Studio, vLLM, oMLX, llama.cpp's server…
//
// Wire format in one paragraph: `messages` is a flat list of {role, content}.
// The system prompt is just the first message (role "system"). Tools are
// {type: "function", function: {name, description, parameters}}. The model's
// calls arrive in a separate `tool_calls` field of the assistant message, with
// `arguments` as a JSON *string*; you answer each with its own message
// {role: "tool", tool_call_id, content}. Streaming sends `choices[0].delta`
// chunks over SSE, ending with `data: [DONE]`; a tool call's arguments arrive
// in pieces keyed by `index`.

export type OpenAIFlavor = 'zai' | 'gemini' | 'gateway' | 'generic'

export interface OpenAIOptions {
  baseURL: string
  /** Empty: the server wants none. */
  apiKey: string
  flavor: OpenAIFlavor
  /** The profile's. All requests to a server that is not Z.ai's get this one, whatever each asks for (see buildBody). */
  effort?: Effort
  fetch?: typeof fetch
  /** How long to wait for an answer to begin, in milliseconds (the SDK's own: 10 minutes). */
  timeout?: number
  /** Z.ai says the key can pay for nothing here: another endpoint may take it now. */
  onNoCredit?: () => void
}

/** GLM-5.4 accepts only low, high and max; map our five levels onto them. */
const ZAI_EFFORT: Record<Effort, string> = { low: 'low', medium: 'high', high: 'high', xhigh: 'max', max: 'max' }

interface StreamingCall {
  id: string
  name: string
  args: string
  /** Whatever else the server sent with the call. */
  extra: Record<string, unknown>
}

/**
 * A piece of what a model thought, as OpenRouter and Kilo hand it out: as text,
 * in a summary, or locked up so that only its maker can read it, and some of
 * it signed.
 */
type Reasoning = Record<string, unknown> & { type?: string }

/** OpenRouter remembers a prompt for Claude only when it is asked to. Kilo asks by itself. */
const ONLY_IF_ASKED = /^~?anthropic\//

/**
 * Gemini signs its tool calls, and refuses a request in which the first call
 * of an answer has no signature. This is what Google has for a call that
 * Gemini did not make, or that is no longer as it made it.
 */
const UNSIGNED = { google: { thought_signature: 'skip_thought_signature_validator' } }

export class OpenAIProvider implements Provider {
  readonly kind = 'openai' as const
  private readonly client: OpenAI
  private includeUsage = true
  private effort: Effort | undefined

  constructor(
    readonly model: string,
    private readonly options: OpenAIOptions
  ) {
    this.client = new OpenAI({
      baseURL: options.baseURL,
      // The SDK insists on a key. But a server that needs none may refuse one it does not know, so then no key is sent.
      apiKey: options.apiKey || 'none',
      defaultHeaders: options.apiKey ? undefined : { Authorization: null },
      fetch: withWords(options.fetch ?? fetch),
      timeout: options.timeout,
      // The loop tries again, and says so. Both together would send a request nine times.
      maxRetries: 0
    })
    this.effort = options.effort
  }

  endpoint(): string {
    return `POST ${this.options.baseURL.replace(/\/$/, '')}/chat/completions`
  }

  /** To GLM, which keeps its reasoning in context, and through OpenRouter and Kilo: it goes back inside the native copy. */
  sendsThinking(message: AssistantMessage): boolean {
    if (message.native?.provider !== 'openai') return false
    return this.options.flavor === 'zai' || 'reasoning_details' in (message.native.message as object)
  }

  buildBody(request: Omit<ModelRequest, 'signal'>): Record<string, unknown> {
    const { flavor } = this.options
    const zai = flavor === 'zai'
    // Gemini has no `max`.
    const effort = flavor === 'gemini' && this.effort === 'max' ? 'xhigh' : this.effort
    return {
      model: this.model,
      stream: true,
      ...(this.includeUsage ? { stream_options: { include_usage: true } } : {}),
      max_tokens: request.maxTokens,
      messages: toOpenAIMessages(request.system, request.messages, flavor),
      ...(request.tools.length
        ? {
            tools: request.tools.map((tool) => ({
              type: 'function',
              function: { name: tool.name, description: tool.description, parameters: flavor === 'gemini' ? forGoogle(tool.inputSchema) : tool.inputSchema }
            })),
            tool_choice: 'auto'
          }
        : {}),
      ...(flavor === 'gateway' && ONLY_IF_ASKED.test(this.model) ? { cache_control: { type: 'ephemeral' } } : {}),
      ...(zai
        ? {
            // GLM-5.4 always thinks. Keep earlier turns' reasoning in context
            // (we send it back as reasoning_content), stream tool-call
            // arguments as they are written, and choose how hard to think.
            thinking: { type: 'enabled', clear_thinking: false },
            tool_stream: true,
            reasoning_effort: ZAI_EFFORT[request.effort ?? 'low']
          }
        : // With the templates of some models the level stands at the start of
          // the prompt. Another one for a single request would cost all that
          // the server remembers of the conversation, so it stays the same.
          effort && { reasoning_effort: effort })
    }
  }

  async stream(request: ModelRequest, sink: StreamSink): Promise<ModelResponse> {
    try {
      return await this.streamOnce(request, sink)
    } catch (error) {
      // Both are standard but not universal: retry without the one it refuses.
      const refuses = (field: RegExp) => error instanceof OpenAI.BadRequestError && field.test(error.message)
      if (this.includeUsage && refuses(/stream_options/i)) {
        this.includeUsage = false
        return this.stream(request, sink)
      }
      if (this.effort && refuses(/reasoning_effort/i)) {
        const note = `This server refuses the effort "${this.effort}", so the model thinks as much as it does by itself.`
        this.effort = undefined
        const response = await this.stream(request, sink)
        return { ...response, notes: [note, ...response.notes] }
      }
      if (codeOf(error) === NO_CREDIT) this.options.onNoCredit?.()
      throw toProviderError(error, this.options)
    }
  }

  private async streamOnce(request: ModelRequest, sink: StreamSink): Promise<ModelResponse> {
    const body = this.buildBody(request)
    const notes: string[] = []
    const splitter = new ContentSplitter(sink)
    const calls: StreamingCall[] = []
    const thought: Reasoning[] = []
    let finishReason: string | null = null
    let usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 }
    let servedBy = this.model

    const stream = (await this.client.chat.completions.create(body as unknown as OpenAI.ChatCompletionCreateParamsStreaming, {
      signal: request.signal
    })) as AsyncIterable<OpenAI.ChatCompletionChunk>

    for await (const chunk of stream) {
      if (chunk.model) servedBy = fileName(chunk.model)
      if (chunk.usage) usage = toUsage(chunk.usage, this.options.flavor)
      const choice = chunk.choices?.[0]
      if (!choice) continue
      const delta = choice.delta as OpenAI.ChatCompletionChunk.Choice.Delta & {
        reasoning_content?: string
        reasoning?: string
        reasoning_details?: Reasoning[] | null
      }
      const reasoning = delta.reasoning_content ?? delta.reasoning
      // The same error comes right after it, as one.
      if (abortIn(reasoning || delta.content || '')) continue
      if (typeof reasoning === 'string' && reasoning) splitter.pushThinking(reasoning)
      if (this.options.flavor === 'gateway') for (const piece of delta.reasoning_details ?? []) addTo(thought, piece)
      if (typeof delta.content === 'string' && delta.content) splitter.pushContent(delta.content)
      for (const call of delta.tool_calls ?? []) {
        const index = slotFor(calls, call)
        const slot = calls[index]!
        const hadName = slot.name !== ''
        if (call.id) slot.id = call.id
        if (call.function?.name) slot.name = hadName && slot.name.endsWith(call.function.name) ? slot.name : slot.name + call.function.name
        if (!hadName && slot.name) sink.toolCallStart(index, slot.id || `call_${index}`, slot.name)
        const args: unknown = call.function?.arguments
        const text = typeof args === 'string' ? args : args && typeof args === 'object' ? JSON.stringify(args) : ''
        if (text) {
          slot.args += text
          sink.toolCallDelta(index, text)
        }
        const { index: _index, id: _id, type: _type, function: _function, ...extra } = call
        Object.assign(slot.extra, extra)
      }
      if (choice.finish_reason) finishReason = choice.finish_reason
    }
    splitter.flush()

    const blocks: Block[] = []
    if (splitter.thinkingText) blocks.push({ type: 'thinking', text: splitter.thinkingText })

    let answer = splitter.answerText
    const toolCalls: Block[] = calls
      .filter((c) => c.name)
      .map((c, i) => {
        const parsed = parseArguments(c.args)
        return 'error' in parsed
          ? { type: 'tool_call', id: c.id || `call_${i}`, name: c.name, input: {}, parseError: `${parsed.error}: ${c.args.slice(0, 500)}` }
          : { type: 'tool_call', id: c.id || `call_${i}`, name: c.name, input: parsed.input }
      })

    let recovered = false
    if (toolCalls.length === 0 && request.tools.length > 0) {
      const found = recoverTextToolCalls(answer, new Set(request.tools.map((t) => t.name)))
      if (found.calls.length > 0) {
        recovered = true
        answer = found.remainingText
        found.calls.forEach((c, i) => toolCalls.push({ type: 'tool_call', id: `recovered_${Date.now()}_${i}`, name: c.name, input: c.input, recovered: true }))
        notes.push(
          `The model wrote ${found.calls.length} tool call(s) as plain text instead of a structured call; CTB Code recovered them.`
        )
      }
    }
    // Text held back because it looked like a call, but was not one: show it now.
    if (splitter.heldBack && !recovered && answer) sink.text(answer)
    if (answer.trim()) blocks.push({ type: 'text', text: answer })
    blocks.push(...toolCalls)

    const stopReason = mapFinishReason(finishReason, toolCalls.length > 0)
    if (finishReason === 'sensitive') notes.push('Z.ai stopped the answer: its content filter flagged it ("sensitive").')

    const zai = this.options.flavor === 'zai'
    // The native copy is what we send back next time, with all that the server
    // sent with a call: Gemini's signature is in there. Recovered calls never
    // existed as structured calls, so we rebuild that turn from the blocks.
    const native = recovered
      ? undefined
      : {
          provider: 'openai' as const,
          model: servedBy,
          message: {
            role: 'assistant',
            content: answer || null,
            ...(zai && splitter.thinkingText ? { reasoning_content: splitter.thinkingText } : {}),
            ...(thought.length ? { reasoning_details: thought } : {}),
            ...(calls.length
              ? {
                  tool_calls: calls
                    .filter((c) => c.name)
                    .map((c, i) => ({ id: c.id || `call_${i}`, type: 'function', function: { name: c.name, arguments: c.args || '{}' }, ...c.extra }))
                }
              : {})
          }
        }
    const message: AssistantMessage = { role: 'assistant', blocks, ...(native ? { native } : {}) }
    // A call that is cut off before it is complete, oMLX 0.8.9 leaves out
    // without a word. Only the count gives it away: more tokens than the text
    // that did come has characters, when hardly any character takes a whole one.
    const written = usage.outputTokens - usage.reasoningTokens
    const received = answer.length + (usage.reasoningTokens ? 0 : splitter.thinkingText.length)
    const lostCall = finishReason === 'length' && !toolCalls.length && request.tools.length > 0 && written > received + 100
    return { message, stopReason, rawStopReason: finishReason ?? 'null', usage, servedBy, notes, ...(lostCall ? { lostCall } : {}) }
  }
}

function slotFor(calls: StreamingCall[], call: { index?: number; id?: string }): number {
  if (typeof call.index === 'number') {
    while (calls.length <= call.index) calls.push(emptyCall())
    return call.index
  }
  // Some servers omit `index`, Gemini's among them: match by id, or start a new call when a new id appears.
  const byId = call.id ? calls.findIndex((c) => c.id === call.id) : -1
  if (byId !== -1) return byId
  if (call.id || calls.length === 0) calls.push(emptyCall())
  return calls.length - 1
}

/**
 * Puts a piece of reasoning to the others: the model wants it back as it was.
 * A text or a summary comes in many pieces, a signature with its last. What is
 * locked up comes whole. OpenRouter's own client does it like this, and not by
 * `index`, which is 0 for most.
 */
function addTo(thought: Reasoning[], piece: Reasoning): void {
  const last = thought.at(-1)
  if (!last || last.type !== piece.type || last['signature'] || 'data' in piece) return void thought.push({ ...piece })
  for (const [part, value] of Object.entries(piece)) {
    if (/^(text|summary)$/.test(part) && typeof value === 'string') last[part] = `${last[part] ?? ''}${value}`
    else last[part] ??= value
  }
}

const emptyCall = (): StreamingCall => ({ id: '', name: '', args: '', extra: {} })

/** What a schema of Google's own can say (`Schema` in its discovery document, v1beta). */
const GOOGLE_SAYS = /^(type|title|description|enum|format|default|example|nullable|pattern|minimum|maximum|(min|max)(Items|Length|Properties)|items|anyOf|properties|propertyOrdering|required)$/

/**
 * A tool's schema for Google, which refuses the whole request for one word
 * that its own schemas do not have, for a part without a type, or for an
 * object or a list that does not say of what. So those words are left out, and
 * those parts. The harness checks the arguments anyway.
 */
function forGoogle(schema: Record<string, unknown>): Record<string, unknown> | undefined {
  const out = Object.fromEntries(Object.entries(schema).filter(([word]) => GOOGLE_SAYS.test(word)))
  const taken = (parts: object) => Object.entries(parts).flatMap(([name, part]) => ((part = forGoogle(part)) ? [[name, part] as const] : []))
  if (out['anyOf']) out['anyOf'] = taken(out['anyOf']).map(([, part]) => part)
  if (out['items']) out['items'] = forGoogle(out['items'] as Record<string, unknown>)
  const parts = Object.fromEntries(taken(out['properties'] ?? {}))
  if (out['properties']) out['properties'] = parts
  if (out['required']) out['required'] = (out['required'] as string[]).filter((name) => name in parts)

  if (out['type'] === 'object') return Object.keys(parts).length ? out : undefined
  if (out['type'] === 'array') return out['items'] ? out : undefined
  return out['type'] || out['anyOf'] ? out : undefined
}

function toUsage(u: OpenAI.CompletionUsage, flavor: OpenAIFlavor): Usage {
  const { cached_tokens: cached, cache_write_tokens: written } = (u.prompt_tokens_details ?? {}) as { cached_tokens?: number | null; cache_write_tokens?: number | null }
  const costUsd = flavor === 'gateway' ? costIn(u) : undefined
  return {
    inputTokens: Math.max(0, (u.prompt_tokens ?? 0) - (cached ?? 0) - (written ?? 0)),
    outputTokens: u.completion_tokens ?? 0,
    cacheReadTokens: cached ?? 0,
    cacheWriteTokens: written ?? 0,
    reasoningTokens: u.completion_tokens_details?.reasoning_tokens ?? 0,
    ...(costUsd === undefined ? {} : { costUsd })
  }
}

/**
 * What OpenRouter or Kilo says that a request cost, in dollars, whichever
 * format it was sent in. With a key of your own for the model's maker, `cost`
 * is the fee alone, and the maker's bill stands beside it.
 */
export function costIn(usage: object | undefined): number | undefined {
  const { cost, is_byok, cost_details } = (usage ?? {}) as { cost?: unknown; is_byok?: boolean; cost_details?: { upstream_inference_cost?: number | null } | null }
  return typeof cost === 'number' ? cost + ((is_byok && cost_details?.upstream_inference_cost) || 0) : undefined
}

function mapFinishReason(reason: string | null, hasCalls: boolean): StopReason {
  switch (reason) {
    case 'tool_calls':
    case 'function_call':
      return 'tool_use'
    case 'stop':
      return hasCalls ? 'tool_use' : 'end_turn'
    case 'length':
    // Z.ai's word for the window's end.
    case 'model_context_window_exceeded':
      return 'max_tokens'
    case 'sensitive':
    case 'content_filter':
      return 'refusal'
    case null:
      return hasCalls ? 'tool_use' : 'end_turn'
    default:
      return hasCalls ? 'tool_use' : 'other'
  }
}

export function toOpenAIMessages(system: string, messages: Message[], flavor: OpenAIFlavor): unknown[] {
  const out: unknown[] = [{ role: 'system', content: system }]
  for (const message of messages) {
    if (message.role === 'assistant') {
      if (message.native?.provider === 'openai') {
        const native = message.native.message as Record<string, unknown>
        out.push(flavor === 'zai' ? native : { ...native, reasoning_content: undefined })
        continue
      }
      const text = message.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
      const calls = toolCallsOf(message).map((b, i) => ({
        id: b.id,
        type: 'function',
        function: { name: b.name, arguments: JSON.stringify(b.input) },
        ...(flavor === 'gemini' && i === 0 ? { extra_content: UNSIGNED } : {})
      }))
      out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) })
      continue
    }
    for (const block of message.blocks) {
      if (block.type === 'tool_result') out.push({ role: 'tool', tool_call_id: block.callId, content: block.content || '(no output)' })
    }
    const text = message.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n')
    if (text) out.push({ role: 'user', content: text })
  }
  return out
}

/** "Insufficient balance or no resource package": an account that cannot pay, not one that is busy. */
export const NO_CREDIT = '1113'

/** The code in an error's body, or ''. */
function codeOf(error: unknown): string {
  return error instanceof OpenAI.APIError ? String((error.error as { code?: unknown } | undefined)?.code ?? '') : ''
}

/** What is wrong, in words. When a server behind OpenRouter refuses, that one's are further in, and at the top stands "Provider returned error". */
function wordsOf({ error, message }: InstanceType<typeof OpenAI.APIError>): string {
  const raw = (error as { metadata?: { raw?: unknown } } | undefined)?.metadata?.raw
  // The SDK puts the status before the server's words.
  return typeof raw === 'string' && raw ? (wordsIn(raw) ?? raw) : message.replace(/^\d{3} /, '')
}

/** How long Google asks to wait, which it does in the error itself, as "13s". */
function waitInside({ error }: InstanceType<typeof OpenAI.APIError>): number | undefined {
  const { details } = (error ?? {}) as { details?: unknown }
  return (Array.isArray(details) ? (details as { retryDelay?: string }[]) : []).map((detail) => parseFloat(detail.retryDelay ?? '') * 1000).find((ms) => ms > 0)
}

/** The SDK reads what is wrong in one place, `error.message`. This puts it there, wherever a server has it. */
function withWords(send: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await send(input, init)
    if (response.ok) return response
    const body = await response.text()
    const error = errorIn(body)
    return new Response(error ? JSON.stringify({ error }) : body, response)
  }
}

/** What code 1113 means depends on which of Z.ai's two endpoints said it. */
function noZaiCredit(baseURL: string): ProviderError {
  return baseURL.includes('/coding/')
    ? new ProviderError(
        'Z.ai finds no active GLM Coding Plan for this key (code 1113).',
        "This lane uses the plan's endpoint. Renew the plan at z.ai, or add pay-as-you-go credit there and start a new session, which looks for the right endpoint again."
      )
    : new ProviderError(
        'Z.ai says the account has no credit left (code 1113).',
        "Top up at z.ai. If this is a GLM Coding Plan key, it works only on the plan's own endpoint: leave the model's address empty in Settings, and CTB Code finds it."
      )
}

function toProviderError(error: unknown, { baseURL, apiKey }: OpenAIOptions): Error {
  if (error instanceof OpenAI.APIUserAbortError) return error
  if (error instanceof OpenAI.APIConnectionError) {
    return new ProviderError(`Could not reach ${baseURL}.`, 'Check the URL and your network connection.', true)
  }
  if (error instanceof OpenAI.APIError) {
    const code = codeOf(error)
    // An answer that had begun was a success for HTTP. When it fails then,
    // OpenRouter gives the status in the error, and so does who passes it on.
    const status = error.status ?? (/^[45]\d\d$/.test(code) ? Number(code) : undefined)
    const words = wordsOf(error)
    if (status === 401) return rejectedKey(baseURL, apiKey)
    if (status === 429) {
      if (code === NO_CREDIT) return noZaiCredit(baseURL)
      // The rest of Z.ai's plan errors (docs.z.ai, "Errors"): a limit reached
      // for hours or days, or a plan that has expired. Its own words say which.
      if (/^13(0[89]|1\d|2[01])$/.test(code)) return new ProviderError(`Z.ai: ${words} (code ${code})`)
      return failedWith(status, error.headers, `Rate limited (429): ${words}`, waitInside(error))
    }
    // oMLX: refused before it was read, or given up in the middle.
    if (/^prefill_memory_/.test(code)) return new OutOfMemoryError(words)
    const overflow = contextOverflow(words) ?? (code === 'context_length_exceeded' ? new ContextOverflowError() : null)
    if (overflow) return overflow
    const host = (status ?? 0) >= 500 ? hostAt(baseURL) : undefined
    return failedWith(status, error.headers, `API error${status ? ` ${status}` : ''}: ${words}`, undefined, host && troubleAt(host))
  }
  return brokenOff(error, baseURL) ?? (error instanceof Error ? error : new Error(String(error)))
}
