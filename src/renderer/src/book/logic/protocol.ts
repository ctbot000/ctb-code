// A turn's messages between Claude Code and the SDK, round by round (Inside
// Claude Code): what comes before the first request, a round for each
// request, and what comes after the last answer.

import type { ProtocolMessage } from '../data'

export interface Rounds {
  start: ProtocolMessage[]
  rounds: ProtocolMessage[][]
  end: ProtocolMessage[]
}

export function roundsOf(messages: readonly ProtocolMessage[]): Rounds {
  const isRequest = ({ type, data }: ProtocolMessage) => type === 'system / status' && data['status'] === 'requesting'
  const over = messages.findIndex(({ type }) => type.startsWith('result'))
  const from = messages.flatMap((message, i) => (isRequest(message) ? [i] : []))
  return {
    start: messages.slice(0, from[0]),
    rounds: from.map((i, k) => messages.slice(i, from[k + 1] ?? over)),
    end: messages.slice(over)
  }
}

/** What each kind of message is for. */
export function purpose({ from, type, data }: ProtocolMessage): string {
  switch (type) {
    case 'control_request / initialize':
      return 'The SDK sets Claude Code up. CTB Code asks for a hook before every tool, which step mode needs.'
    case 'control_request / hook_callback':
      return 'The hook: Claude Code is about to run this tool, and waits.'
    case 'control_request / get_context_usage':
      return 'CTB Code asks what the window holds, for the Context tab.'
    case 'control_response / success': {
      const response = (data['response'] as { response?: Record<string, unknown> }).response ?? {}
      if (from === 'sdk') return 'Go ahead. In step mode, this answer waits for you.'
      return 'categories' in response ? 'What the window holds, by Claude Code’s own count.' : 'Claude Code is ready, and says which commands and subagents it has.'
    }
    case 'system / init':
      return 'The version, the model, the permission mode, and every tool.'
    case 'system / status':
      return 'Claude Code sends its next request to the model. The request itself does not show.'
    case 'system / session_state_changed':
      return data['state'] === 'idle' ? 'The turn is over, and Claude Code waits.' : 'Claude Code begins to work.'
    case 'system / thinking_tokens':
      return 'The model thinks. Each of these only says how far it has got, by an estimate.'
    case 'system / task_started':
      return 'The command is taking a while, so Claude Code reports on it as a task.'
    case 'system / task_notification':
      return 'And it is done.'
    case 'rate_limit_event':
      return 'How much of the account’s limits is used. The recording leaves it out.'
    case 'user':
      return from === 'sdk' ? 'Your message.' : 'The tool’s result, as Claude Code hands it to the model.'
    case 'assistant':
      return contentOf(data)?.type === 'tool_use' ? 'A finished piece of the answer: a tool call.' : contentOf(data)?.type === 'thinking' ? 'A finished piece of the answer: what it thought, summed up.' : 'A finished piece of the answer: its words.'
    default:
      return type.startsWith('result') ? 'The end of the turn: the last words, the requests, the time and the price.' : ''
  }
}

const contentOf = (data: Record<string, unknown>) => (data['message'] as { content?: Array<{ type: string }> } | undefined)?.content?.[0]
