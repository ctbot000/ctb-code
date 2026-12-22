import { CHARS_PER_TOKEN } from '@shared/loop-limits'
import type { ProviderKind } from '@shared/types'

// A provider-neutral conversation.
//
// Every model API has its own wire format (Anthropic puts tool calls inside
// the assistant's content array; OpenAI puts them in a separate `tool_calls`
// field and answers them with `role: "tool"` messages). The agent loop never
// sees those differences: it works with the blocks below, and each provider
// adapter translates them to and from its own format.
//
// An assistant message also keeps the provider's *native* copy. Thinking
// blocks carry signatures that are only valid byte-for-byte, so when the next
// request goes to the same provider, the adapter replays the native copy
// instead of rebuilding it from the neutral blocks.

export type Block =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | {
      type: 'tool_call'
      id: string
      name: string
      input: Record<string, unknown>
      /** The model wrote this call as text and the adapter recovered it. */
      recovered?: boolean
      /** Set when the arguments were not valid JSON; the call is not run. */
      parseError?: string
    }
  | { type: 'tool_result'; callId: string; name: string; content: string; isError?: boolean }

export interface UserMessage {
  role: 'user'
  blocks: Block[]
}

export interface AssistantMessage {
  role: 'assistant'
  blocks: Block[]
  native?: { provider: ProviderKind; model: string; message: unknown }
}

export type Message = UserMessage | AssistantMessage

export type ToolCallBlock = Extract<Block, { type: 'tool_call' }>
export type ToolResultBlock = Extract<Block, { type: 'tool_result' }>

export function userText(text: string): UserMessage {
  return { role: 'user', blocks: [{ type: 'text', text }] }
}

export function toolCallsOf(message: AssistantMessage): ToolCallBlock[] {
  return message.blocks.filter((b): b is ToolCallBlock => b.type === 'tool_call')
}

export function textOf(message: Message): string {
  return message.blocks
    .filter((b): b is Extract<Block, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('')
}

/** A rough token count for a piece of text on its own. For a whole prompt, see PromptSize. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN)
}

/**
 * Characters of the conversation as a model is sent it. What an answer
 * thought is left out unless `sendsThinking` says it goes back with the
 * answer: a local model never sees its own thinking again.
 */
export function sentChars(messages: Message[], sendsThinking: (message: AssistantMessage) => boolean): number {
  let chars = 0
  for (const m of messages) {
    const thinking = m.role === 'assistant' && sendsThinking(m)
    for (const b of m.blocks) {
      if (b.type === 'text') chars += b.text.length
      else if (b.type === 'thinking') chars += thinking ? b.text.length : 0
      else if (b.type === 'tool_call') chars += JSON.stringify(b.input).length + b.name.length
      else chars += b.content.length
    }
  }
  return chars
}
