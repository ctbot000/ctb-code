// What the loop says to a call, before anything runs (Tools): the arguments
// are read as JSON and checked against the tool's schema. The parsing and the
// words are CTB Code's own; the schema is made back from the JSON Schema that
// the model gets, and test/book-logic.test.ts holds its answers to the ones of
// the real tools.

import { z } from 'zod'
import { parseArguments } from '../../../../main/providers/text-tool-calls'
import { invalidCall, invalidInput } from '../../../../main/tools/types'
import type { OfferedTool } from '../data'

// zod makes code out of a schema where it can. The app's pages allow no such thing, so it need not try.
z.config({ jitless: true })

export type Checked =
  /** `left`: parameters the schema does not have. The tool never sees them. */
  | { fits: true; input: Record<string, unknown>; left: string[] }
  /** What the model is told. */
  | { fits: false; told: string }

export function checkCall(tool: OfferedTool, text: string): Checked {
  const read = parseArguments(text)
  if ('error' in read) return { fits: false, told: invalidCall(read.error) }
  const parsed = z.fromJSONSchema(open(tool.inputSchema) as Parameters<typeof z.fromJSONSchema>[0]).safeParse(read.input)
  if (!parsed.success) return { fits: false, told: invalidInput(tool.name, parsed.error) }
  const known = Object.entries(parsed.data as Record<string, unknown>).filter(([key]) => key in tool.inputSchema.properties)
  return { fits: true, input: Object.fromEntries(known), left: Object.keys(read.input).filter((key) => !(key in tool.inputSchema.properties)) }
}

/** The schema says that there is nothing else, for the model. The check itself leaves out what it does not know, and goes on. */
function open(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(open)
  if (!schema || typeof schema !== 'object') return schema
  return Object.fromEntries(Object.entries(schema).flatMap(([key, value]) => (key === 'additionalProperties' ? [] : [[key, open(value)]])))
}

/** A call to try for each tool: one that fits, and one with a value of the wrong kind. */
export const CALLS: Record<string, { fits: Record<string, unknown>; wrong: Record<string, unknown> }> = {
  Read: { fits: { file_path: 'src/app.ts', offset: 1, limit: 50 }, wrong: { limit: '50' } },
  Glob: { fits: { pattern: 'src/**/*.ts' }, wrong: { pattern: ['*.ts', '*.tsx'] } },
  Grep: { fits: { pattern: 'TODO|FIXME', output_mode: 'content' }, wrong: { output_mode: 'lines' } },
  Edit: { fits: { file_path: 'math.js', old_string: 'return a - b', new_string: 'return a + b' }, wrong: { replace_all: 'yes' } },
  Write: { fits: { file_path: 'notes.md', content: '# Notes\n' }, wrong: { content: ['# Notes'] } },
  Bash: { fits: { command: 'npm test', timeout: 60000 }, wrong: { timeout: 60 } },
  TodoWrite: { fits: { todos: [{ content: 'Add tests', status: 'pending' }] }, wrong: { todos: 'Add tests' } },
  OpenPage: { fits: { file_path: 'index.html', script: 'return document.title' }, wrong: { script: null } }
}

export type Trial = 'fits' | 'missing' | 'wrong' | 'invented' | 'cut'

/** The text of a call as a model might write it. */
export function trialOf(tool: OfferedTool, trial: Trial): string {
  const { fits, wrong } = CALLS[tool.name]!
  const missing = tool.inputSchema.required.at(tool.name === 'Edit' ? 1 : -1)!
  const input =
    trial === 'missing' ? Object.fromEntries(Object.entries(fits).filter(([key]) => key !== missing)) : trial === 'wrong' ? { ...fits, ...wrong } : trial === 'invented' ? { ...fits, encoding: 'utf8' } : fits
  const text = JSON.stringify(input, null, 1)
  return trial === 'cut' ? text.slice(0, Math.ceil(text.length * 0.7)) : text
}
