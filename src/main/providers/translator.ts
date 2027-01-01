import { randomBytes, randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { json } from 'node:stream/consumers'
import type Anthropic from '@anthropic-ai/sdk'
import { textOf, toolCallsOf, type AssistantMessage, type Block, type Message, type UserMessage } from '../agent/conversation'
import { serveClaudeCode, type Relay } from './relay'
import { ContextOverflowError, isMalformedStream, ProviderError, type ModelRequest, type ModelResponse, type Provider, type StreamSink, type ToolSpec } from './types'

// Claude Code on a server that speaks only OpenAI's format.
//
// Claude Code speaks Anthropic's Messages format and no other. So its lane
// talks to this translator, on this computer, which takes each request apart
// into CTB Code's own neutral form (../agent/conversation.ts), lets the same
// Provider send it that CTB Code's own loop would use, and writes the answer
// down again as Anthropic's API would stream it. What that Provider knows of
// its server (Gemini's signatures, where each puts its errors, how long to
// wait) thereby holds for Claude Code, too.
//
// Three things have no place in OpenAI's format and need one:
//   - Claude Code writes system messages into the middle of the conversation.
//     Many a model's template allows one only at the start. So those that come
//     before the first answer join the instructions, and later ones go into
//     your messages, marked as reminders: what Claude Code itself does for a
//     server that refuses them.
//   - It holds most of its tools back until the model has searched for them
//     (ToolSearch). Anthropic's API looks up what was found by name. Here it is
//     put among the tools.
//   - Its history has of a call only the id, the name and the input. What else
//     came with it, such as Gemini's signature, is kept here until it goes back.

type Request = Anthropic.Beta.Messages.MessageCreateParams
/** A block of a message or of a tool's result, as far as it is read here. */
interface Part {
  type: string
  text?: string
  id?: string
  name?: string
  input?: unknown
  tool_use_id?: string
  content?: string | Part[]
  is_error?: boolean
  tool_name?: string
}
/** A tool call in OpenAI's format, with all that the server sent along. */
type SentCall = Record<string, unknown>

export interface TranslatorHost {
  /** Hears of an error that the next tries would not change. */
  gaveUp(error: ProviderError): void
  /** Something the Provider noticed, for the transcript. */
  note(text: string): void
}

/** With the key that opens it: nobody else on this computer may use yours through it. */
export async function openTranslator(provider: Provider, { gaveUp, note }: TranslatorHost): Promise<Relay & { key: string }> {
  const key = randomBytes(24).toString('base64url')
  const sent = new Map<string, SentCall>()
  let complaint: string | undefined

  const here = await serveClaudeCode(async (req, res, signal) => {
    if (req.headers.authorization !== `Bearer ${key}`) return refuse(res, new ProviderError('This address is for one lane of CTB Code only.', undefined, false, undefined, 401))
    // It also asks how long a prompt is, and does without an answer.
    if (req.method !== 'POST' || new URL(req.url!, here.url).pathname !== '/v1/messages') return refuse(res, new ProviderError('CTB Code translates messages only.', undefined, false, undefined, 404))

    const body = (await json(req)) as Request
    const ids = new Map<number, string>()
    const newId = idsFor(body)
    const events = body.stream ? new EventWriter(res, body.model, (index, theirs) => ids.set(index, newId(theirs)).get(index)!) : undefined
    try {
      const response = await provider.stream({ ...readRequest(body, sent), signal }, events ?? SILENT)
      for (const text of response.notes) note(text)
      // Claude Code would say that Anthropic's rules forbid the answer, and ask again.
      if (response.stopReason === 'refusal') throw new ProviderError(`The server’s content filter stopped this answer (${response.rawStopReason}).`)
      // A call that the model wrote as text comes only now, and has no id yet.
      const streamed = [...ids].sort(([a], [b]) => a - b).map(([, id]) => id)
      const calls = toolCallsOf(response.message).map((call, i) => ({ ...call, id: streamed[i] ?? newId(call.id) }))
      const { tool_calls: made = [] } = (response.message.native?.message ?? {}) as { tool_calls?: SentCall[] }
      calls.forEach(({ id, parseError }, i) => made[i] && !parseError && sent.set(id, { ...made[i], id }))
      if (events) events.end(response, calls.slice(streamed.length))
      else res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(wholeMessage(body.model, response, calls)))
    } catch (error) {
      if (signal.aborted) throw error
      const failure = error instanceof ProviderError ? error : new ProviderError(error instanceof Error ? error.message : String(error), undefined, isMalformedStream(error))
      complaint = failure.message
      // Claude Code can do something about a prompt that is too long: it sums the conversation up.
      if (!failure.retryable && !(failure instanceof ContextOverflowError) && !(failure instanceof NotTranslated)) gaveUp(failure)
      if (!events?.begun) return refuse(res, failure)
      // It asks for the whole answer again without a word, and the half one stays where it is.
      if (failure.retryable) note(`The answer broke off: ${failure.message.replace(/\.$/, '')}. Claude Code asks for it again.`)
      events.fail(failure)
    }
  })
  return { ...here, key, what: `CTB Code’s translator, which asks ${provider.endpoint().replace('POST ', '')} in OpenAI’s format`, complaint: () => complaint }
}

/** Something in a request that OpenAI's format has no words for. */
class NotTranslated extends ProviderError {}

// ── the request ──────────────────────────────────────────────────────────────

/** Claude Code's request in CTB Code's own terms. `sent`: the calls so far, by id, as the server itself wrote them. */
export function readRequest(body: Request, sent: ReadonlyMap<string, SentCall> = new Map()): Omit<ModelRequest, 'signal'> {
  const system = [wordsOf(body.system)]
  const messages: Message[] = []
  const names = new Map<string, string>()
  const found = new Set<string>()

  /** Yours and the results of tools. Some templates want every other message to be an answer, so what follows each other is one. */
  const say = (...blocks: Block[]) => {
    const last = messages.at(-1)
    if (last?.role === 'user') last.blocks.push(...blocks)
    else messages.push({ role: 'user', blocks } satisfies UserMessage)
  }

  for (const [at, message] of body.messages.entries()) {
    const parts: Part[] = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : ((message.content ?? []) as Part[])
    if (message.role === 'assistant') {
      const answer = readAnswer(parts, sent)
      for (const { id, name } of toolCallsOf(answer)) names.set(id, name)
      // It may have only thought.
      if (answer.blocks.length) messages.push(answer)
    } else if (message.role === 'system') {
      const text = wordsOf(parts)
      // Some hold only until you, or a tool, have said something more.
      if (!text || (message.clear_at === 'next_user_message' && body.messages.slice(at).some(({ role }) => role === 'user'))) continue
      if (messages.some(({ role }) => role === 'assistant')) say({ type: 'text', text: `<system-reminder>\n${text}\n</system-reminder>` })
      else system.push(text)
    } else {
      for (const part of parts) {
        if (part.type !== 'tool_result') {
          say({ type: 'text', text: wordsOf([part]) })
          continue
        }
        const callId = part.tool_use_id ?? ''
        if (Array.isArray(part.content)) for (const { tool_name } of part.content) if (tool_name) found.add(tool_name)
        say({ type: 'tool_result', callId, name: names.get(callId) ?? '', content: wordsOf(part.content), isError: part.is_error })
      }
    }
  }
  return { system: system.filter(Boolean).join('\n\n'), messages, tools: readTools(body.tools, found), maxTokens: body.max_tokens }
}

function readAnswer(parts: Part[], sent: ReadonlyMap<string, SentCall>): AssistantMessage {
  // What it thought stays here. The servers that want it back speak Anthropic's format themselves.
  const blocks = parts.flatMap((part): Block[] => {
    if (part.type === 'text' && part.text) return [{ type: 'text', text: part.text }]
    return part.type === 'tool_use' ? [{ type: 'tool_call', id: part.id!, name: part.name!, input: (part.input ?? {}) as Record<string, unknown> }] : []
  })
  const answer: AssistantMessage = { role: 'assistant', blocks }
  const calls = toolCallsOf(answer).map(({ id }) => sent.get(id))
  // As the server wrote it, when all of it is still here. After a restart it is not.
  if (calls.length && calls.every(Boolean)) answer.native = { provider: 'openai', model: '', message: { role: 'assistant', content: textOf(answer) || null, tool_calls: calls } }
  return answer
}

function readTools(tools: Request['tools'], found: ReadonlySet<string>): ToolSpec[] {
  return (tools ?? []).flatMap((tool): ToolSpec[] => {
    // Such as Anthropic's web search. Without it a model would make the results up.
    if (!('input_schema' in tool)) throw new NotTranslated(`This server has no “${'name' in tool ? tool.name : tool.type}” of its own.`)
    if (tool.defer_loading && !found.has(tool.name)) return []
    return [{ name: tool.name, description: tool.description ?? '', inputSchema: tool.input_schema as ToolSpec['inputSchema'] }]
  })
}

/** All that a model that only reads text gets of it. */
function wordsOf(content: string | readonly Part[] | undefined): string {
  if (!content || typeof content === 'string') return content ?? ''
  return content
    .map((part) => {
      if (part.type === 'text') return part.text
      return part.type === 'tool_reference' ? `${part.tool_name} is now among your tools.` : `(Here was something that CTB Code cannot pass on to this model: ${part.type}.)`
    })
    .join('\n')
}

// ── the answer ───────────────────────────────────────────────────────────────

const SILENT: StreamSink = { text() {}, thinking() {}, restart() {}, toolCallStart() {}, toolCallDelta() {} }

type Call = { id: string; name: string; input: Record<string, unknown> }

/** The server's own id for a call, if it has one that is new and no trouble in the name of a file. Some count anew in every answer. */
function idsFor({ messages }: Request): (theirs: string) => string {
  const known = new Set(messages.flatMap(({ content }) => (Array.isArray(content) ? content.map((part) => (part as Part).id) : [])))
  return (theirs) => {
    const id = /^[\w-]+$/.test(theirs) && !known.has(theirs) ? theirs : `toolu_${randomUUID().replaceAll('-', '')}`
    known.add(id)
    return id
  }
}

const endOf = ({ stopReason, usage }: ModelResponse) => ({
  reason: { stop_reason: stopReason === 'tool_use' || stopReason === 'max_tokens' ? stopReason : 'end_turn', stop_sequence: null },
  usage: { input_tokens: usage.inputTokens, cache_read_input_tokens: usage.cacheReadTokens, cache_creation_input_tokens: usage.cacheWriteTokens, output_tokens: usage.outputTokens, cost: usage.costUsd }
})

const messageOf = (model: string) => ({ id: `msg_${randomUUID().replaceAll('-', '')}`, type: 'message', role: 'assistant', model })
const callOf = ({ id, name, input }: Call) => ({ type: 'tool_use', id, name, input })

/** For a request that wants the answer in one piece, as Claude Code does when a stream has failed. */
function wholeMessage(model: string, response: ModelResponse, calls: Call[]): object {
  const said = response.message.blocks.flatMap((block): object[] => {
    if (block.type === 'text') return [{ type: 'text', text: block.text }]
    return block.type === 'thinking' ? [{ type: 'thinking', thinking: block.text, signature: '' }] : []
  })
  const { reason, usage } = endOf(response)
  return { ...messageOf(model), content: [...said, ...calls.map(callOf)], ...reason, usage }
}

/** Claude Code hangs up on a stream that is silent for five minutes. */
const PING_EVERY = 15_000

/** Writes an answer down as Anthropic's API streams one: an event for the start of each block, for each piece of it, and for its end. */
class EventWriter implements StreamSink {
  begun = false
  private blocks = 0
  /** The text or the thinking that is being written. */
  private open: { type: 'text' | 'thinking'; index: number } | undefined
  /** White space that may yet turn out to be the start of a text. */
  private blank = ''
  /** The calls by the number the server gives each. Their pieces may come mixed, so they all stay open until the end. */
  private readonly calls = new Map<number, number>()
  private pings: NodeJS.Timeout | undefined

  constructor(
    private readonly res: ServerResponse,
    private readonly model: string,
    private readonly newId: (index: number, theirs: string) => string
  ) {}

  /** Nobody sends a request again in the middle of an answer here: Claude Code does that itself. */
  restart(): void {}

  thinking(delta: string): void {
    this.write('thinking', delta)
  }

  text(delta: string): void {
    if (this.open?.type !== 'text') {
      // Anthropic's format has no text without a word in it, and Claude Code would show an empty answer.
      this.blank += delta
      if (!this.blank.trim()) return
      delta = this.blank
    }
    this.blank = ''
    this.write('text', delta)
  }

  toolCallStart(index: number, theirs: string, name: string): void {
    this.calls.set(index, this.start({ type: 'tool_use', id: this.newId(index, theirs), name, input: {} }))
  }

  toolCallDelta(index: number, partial_json: string): void {
    this.emit('content_block_delta', { index: this.calls.get(index), delta: { type: 'input_json_delta', partial_json } })
  }

  /** `rest`: calls that did not come as calls. */
  end(response: ModelResponse, rest: Call[]): void {
    for (const call of rest) {
      const index = this.start({ ...callOf(call), input: {} })
      this.emit('content_block_delta', { index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(call.input) } })
      this.emit('content_block_stop', { index })
    }
    this.close()
    for (const index of this.calls.values()) this.emit('content_block_stop', { index })
    const { reason, usage } = endOf(response)
    this.emit('message_delta', { delta: reason, usage })
    this.emit('message_stop', {})
    this.hangUp()
  }

  fail(error: ProviderError): void {
    this.emit('error', errorOf(error))
    this.hangUp()
  }

  private write(type: 'text' | 'thinking', delta: string): void {
    if (this.open?.type !== type) {
      const index = this.start(type === 'text' ? { type, text: '' } : { type, thinking: '', signature: '' })
      this.open = { type, index }
    }
    this.emit('content_block_delta', { index: this.open.index, delta: { type: `${type}_delta`, [type]: delta } })
  }

  private start(content_block: object): number {
    this.close()
    this.emit('content_block_start', { index: this.blocks, content_block })
    return this.blocks++
  }

  private close(): void {
    if (this.open) this.emit('content_block_stop', { index: this.open.index })
    this.open = undefined
  }

  private emit(type: string, data: object): void {
    if (!this.begun) {
      // Not before there is something to say: until then the server may still refuse, and that has a status of its own.
      this.begun = true
      this.res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      this.emit('message_start', { message: { ...messageOf(this.model), content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } })
      this.pings = setInterval(() => this.emit('ping', {}), PING_EVERY)
      this.res.once('close', () => clearInterval(this.pings))
    }
    this.res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  }

  private hangUp(): void {
    clearInterval(this.pings)
    this.res.end()
  }
}

// ── an error ─────────────────────────────────────────────────────────────────

const statusOf = ({ status, retryable }: ProviderError): number => status ?? (retryable ? 503 : 400)

/** In Anthropic's shape, and, for a prompt that is too long, in the words that Claude Code knows. */
function errorOf(error: ProviderError): { type: 'error'; error: { type: string; message: string } } {
  if (error instanceof ContextOverflowError) {
    // Together with the longest answer, a shorter one can be too long as well.
    const { promptTokens = 0, window = Infinity } = error
    return { type: 'error', error: { type: 'invalid_request_error', message: `prompt is too long${promptTokens > window ? `: ${promptTokens} tokens > ${window} maximum` : ''}` } }
  }
  const status = statusOf(error)
  return { type: 'error', error: { type: status === 429 ? 'rate_limit_error' : status < 500 ? 'invalid_request_error' : 'api_error', message: error.message } }
}

/** Claude Code does what the two headers say: it tries again or not, and waits. More than a minute it would not wait at all. */
function refuse(res: ServerResponse, error: ProviderError): void {
  const { retryable, waitMs } = error
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-should-retry': String(retryable) }
  if (retryable && waitMs) headers['retry-after'] = String(Math.min(60, Math.ceil(waitMs / 1000)))
  res.writeHead(statusOf(error), headers).end(JSON.stringify(errorOf(error)))
}
