import type { Effort, ProviderKind, Usage } from '@shared/types'
import type { AssistantMessage, Message } from '../agent/conversation'

// The seam between the agent loop and a model API.
//
// The loop builds a ModelRequest in neutral terms and hands it to a Provider.
// The provider turns it into its own wire format, streams the answer back
// through a StreamSink (so the UI can show text as it arrives), and returns a
// neutral AssistantMessage plus why the model stopped and what it cost.

export interface JsonSchema {
  type: 'object'
  properties?: Record<string, unknown>
  required?: string[]
  [key: string]: unknown
}

export interface ToolSpec {
  name: string
  description: string
  inputSchema: JsonSchema
}

export interface ModelRequest {
  system: string
  messages: Message[]
  tools: ToolSpec[]
  maxTokens: number
  effort?: Effort
  /** False: answer without thinking first. Only for models that can turn it off for one request (Ollama's); others ignore it. */
  think?: boolean
  signal: AbortSignal
}

/** Callbacks for the pieces of an answer as they stream in. */
export interface StreamSink {
  text(delta: string): void
  thinking(delta: string): void
  /** Forget what came so far: the server gave up in the middle, and the request is sent again. */
  restart(): void
  /** A tool call began; `index` identifies it among this answer's calls. */
  toolCallStart(index: number, id: string, name: string): void
  /** More of a call's JSON arguments arrived. */
  toolCallDelta(index: number, partialJson: string): void
}

/**
 * Why the model stopped, normalised. Each API has its own words for this:
 * Anthropic says "tool_use", OpenAI "tool_calls", Ollama just "stop".
 */
export type StopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'pause_turn' | 'other'

export interface ModelResponse {
  message: AssistantMessage
  stopReason: StopReason
  /** The provider's own word, for the inspector. */
  rawStopReason: string
  usage: Usage
  /** The model that actually answered (a server-side fallback may switch it). */
  servedBy: string
  /** Cut off in a tool call that the server then left out, so that nothing else tells of it. */
  lostCall?: boolean
  /** Things the adapter noticed and fixed or could not fix. */
  notes: string[]
}

export interface Provider {
  readonly kind: ProviderKind
  readonly model: string
  /** Human-readable endpoint, e.g. "POST https://api.z.ai/api/paas/v4/chat/completions". */
  endpoint(): string
  /** The request body this provider would send, for the inspector and step mode. */
  buildBody(request: Omit<ModelRequest, 'signal'>): unknown
  /** Optional one-time setup before the first request; returns notes for the transcript. */
  prepare?(): Promise<string[]>
  /** The context window actually in effect, when prepare() learned it from the server. */
  readonly contextWindow?: number
  /** Whether the model can answer without thinking first when asked to (ModelRequest.think). */
  readonly canSkipThinking?: boolean
  /** Whether what `message` thought goes back to the model with it, and so takes up room in the window. */
  sendsThinking(message: AssistantMessage): boolean
  stream(request: ModelRequest, sink: StreamSink): Promise<ModelResponse>
}

/** Thrown for problems the user can fix (no key, server down, model missing). */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly hint?: string,
    readonly retryable = false
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

/** The prompt does not fit the model's window. The loop shortens it and sends it again. */
export class ContextOverflowError extends ProviderError {
  constructor(
    /** The prompt and the window in tokens, when the server gave them. */
    readonly promptTokens?: number,
    readonly window?: number,
    message = promptTokens && window ? `The prompt is ${promptTokens} tokens long, and the model's window holds ${window}.` : "The prompt is longer than the model's window.",
    hint = 'Start a new session, or give this model a larger context window in Settings.'
  ) {
    super(message, hint)
    this.name = 'ContextOverflowError'
  }
}

/** A server that rejects the key (HTTP 401), or wants one and got none. */
export function rejectedKey(baseUrl: string, key: string | undefined): ProviderError {
  return key
    ? new ProviderError(`The server at ${baseUrl} rejected the API key (401).`, 'Check the key in the environment variable this model uses.')
    : new ProviderError(`The server at ${baseUrl} asks for an API key (401).`, "Put it in an environment variable, and type that variable's name in this model's profile, in Settings.")
}

/** A connection that broke in the middle of an answer, in the words of undici, of Anthropic's SDK or of Ollama's client; null for any other error. */
export function brokenOff(error: unknown, url: string): ProviderError | null {
  const words = error instanceof Error ? error.message : ''
  return /^terminated$|^(stream|request) ended without|^Did not receive done or success/.test(words)
    ? new ProviderError(`The connection to ${url} broke in the middle of the answer.`, undefined, true)
    : null
}

/** What a server says is wrong, in the body of its answer. Not all have the same place for it. */
export function wordsIn(body: string): string | undefined {
  try {
    const { error, detail } = JSON.parse(body) as { error?: string | { message?: string }; detail?: unknown }
    const words = (typeof error === 'object' ? error?.message : error) ?? detail
    return typeof words === 'string' && words ? words : undefined
  } catch {
    return undefined
  }
}

/** The prompt fits the window, but the server has no memory left for it: it is too long after all, or something else there has the memory. */
export class OutOfMemoryError extends ContextOverflowError {
  constructor(hint: string) {
    super(undefined, undefined, 'The server has too little memory for this prompt.', hint)
    this.name = 'OutOfMemoryError'
  }
}

/**
 * A server's error, when it says that the prompt is too long: in the words of
 * llama.cpp's server, which Ollama passes on, or of oMLX, which both give the
 * two sizes; or in Ollama's own, which give neither.
 */
export function contextOverflow(message: string): ContextOverflowError | null {
  const sizes = /request \((\d+) tokens\) exceeds the available context size \((\d+) tokens\)|prompt is too long: (\d+) tokens > (\d+) maximum/i.exec(message)
  if (sizes) return new ContextOverflowError(Number(sizes[1] ?? sizes[3]), Number(sizes[2] ?? sizes[4]))
  return /prompt is longer than the context length/.test(message) ? new ContextOverflowError() : null
}

/**
 * oMLX, when it gives up in the middle of an answer, writes that into the
 * answer, as the last of its words: "[Error: Request aborted during
 * generation: process memory limit exceeded …]". Returns what the error says,
 * or '' for an answer that does not end in one.
 */
export function abortIn(answer: string): string {
  return /(?:^|\n\n)\[Error: (Request aborted\b[^]*)\]\s*$/.exec(answer)?.[1] ?? ''
}
