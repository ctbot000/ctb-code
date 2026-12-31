import Anthropic from '@anthropic-ai/sdk'
import type { Usage } from '@shared/types'
import type { AssistantMessage, Block, Message } from '../agent/conversation'
import type { ModelRequest, ModelResponse, Provider, StopReason, StreamSink } from './types'
import { brokenOff, failedWith, ProviderError } from './types'

// Claude through the Anthropic Messages API (POST /v1/messages).
//
// Wire format in one paragraph: a request has a top-level `system` string, a
// `tools` array of JSON Schemas, and `messages` whose `content` is an array of
// typed blocks. The model answers with blocks too: `thinking`, `text`, and
// `tool_use` ({id, name, input}). You answer a tool_use with a `tool_result`
// block (same id) inside the next *user* message. The stream is Server-Sent
// Events: message_start, then content_block_start / content_block_delta /
// content_block_stop for each block, then message_delta (stop_reason, usage)
// and message_stop.

/** Models whose refusals can be retried server-side by a fallback model. */
const SUPPORTS_FALLBACKS = /^claude-(opus-5-5|sonnet-5-5|opus-5|fable-5-[12])$/
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

export interface AnthropicOptions {
  baseURL?: string
  /** Empty: the server wants none. Undefined: the SDK looks for your Anthropic login. */
  apiKey?: string
  fetch?: typeof fetch
  /** How long to wait for an answer to begin, in milliseconds (the SDK's own: 10 minutes). */
  timeout?: number
}

export class AnthropicProvider implements Provider {
  readonly kind = 'anthropic' as const
  private readonly client: Anthropic
  private readonly baseURL: string

  constructor(
    readonly model: string,
    options: AnthropicOptions = {}
  ) {
    try {
      // With no apiKey the SDK resolves credentials itself: ANTHROPIC_API_KEY,
      // ANTHROPIC_AUTH_TOKEN, or a profile saved by `ant auth login`.
      this.client = new Anthropic({
        baseURL: options.baseURL || undefined,
        apiKey: options.apiKey === '' ? 'none' : options.apiKey,
        // As in openai.ts: a server that needs no key may refuse one it does not know.
        defaultHeaders: options.apiKey === '' ? { 'x-api-key': null, authorization: null } : undefined,
        fetch: options.fetch,
        timeout: options.timeout,
        // The loop tries again, and says so.
        maxRetries: 0
      })
    } catch (error) {
      throw new ProviderError(
        'No Anthropic API credentials found.',
        'Run `ant auth login`, or set ANTHROPIC_API_KEY, then restart CTB Code. The Claude Code lanes use your Claude Code login instead.'
      )
    }
    this.baseURL = this.client.baseURL
  }

  private get useFallbacks(): boolean {
    return SUPPORTS_FALLBACKS.test(this.model) && this.baseURL.includes('api.anthropic.com')
  }

  endpoint(): string {
    return `POST ${this.baseURL.replace(/\/$/, '')}/v1/messages`
  }

  /** Inside the native copy, where its signature holds. */
  sendsThinking(message: AssistantMessage): boolean {
    return message.native?.provider === 'anthropic'
  }

  buildBody(request: Omit<ModelRequest, 'signal'>): Record<string, unknown> {
    return {
      model: this.model,
      max_tokens: request.maxTokens,
      system: request.system,
      messages: toAnthropicMessages(request.messages),
      tools: request.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema,
        // Stream tool inputs as they are written instead of buffering each
        // parameter server-side. The input is then unvalidated by the API, so
        // the loop validates it (zod) before running anything.
        eager_input_streaming: true
      })),
      // Current Claude models always think; `display: summarized` returns a
      // readable summary of that thinking instead of an empty block.
      thinking: { type: 'adaptive', display: 'summarized' },
      ...(request.effort ? { output_config: { effort: request.effort } } : {}),
      // Cache everything up to the last block, so each loop iteration pays
      // full price only for what was added since the previous one.
      cache_control: { type: 'ephemeral' },
      // If a safety classifier declines, let the API retry on a fallback model.
      ...(this.useFallbacks ? { fallbacks: 'default' } : {})
    }
  }

  async stream(request: ModelRequest, sink: StreamSink): Promise<ModelResponse> {
    const body = this.buildBody(request)
    const notes: string[] = []
    const toolIndexByBlock = new Map<number, number>()
    let toolCount = 0

    let final: Anthropic.Beta.BetaMessage
    try {
      const stream = this.client.beta.messages.stream(
        { ...(body as unknown as Anthropic.Beta.MessageCreateParamsStreaming), ...(this.useFallbacks ? { betas: [FALLBACK_BETA] } : {}) },
        { signal: request.signal }
      )
      for await (const event of stream) {
        if (event.type === 'content_block_start') {
          const block = event.content_block
          if (block.type === 'tool_use') {
            const index = toolCount++
            toolIndexByBlock.set(event.index, index)
            sink.toolCallStart(index, block.id, block.name)
          } else if (block.type === 'fallback') {
            notes.push(`${block.from.model} declined; ${block.to.model} continued (server-side fallback).`)
          }
        } else if (event.type === 'content_block_delta') {
          const delta = event.delta
          if (delta.type === 'text_delta') sink.text(delta.text)
          else if (delta.type === 'thinking_delta') sink.thinking(delta.thinking)
          else if (delta.type === 'input_json_delta') {
            const index = toolIndexByBlock.get(event.index)
            if (index !== undefined) sink.toolCallDelta(index, delta.partial_json)
          }
        }
      }
      final = await stream.finalMessage()
    } catch (error) {
      throw toProviderError(error, this.baseURL)
    }

    // After a fallback, only blocks after the last boundary are the answer.
    const content = final.content
    const lastFallback = content.map((b) => b.type).lastIndexOf('fallback')
    const blocks: Block[] = []
    content.forEach((block, i) => {
      if (block.type === 'text') blocks.push({ type: 'text', text: block.text })
      else if (block.type === 'thinking' && block.thinking) blocks.push({ type: 'thinking', text: block.thinking })
      else if (block.type === 'tool_use' && i > lastFallback) {
        blocks.push({ type: 'tool_call', id: block.id, name: block.name, input: (block.input ?? {}) as Record<string, unknown> })
      }
    })

    const hour = final.usage.cache_creation?.ephemeral_1h_input_tokens
    const usage: Usage = {
      inputTokens: final.usage.input_tokens ?? 0,
      outputTokens: final.usage.output_tokens ?? 0,
      cacheReadTokens: final.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: final.usage.cache_creation_input_tokens ?? 0,
      ...(hour ? { cacheWrite1hTokens: hour } : {}),
      // Anthropic bills thinking inside output_tokens and does not split it out.
      reasoningTokens: 0
    }

    const message: AssistantMessage = {
      role: 'assistant',
      blocks,
      native: { provider: 'anthropic', model: final.model, message: { role: 'assistant', content } }
    }
    return {
      message,
      stopReason: mapStopReason(final.stop_reason),
      rawStopReason: final.stop_reason ?? 'null',
      usage,
      servedBy: final.model,
      notes
    }
  }
}

function mapStopReason(reason: string | null): StopReason {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'end_turn'
    case 'tool_use':
      return 'tool_use'
    case 'max_tokens':
    // The window's end, not the limit the request set: cut off all the same.
    case 'model_context_window_exceeded':
      return 'max_tokens'
    case 'refusal':
      return 'refusal'
    case 'pause_turn':
      return 'pause_turn'
    default:
      return 'other'
  }
}

/**
 * Translate the neutral conversation into Messages API messages. Assistant
 * turns that came from this API are replayed exactly as received: thinking
 * blocks are signed and must come back unchanged.
 */
export function toAnthropicMessages(messages: Message[]): unknown[] {
  return messages.map((message) => {
    if (message.role === 'assistant') {
      if (message.native?.provider === 'anthropic') {
        const native = message.native.message as { role: 'assistant'; content: Array<{ type: string }> }
        return { role: 'assistant', content: echoAfterFallback(native.content) }
      }
      const content = message.blocks.flatMap((block): Record<string, unknown>[] => {
        if (block.type === 'text' && block.text) return [{ type: 'text', text: block.text }]
        if (block.type === 'tool_call') return [{ type: 'tool_use', id: block.id, name: block.name, input: block.input }]
        return [] // thinking from another provider has no signature; drop it
      })
      return { role: 'assistant', content: content.length ? content : [{ type: 'text', text: '(no content)' }] }
    }
    // Tool results must come first in a user message, then any text.
    const results = message.blocks.flatMap((block) =>
      block.type === 'tool_result'
        ? [{ type: 'tool_result', tool_use_id: block.callId, content: block.content || '(no output)', ...(block.isError ? { is_error: true } : {}) }]
        : []
    )
    const texts = message.blocks.flatMap((block) => (block.type === 'text' && block.text ? [{ type: 'text', text: block.text }] : []))
    return { role: 'user', content: [...results, ...texts] }
  })
}

/**
 * After a mid-answer fallback, the API wants thinking and tool_use blocks
 * from *before* the last fallback boundary left out when the turn is echoed
 * back; the fallback block itself stays where it was.
 */
export function echoAfterFallback<T extends { type: string }>(content: T[]): T[] {
  const last = content.map((b) => b.type).lastIndexOf('fallback')
  if (last === -1) return content
  const dropped = new Set(['thinking', 'redacted_thinking', 'tool_use', 'server_tool_use'])
  return content.filter((block, i) => i >= last || !dropped.has(block.type))
}

function toProviderError(error: unknown, baseURL: string): Error {
  // An interrupt is not an error to explain; let the loop see it as an abort.
  if (error instanceof Anthropic.APIUserAbortError) return error
  if (error instanceof Anthropic.APIConnectionError) {
    return brokenOff(error.cause, baseURL) ?? new ProviderError(`Could not reach ${baseURL}.`, 'Check the URL and your network connection.', true)
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return new ProviderError('Anthropic rejected the credentials (401).', 'Check ANTHROPIC_API_KEY or run `ant auth login`.')
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new ProviderError(`Anthropic refused the request (403): ${error.message}`)
  }
  if (error instanceof Anthropic.NotFoundError) {
    return new ProviderError(`Model or endpoint not found (404): ${error.message}`)
  }
  if (error instanceof Anthropic.RateLimitError) {
    return failedWith(error.status, error.headers, 'Rate limited by Anthropic (429).')
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new ProviderError(`Anthropic rejected the request (400): ${error.message}`)
  }
  if (error instanceof Anthropic.APIError) {
    return failedWith(error.status, error.headers, `Anthropic API error ${error.status ?? ''}: ${error.message}`)
  }
  return brokenOff(error, baseURL) ?? (error instanceof Error ? error : new Error(String(error)))
}
