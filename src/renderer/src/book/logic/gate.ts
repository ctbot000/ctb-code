// The permission gate, question by question (Permissions). The answers come
// from CTB Code's own gate (src/main/agent/permissions.ts): this only says at
// which of its questions a call was decided.

import type { PermissionMode } from '@shared/types'
import { PermissionGate, type GateDecision } from '../../../../main/agent/permissions'
import type { Tool, ToolKind } from '../../../../main/tools/types'

/** The gate's questions, in its order. */
export const QUESTIONS = [
  'Is the tool read-only?',
  'Is the lane in “Bypass permissions”?',
  'Is it in “Plan mode”?',
  'Does an “always allow” rule match?',
  'Is it a read-only shell command?',
  '“Auto-accept edits”, and an edit, but not to git’s own files?',
  'None of these: ask you'
] as const

export interface Call {
  tool: string
  /** The command, or the file. */
  target: string
}

const KINDS: Record<string, ToolKind> = { Read: 'read', OpenPage: 'read', Edit: 'edit', Write: 'edit', Bash: 'exec', TodoWrite: 'meta' }

/** As much of a tool as the gate looks at. */
function toolFor({ tool }: Call): Tool<any> {
  const target = (input: Record<string, unknown>) => String(input['command'] ?? input['file_path'] ?? '')
  return { name: tool, kind: KINDS[tool]!, permissionTarget: target, summarize: target } as unknown as Tool<any>
}

export interface Verdict {
  /** The question that decided it, counted from 1. */
  question: number
  /** `ask`: the gate waits for you. */
  answer: 'allow' | 'deny' | 'ask'
  /** The gate's own words for why, or its question to you. */
  reason: string
  /** What the model is told, when it is denied. */
  message?: string
  /** The rule that "Always allow" would add. */
  rule?: string
}

const askedYou = Symbol('asked')

/** What the gate makes of a call in a mode, with these rules allowed before. */
export async function judge(call: Call, mode: PermissionMode, rules: readonly string[]): Promise<Verdict> {
  const gate = new PermissionGate(mode)
  for (const rule of rules) gate.rules.add(rule)
  const input = call.tool === 'Bash' ? { command: call.target } : { file_path: call.target }
  const prompt: { title?: string; rule?: string } = {}
  try {
    const decision = await gate.check(toolFor(call), input, ({ title, alwaysLabel }) => {
      Object.assign(prompt, { title, rule: alwaysLabel })
      return Promise.reject(askedYou)
    })
    return { question: questionOf(decision, call, mode), answer: decision.allow ? 'allow' : 'deny', reason: decision.reason, message: decision.message }
  } catch (error) {
    if (error !== askedYou) throw error
    return { question: 7, answer: 'ask', reason: prompt.title!, rule: prompt.rule }
  }
}

/** The gate says what decided, not at which question: a tool that only reads, or a command that does; a rule; or one of the modes. */
function questionOf({ by }: GateDecision, { tool }: Call, mode: PermissionMode): number {
  if (by === 'tool') return tool === 'Bash' ? 5 : 1
  if (by === 'rule') return 4
  return mode === 'bypassPermissions' ? 2 : mode === 'plan' ? 3 : 6
}
