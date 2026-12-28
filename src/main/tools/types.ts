import { z } from 'zod'
import type { ToolDisplay, TodoItem } from '@shared/types'
import type { ToolSpec } from '../providers/types'

// A tool is a function the model may ask the agent to run. The model only
// ever sees three things about it: the name, the description, and the JSON
// Schema of its input. Everything else here is for the agent: how risky the
// tool is (for the permission gate), how to label it in the UI, and the code.

/**
 * How a tool touches the world, which decides how the permission gate treats it:
 * - read: only looks (Read, Glob, Grep, OpenPage) — runs without asking, in parallel
 * - edit: changes files inside the workspace (Write, Edit)
 * - exec: runs arbitrary commands (Bash) — the riskiest
 * - meta: only changes the agent's own state (TodoWrite)
 */
export type ToolKind = 'read' | 'edit' | 'exec' | 'meta'

export interface ToolContext {
  /** The lane's working directory; file tools refuse paths outside it. */
  cwd: string
  signal: AbortSignal
  fileState: FileState
  /** Longest result the model gets back; longer output is cut in the middle. */
  maxResultChars: number
  /**
   * Most text one Read returns, in whole lines. In a small window it is less
   * than maxResultChars, so that several files fit at once; a read that
   * stops early says where to go on.
   */
  readChars: number
  /** Environment for commands, with API keys removed. */
  env: Record<string, string | undefined>
  setTodos(todos: TodoItem[]): void
}

export interface ToolResult {
  /** What the model sees. */
  content: string
  isError?: boolean
  /** What the UI shows (a diff, a file preview…). */
  display?: ToolDisplay
}

export interface Tool<I = Record<string, unknown>> {
  name: string
  kind: ToolKind
  description: string
  schema: z.ZodType<I>
  /** A short label for the transcript, e.g. "src/app.ts" for Read. */
  summarize(input: I): string
  /** What a permission rule matches against: the command for Bash, the path for edits. */
  permissionTarget?(input: I): string
  /** The inputs that hold a file's text. An old call can do without them: the file has it (trimFileWrites in loop.ts). */
  fileText?: ReadonlyArray<keyof I & string>
  run(input: I, ctx: ToolContext): Promise<ToolResult>
}

/** Thrown by a tool for a problem the model should hear about and fix. */
export class ToolError extends Error {}

/** Remembers when each file was last read or written by the agent. */
export class FileState {
  private readonly seen = new Map<string, number>()

  record(path: string, mtimeMs: number): void {
    this.seen.set(path, mtimeMs)
  }

  /** Whether the file was read before, and has not changed on disk since. */
  check(path: string, mtimeMs: number): 'ok' | 'never-read' | 'changed' {
    const known = this.seen.get(path)
    if (known === undefined) return 'never-read'
    return Math.abs(known - mtimeMs) < 1 ? 'ok' : 'changed'
  }

  /** All of it, to save with the conversation. */
  entries(): [path: string, mtimeMs: number][] {
    return [...this.seen]
  }
}

/** The tool a model means by a name, which it may have written in another case. */
export function findTool(tools: ReadonlyArray<Tool<any>>, name: string): Tool<any> | undefined {
  return tools.find((tool) => tool.name === name) ?? tools.find((tool) => tool.name.toLowerCase() === name.toLowerCase())
}

/** The JSON Schema the model is shown for a tool's input. */
export function toolSpec(tool: Tool<any>): ToolSpec {
  const schema = z.toJSONSchema(tool.schema) as Record<string, unknown>
  delete schema['$schema']
  return { name: tool.name, description: tool.description, inputSchema: schema as ToolSpec['inputSchema'] }
}

/** What the model is told when its arguments do not fit a tool's schema. */
export function invalidInput(tool: string, error: z.ZodError): string {
  const issues = error.issues.map((issue) => `${issue.path.join('.') || '(input)'}: ${issue.message}`).join('; ')
  return `Invalid input for ${tool}: ${issues}. Fix the arguments and call it again.`
}

/** What it is told when they are not JSON at all. */
export function invalidCall(problem: string): string {
  return `Invalid tool call: ${problem}. Send the call again with valid JSON arguments.`
}

export { clip } from '@shared/clip'
