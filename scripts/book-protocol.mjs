// What Claude Code and the SDK said to each other over a turn, for the book's
// chapter on Claude Code (book/inside-claude-code.md):
//
//   node scripts/book-protocol.mjs
//
// writes book/data/protocol.json from the trace of Claude Haiku's lane in the
// recorded session of 2026-12-28: every message in order, with the fields that
// say what it is for. Long texts are cut, and long lists are cut short. The
// many that only count the tokens thought so far make one entry for each run
// of them. test/book.test.ts checks that it still matches the session.
import { readFileSync, writeFileSync } from 'node:fs'

const SESSION = '2026-12-28-addition-speed-game'
const MODEL = 'claude-haiku-5-5'
const TEXT = 200
const ITEMS = 6

const pick = (from, ...fields) => Object.fromEntries(fields.filter((field) => from?.[field] !== undefined).map((field) => [field, from[field]]))
const names = (list) => list?.map(({ name }) => name)
const tokens = (usage) => pick(usage, 'input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens')

/** The fields worth reading, by the kind of message. */
const FIELDS = {
  'control_request / initialize': ({ request }) => ({ request }),
  'control_request / hook_callback': ({ request }) => ({ request: { ...pick(request, 'subtype'), input: pick(request.input, 'hook_event_name', 'tool_name', 'tool_input') } }),
  'control_request / get_context_usage': ({ request }) => ({ request }),
  'control_response / success': ({ response: { subtype, response } }) => ({ response: { subtype, response: answered(response) } }),
  'system / init': (data) => pick(data, 'subtype', 'claude_code_version', 'model', 'permissionMode', 'tools', 'agents', 'skills'),
  'system / status': (data) => pick(data, 'subtype', 'status'),
  'system / session_state_changed': (data) => pick(data, 'subtype', 'state'),
  'system / thinking_tokens': (data) => pick(data, 'subtype', 'estimated_tokens', 'estimated_tokens_delta'),
  'system / task_started': (data) => pick(data, 'subtype', 'task_type', 'description'),
  'system / task_notification': (data) => pick(data, 'subtype', 'status', 'summary', 'duration_ms'),
  rate_limit_event: (data) => pick(data, 'rate_limit_info'),
  user: ({ message }) => ({ message }),
  assistant: ({ message }) => ({
    message: { role: message.role, content: message.content.map((block) => pick(block, 'type', 'thinking', 'text', 'id', 'name', 'input')), usage: tokens(message.usage) }
  }),
  'result / success': (data) => ({ ...pick(data, 'subtype', 'num_turns', 'duration_ms', 'total_cost_usd', 'result'), usage: tokens(data.usage) })
}

/** The answer to a request of the SDK's: what Claude Code can do, or what its window holds. A hook's is empty. */
function answered(response) {
  if (response.categories) return { categories: response.categories.map(({ name, tokens }) => ({ name, tokens })), ...pick(response, 'totalTokens', 'maxTokens') }
  if (response.commands) return { commands: names(response.commands), agents: names(response.agents) }
  return response
}

export function extractProtocol(recording) {
  const lane = recording.session.lanes.find(({ profile }) => profile.model === MODEL)
  const entries = lane.trace.filter((entry) => entry.kind === 'protocol' && /^[▶◀]/.test(entry.title)).sort((a, b) => a.seq - b.seq)
  const messages = []
  for (const { title, at, data } of entries) {
    const from = title.startsWith('▶') ? 'sdk' : 'claude'
    const type = title.slice(title.indexOf(': ') + 2)
    const last = messages.at(-1)
    if (type === 'system / thinking_tokens' && last.type === type) {
      last.count++
      last.data = FIELDS[type](data)
    } else messages.push({ from, type, at: Math.round(at - entries[0].at), count: 1, data: shortened(FIELDS[type](data)) })
  }
  return {
    note: 'Written by scripts/book-protocol.mjs from the recorded session. Do not edit by hand.',
    session: SESSION,
    label: lane.profile.label,
    version: entries.find(({ data }) => data.subtype === 'init').data.claude_code_version,
    messages
  }
}

function shortened(value) {
  if (typeof value === 'string') return value.length > TEXT ? `${value.slice(0, TEXT)}… (${value.length.toLocaleString('en-US')} characters)` : value
  if (Array.isArray(value)) {
    const plain = value.every((item) => typeof item === 'string')
    return plain && value.length > ITEMS ? [...value.slice(0, ITEMS), `… and ${value.length - ITEMS} more`] : value.map(shortened)
  }
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, shortened(field)]))
  return value
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const recording = JSON.parse(readFileSync(`docs/sessions/${SESSION}.json`, 'utf8'))
  writeFileSync('book/data/protocol.json', `${JSON.stringify(extractProtocol(recording), null, 1)}\n`)
  console.log('Wrote book/data/protocol.json')
}
