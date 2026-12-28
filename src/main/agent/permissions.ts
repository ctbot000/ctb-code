import type { PermissionMode, PermissionPrompt, PermissionResponse } from '@shared/types'
import { isGitFile } from '../tools/git-files'
import { COMPOUND, isReadOnlyCommand } from '../tools/read-only'
import type { Tool } from '../tools/types'

// The permission gate: the program, not the model, decides what runs.
//
// The model can only *ask* for a tool call. Before anything executes, the
// gate goes through the same questions as Claude Code, in order:
//
//   1. Is the tool read-only?           -> allow (looking is harmless)
//   2. Bypass mode?                     -> allow everything
//   3. Plan mode?                       -> deny anything that changes things
//   4. Does an "always allow" rule match? -> allow
//   5. Is it a read-only shell command? -> allow (ls, git status, rg…)
//   6. Auto-accept edits, and an edit?  -> allow, but not to git's own files
//   7. Otherwise                        -> ask you, and wait
//
// A denial is not an error: the model gets a tool result saying it was
// denied (and why), and carries on with that knowledge.

export interface GateDecision {
  allow: boolean
  /** Which step decided: shown on the tool call and in the inspector. */
  reason: string
  by: 'tool' | 'mode' | 'rule' | 'user'
  /** For a denial, what the model is told. */
  message?: string
}

export type AskUser = (prompt: Omit<PermissionPrompt, 'requestId'>) => Promise<PermissionResponse>

/** An edit to one of git's own files. Neither "Auto-accept edits" nor a rule for all edits covers it. */
const editsGit = (tool: Tool<any>, input: Record<string, unknown>): boolean => tool.kind === 'edit' && isGitFile(tool.permissionTarget?.(input) ?? '')

export class PermissionGate {
  readonly rules = new Set<string>()

  constructor(public mode: PermissionMode) {}

  /** The rule an "always allow" choice would add for this call. */
  suggestRule(tool: Tool<any>, input: Record<string, unknown>): string {
    if (tool.name !== 'Bash') return editsGit(tool, input) ? `${tool.name}(${tool.permissionTarget!(input)})` : tool.name
    const command = String(input['command'] ?? '').trim()
    // A compound command is only ever approved exactly as written.
    if (COMPOUND.test(command)) return `Bash(${command})`
    const words = command.split(/\s+/)
    const second = words[1]
    const prefix = second && !/^[-./~$"']/.test(second) && !second.includes('/') ? `${words[0]} ${second}` : (words[0] ?? '')
    return `Bash(${prefix}:*)`
  }

  matches(rule: string, tool: Tool<any>, input: Record<string, unknown>): boolean {
    if (rule === tool.name) return !editsGit(tool, input)
    const m = /^(\w+)\((.*)\)$/.exec(rule)
    if (!m || m[1] !== tool.name) return false
    const target = tool.permissionTarget?.(input) ?? ''
    const pattern = m[2]!
    if (pattern.endsWith(':*')) {
      // Bash(npm test:*) must not approve `npm test && rm -rf ~`.
      if (COMPOUND.test(target)) return false
      const prefix = pattern.slice(0, -2)
      return target === prefix || target.startsWith(prefix + ' ')
    }
    return target === pattern
  }

  async check(tool: Tool<any>, input: Record<string, unknown>, ask: AskUser): Promise<GateDecision> {
    if (tool.kind === 'read' || tool.kind === 'meta') return { allow: true, reason: 'read-only tool', by: 'tool' }
    if (this.mode === 'bypassPermissions') return { allow: true, reason: 'bypass mode', by: 'mode' }
    if (this.mode === 'plan') {
      return {
        allow: false,
        reason: 'plan mode is read-only',
        by: 'mode',
        message:
          'Plan mode is on, so nothing may be changed yet. Finish looking around with read-only tools, ' +
          'then present your plan as text and wait for the user to approve it.'
      }
    }
    for (const rule of this.rules) {
      if (this.matches(rule, tool, input)) return { allow: true, reason: `rule ${rule}`, by: 'rule' }
    }
    if (tool.name === 'Bash' && isReadOnlyCommand(String(input['command'] ?? ''))) {
      return { allow: true, reason: 'read-only command', by: 'tool' }
    }
    if (this.mode === 'acceptEdits' && tool.kind === 'edit' && !editsGit(tool, input)) return { allow: true, reason: 'auto-accept edits', by: 'mode' }

    const rule = this.suggestRule(tool, input)
    const target = tool.permissionTarget?.(input) ?? tool.summarize(input)
    const answer = await ask({
      title: tool.kind === 'exec' ? `Run this command?` : `${tool.name} ${target}?${editsGit(tool, input) ? ' It can make git run a program.' : ''}`,
      detail: tool.kind === 'exec' ? target : undefined,
      alwaysLabel: rule
    })
    if (answer.decision === 'deny') {
      return {
        allow: false,
        reason: 'you denied',
        by: 'user',
        message: answer.message
          ? `The user denied this tool call and said: ${answer.message}`
          : 'The user denied this tool call. Do not retry it; ask what they would prefer if it matters.'
      }
    }
    if (answer.decision === 'allow_always') {
      this.rules.add(rule)
      return { allow: true, reason: `you approved, and added ${rule}`, by: 'user' }
    }
    return { allow: true, reason: 'you approved', by: 'user' }
  }
}
