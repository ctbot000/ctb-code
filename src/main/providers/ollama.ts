import { Ollama, type ChatRequest, type ChatResponse, type Message as OllamaMessage } from 'ollama'
import type { Usage } from '@shared/types'
import type { AssistantMessage, Block, Message } from '../agent/conversation'
import { ContentSplitter, recoverTextToolCalls } from './text-tool-calls'
import type { ModelRequest, ModelResponse, Provider, StopReason, StreamSink } from './types'
import { contextOverflow, ProviderError } from './types'

// A local model through Ollama's native API (POST /api/chat).
//
// Ollama also speaks the OpenAI and Anthropic formats, so why a third adapter?
// The context window. Ollama loads a model with a 4,096-token window unless
// told otherwise, and only the native API takes `options.num_ctx` per
// request. An agent's system prompt plus tool schemas alone is ~3,000 tokens;
// at 4k the server silently drops the start of the prompt, and the model
// forgets its instructions and tools. (Measured: the OpenAI-compatible
// endpoint ignores num_ctx and the model ran with context_length 4096.)
//
// Wire format: like OpenAI's, but tool-call `arguments` are an object rather
// than a JSON string, calls have no ids (results name the tool instead), the
// stream is newline-delimited JSON instead of SSE, and token counts come in
// the final chunk as prompt_eval_count / eval_count, with the part of the
// prompt reused from Ollama's cache as prompt_eval_cached_count.
//
// Two more fields decide what happens when the window is full. Left alone,
// Ollama makes a prompt that is too long fit by dropping its oldest messages,
// the task first, and says nothing; and when an answer runs into the end of
// the window, it makes room by dropping the oldest tokens. `truncate: false`
// makes the first an error, which the loop can act on, and `shift: false`
// ends the answer there, as at any other length limit.
//
// An answer that ends in the middle of a tool call is an error too, for the
// models whose calls llama.cpp's server reads (Ollama 0.40.22, and still open
// as ollama/ollama#19493): Ollama finds the call's JSON broken, and drops the
// answer. It names the call, so the adapter can hand the loop what the other
// APIs do, a call that was cut off (cutOffCall).

export interface OllamaOptions {
  host: string
  numCtx: number
  fetch?: typeof fetch
}

export interface OllamaModelInfo {
  capabilities: string[]
  /** The longest window the model was made for. */
  maxContext: number | null
  /** The window written into the model, for requests that name none. */
  numCtx: number | null
}

/** What Ollama knows about a model (POST /api/show). */
export async function modelInfo(client: Ollama, model: string): Promise<OllamaModelInfo> {
  const shown = await client.show({ model })
  const info = (shown.model_info ?? {}) as unknown as Record<string, unknown>
  const contextKey = Object.keys(info).find((k) => k.endsWith('.context_length'))
  return {
    capabilities: (shown as { capabilities?: string[] }).capabilities ?? [],
    maxContext: contextKey ? Number(info[contextKey]) : null,
    numCtx: Number(/^num_ctx\s+(\d+)/m.exec(shown.parameters ?? '')?.[1]) || null
  }
}

export class OllamaProvider implements Provider {
  readonly kind = 'ollama' as const
  private readonly client: Ollama
  private info: OllamaModelInfo | null = null
  numCtx: number

  constructor(
    readonly model: string,
    private readonly options: OllamaOptions
  ) {
    this.client = new Ollama({ host: options.host, fetch: options.fetch })
    this.numCtx = options.numCtx
  }

  get contextWindow(): number {
    return this.numCtx
  }

  get canSkipThinking(): boolean {
    return this.info?.capabilities.includes('thinking') ?? false
  }

  /** Never: toOllamaMessages leaves it out. */
  sendsThinking(): boolean {
    return false
  }

  endpoint(): string {
    return `POST ${this.options.host.replace(/\/$/, '')}/api/chat`
  }

  /** Ask Ollama what the model can do, and size the window to fit it. */
  async prepare(): Promise<string[]> {
    const notes: string[] = []
    try {
      this.info = await modelInfo(this.client, this.model)
      const { maxContext } = this.info
      if (maxContext && this.numCtx > maxContext) this.numCtx = maxContext
      notes.push(
        `Ollama: ${this.model} supports up to ${maxContext ?? '?'} tokens; asking for num_ctx=${this.numCtx} (Ollama's default would be 4096).`
      )
      if (!this.info.capabilities.includes('tools')) {
        notes.push(`${this.model} does not support tool calling, so it can only chat: it cannot read or change files.`)
      }
    } catch (error) {
      throw toProviderError(error, this.options.host, this.model)
    }
    return notes
  }

  private get supportsTools(): boolean {
    return this.info ? this.info.capabilities.includes('tools') : true
  }

  buildBody(request: Omit<ModelRequest, 'signal'>): ChatRequest & { truncate: boolean; shift: boolean } {
    return {
      model: this.model,
      messages: toOllamaMessages(request.system, request.messages),
      ...(request.tools.length && this.supportsTools
        ? {
            tools: request.tools.map((tool) => ({
              type: 'function',
              function: { name: tool.name, description: tool.description, parameters: tool.inputSchema as never }
            }))
          }
        : {}),
      ...(this.canSkipThinking ? { think: request.think ?? true } : {}),
      stream: true,
      keep_alive: '30m',
      truncate: false,
      shift: false,
      options: { num_ctx: this.numCtx, num_predict: request.maxTokens }
    }
  }

  async stream(request: ModelRequest, sink: StreamSink): Promise<ModelResponse> {
    if (!this.info) await this.prepare()
    const body = this.buildBody(request)
    const notes: string[] = []
    const splitter = new ContentSplitter(sink)
    const calls: Array<{ name: string; input: Record<string, unknown> }> = []
    let last: ChatResponse | null = null
    let cutOff: string | null = null

    try {
      const stream = await this.client.chat({ ...body, stream: true })
      const onAbort = () => stream.abort()
      request.signal.addEventListener('abort', onAbort, { once: true })
      try {
        for await (const part of stream) {
          last = part
          if (part.message.thinking) splitter.pushThinking(part.message.thinking)
          if (part.message.content) splitter.pushContent(part.message.content)
          for (const call of part.message.tool_calls ?? []) {
            const index = calls.length
            const input = (call.function.arguments ?? {}) as Record<string, unknown>
            calls.push({ name: call.function.name, input })
            sink.toolCallStart(index, `call_${index}`, call.function.name)
            sink.toolCallDelta(index, JSON.stringify(input))
          }
        }
      } finally {
        request.signal.removeEventListener('abort', onAbort)
      }
    } catch (error) {
      if (request.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      cutOff = cutOffCall(error)
      if (!cutOff) throw toProviderError(error, this.options.host, this.model)
      sink.toolCallStart(calls.length, `call_${calls.length}`, cutOff)
      calls.push({ name: cutOff, input: {} })
      notes.push(`The answer was cut off in the middle of its call to ${cutOff}. Ollama reports that as an error, without the answer's token counts.`)
    }
    splitter.flush()

    const stamp = Date.now()
    const blocks: Block[] = []
    if (splitter.thinkingText) blocks.push({ type: 'thinking', text: splitter.thinkingText })
    let answer = splitter.answerText
    const toolCalls: Block[] = calls.map((c, i) => ({ type: 'tool_call', id: `call_${stamp}_${i}`, name: c.name, input: c.input }))

    let recovered = false
    if (toolCalls.length === 0 && request.tools.length > 0) {
      const found = recoverTextToolCalls(answer, new Set(request.tools.map((t) => t.name)))
      if (found.calls.length > 0) {
        recovered = true
        answer = found.remainingText
        found.calls.forEach((c, i) => toolCalls.push({ type: 'tool_call', id: `recovered_${stamp}_${i}`, name: c.name, input: c.input, recovered: true }))
        notes.push(`The model wrote ${found.calls.length} tool call(s) as plain text instead of a structured call; CTB Code recovered them.`)
      }
    }
    if (splitter.heldBack && !recovered && answer) sink.text(answer)
    if (answer.trim()) blocks.push({ type: 'text', text: answer })
    blocks.push(...toolCalls)

    const promptTokens = last?.prompt_eval_count ?? 0
    // prompt_eval_count is the whole prompt; prompt_eval_cached_count (not in
    // the client's types) is the start of it that Ollama still had processed
    // from the last request, and did not read again.
    const cached = Math.min(promptTokens, (last as { prompt_eval_cached_count?: number } | null)?.prompt_eval_cached_count ?? 0)
    const usage: Usage = {
      inputTokens: promptTokens - cached,
      outputTokens: last?.eval_count ?? 0,
      cacheReadTokens: cached,
      cacheWriteTokens: 0,
      reasoningTokens: 0
    }
    const doneReason = cutOff ? 'length' : (last?.done_reason ?? 'null')
    const stopReason: StopReason = cutOff ? 'max_tokens' : toolCalls.length > 0 ? 'tool_use' : doneReason === 'length' ? 'max_tokens' : 'end_turn'
    const message: AssistantMessage = { role: 'assistant', blocks }
    return { message, stopReason, rawStopReason: doneReason, usage, servedBy: this.model, notes }
  }
}

export function toOllamaMessages(system: string, messages: Message[]): OllamaMessage[] {
  const out: OllamaMessage[] = [{ role: 'system', content: system }]
  for (const message of messages) {
    if (message.role === 'assistant') {
      const text = message.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
      const calls = message.blocks.flatMap((b) => (b.type === 'tool_call' ? [{ function: { name: b.name, arguments: b.input } }] : []))
      out.push({ role: 'assistant', content: text, ...(calls.length ? { tool_calls: calls } : {}) })
      continue
    }
    for (const block of message.blocks) {
      if (block.type === 'tool_result') out.push({ role: 'tool', content: block.content || '(no output)', tool_name: block.name })
    }
    const text = message.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n')
    if (text) out.push({ role: 'user', content: text })
  }
  return out
}

/** The tool whose call an answer was cut off in, when that is what the error is about. */
function cutOffCall(error: unknown): string | null {
  const message = error instanceof Error ? error.message : String(error)
  return /invalid tool call arguments for "([^"]+)": unexpected end of JSON input/.exec(message)?.[1] ?? null
}

export function toProviderError(error: unknown, host: string, model: string): Error {
  const message = error instanceof Error ? error.message : String(error)
  const overflow = contextOverflow(message)
  if (overflow) return overflow
  if (/ECONNREFUSED|fetch failed|connect/i.test(message)) {
    return new ProviderError(`Ollama is not running at ${host}.`, 'Start it with `ollama serve` (or open the Ollama app).', true)
  }
  if (/not found/i.test(message)) {
    return new ProviderError(`Ollama does not have the model ${model}.`, `Run \`ollama pull ${model}\`.`)
  }
  if (/does not support tools/i.test(message)) {
    return new ProviderError(`${model} does not support tool calling.`, 'Pick a model with the "tools" capability: ollama.com lists them.')
  }
  return new ProviderError(`Ollama error: ${message}`)
}
