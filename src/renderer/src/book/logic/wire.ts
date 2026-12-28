// Where each part of one exchange stands in each provider's request (Wire
// formats). The requests are the adapters' own (book/data/wire.json);
// test/book-logic.test.ts checks that every path leads to the part it names.

import type { Path } from './json-lines'

export const FORMATS = ['neutral', 'anthropic', 'openai', 'ollama'] as const
export type Format = (typeof FORMATS)[number]

export const PARTS = ['instructions', 'tools', 'task', 'thinking', 'call', 'result', 'settings'] as const
export type Part = (typeof PARTS)[number]

export interface Place {
  paths: Path[]
  /** How this format carries it. */
  says: string
}

export const PLACES: Record<Format, Record<Part, Place>> = {
  neutral: {
    instructions: { paths: [['system']], says: 'A text of its own, beside the conversation.' },
    tools: { paths: [['tools']], says: 'A name, a description and a schema for each.' },
    task: { paths: [['messages', 0]], says: 'A message of blocks, like every other. This one has a text block.' },
    thinking: { paths: [['messages', 1, 'blocks', 0]], says: 'A block of its own. Beside it, the message keeps the answer as the provider sent it, which is left out here.' },
    call: { paths: [['messages', 1, 'blocks', 1]], says: 'A tool_call block, whose input is an object.' },
    result: { paths: [['messages', 2]], says: 'A tool_result block in the next user message, with the id of its call and the name of the tool.' },
    settings: { paths: [], says: 'Not part of the conversation: each adapter adds its own.' }
  },
  anthropic: {
    instructions: { paths: [['system']], says: 'A field of its own, not a message.' },
    tools: { paths: [['tools']], says: 'Flat, with the schema in input_schema. eager_input_streaming has a call’s arguments sent as they are written.' },
    task: { paths: [['messages', 0]], says: 'A user message whose content is a list of typed blocks.' },
    thinking: { paths: [['messages', 1, 'content', 0]], says: 'A thinking block, signed. It has to come back exactly as it was sent.' },
    call: { paths: [['messages', 1, 'content', 1]], says: 'A tool_use block in the assistant’s content. The input is an object.' },
    result: { paths: [['messages', 2]], says: 'A tool_result block in the next user message. The id ties it to its call.' },
    settings: { paths: [['max_tokens'], ['thinking'], ['output_config'], ['cache_control'], ['fallbacks']], says: 'How much to think and how hard, what to cache, and a second model for when the first declines.' }
  },
  openai: {
    instructions: { paths: [['messages', 0]], says: 'Just the first message, with the role system.' },
    tools: { paths: [['tools'], ['tool_choice']], says: 'Each wrapped in a function, with the schema in parameters.' },
    task: { paths: [['messages', 1]], says: 'A user message whose content is plain text.' },
    thinking: { paths: [['messages', 2, 'reasoning_content']], says: 'A field that GLM adds to the format, sent back so that it stays in the conversation.' },
    call: { paths: [['messages', 2, 'tool_calls']], says: 'Outside the content, in a list of its own. The arguments are JSON written as a string.' },
    result: { paths: [['messages', 3]], says: 'A message of its own, with the role tool and the id of its call.' },
    settings: { paths: [['max_tokens'], ['stream_options'], ['thinking'], ['tool_stream'], ['reasoning_effort']], says: 'Token counts with the last chunk, and for GLM: keep earlier thinking, stream a call’s arguments, and how hard to think.' }
  },
  ollama: {
    instructions: { paths: [['messages', 0]], says: 'Just the first message, as in OpenAI’s format.' },
    tools: { paths: [['tools']], says: 'As in OpenAI’s format.' },
    task: { paths: [['messages', 1]], says: 'A user message whose content is plain text.' },
    thinking: { paths: [], says: 'Not sent: a local model never sees its own thinking again.' },
    call: { paths: [['messages', 2, 'tool_calls']], says: 'As in OpenAI’s format, but the arguments are an object, and the call has no id.' },
    result: { paths: [['messages', 3]], says: 'A message with the role tool. With no id to go by, it names the tool.' },
    settings: { paths: [['think'], ['keep_alive'], ['truncate'], ['shift'], ['options']], says: 'The size of the window, which only this format can ask for, and an error in place of a silent cut.' }
  }
}
