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
  signal: AbortSignal
}

/** Callbacks for the pieces of an answer as they stream in. */
export interface StreamSink {
  text(delta: string): void
  thinking(delta: string): void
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
