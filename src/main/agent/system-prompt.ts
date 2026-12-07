import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PermissionMode } from '@shared/types'

// The system prompt: the standing instructions sent with *every* request.
//
// A model has no memory between requests, so everything it should know about
// its situation — who it is, what the tools are for, where it is working, and
// the project's own rules (CLAUDE.md / AGENTS.md) — is re-sent each time. It
// is kept identical from request to request on purpose: providers cache a
// repeated prefix, so a stable prompt is billed at a fraction of the price
// after the first call. That is also why today's date is here and not the time.

export interface PromptContext {
  cwd: string
  platform: string
  date: string
  isGitRepo: boolean
  branch?: string
  permissionMode: PermissionMode
  /** Small context windows get a shorter prompt. */
  compact: boolean
}

const INSTRUCTION_FILES = ['CLAUDE.md', 'AGENTS.md']
const MAX_INSTRUCTIONS = 20_000

export function projectInstructions(cwd: string): { file: string; text: string } | null {
  for (const file of INSTRUCTION_FILES) {
    const path = join(cwd, file)
    if (existsSync(path)) {
      try {
        return { file, text: readFileSync(path, 'utf8').slice(0, MAX_INSTRUCTIONS) }
      } catch {
        /* unreadable: skip */
      }
    }
  }
  return null
}

export function buildSystemPrompt(ctx: PromptContext): string {
  const parts: string[] = []
  parts.push(
    'You are CTB Code, a coding agent working inside a desktop app. You help the user with software ' +
      'engineering tasks in their project: reading and explaining code, fixing bugs, adding features, running tests.'
  )

  parts.push(`# How you work
- You can only act through tools. To learn something about the project, call a tool; never guess file contents.
- Before changing a file, Read it. Prefer Edit for changes to existing files; use Write for new files.
- After changing code, check it when you can (run the tests or the build with Bash).
- Before a tool call, say in one short sentence what you are about to do.
- When the task is done, reply with a brief summary of what you changed, without calling a tool.
- If a tool call is denied, do not repeat it; adjust or ask the user.`)

  if (!ctx.compact) {
    parts.push(`# Tool tips
- Glob finds files by name, Grep searches their contents (regular expressions), Read shows a file with line numbers.
- Independent read-only calls (several Reads or Greps) can be made together in one turn.
- Use TodoWrite to plan work with three or more steps, and keep it updated.
- Bash runs each command in a fresh shell in the working directory. Do not start servers or interactive programs.
- Keep answers concise. Refer to code as path:line.`)
  }

  if (ctx.permissionMode === 'plan') {
    parts.push(`# Plan mode
Plan mode is on. Do not change anything: only use read-only tools (Read, Glob, Grep). When you understand the task, reply with a step-by-step plan and stop.`)
  }

  const env = [
    `- Working directory: ${ctx.cwd}`,
    `- Platform: ${ctx.platform}`,
    `- Today's date: ${ctx.date}`,
    `- Git repository: ${ctx.isGitRepo ? `yes${ctx.branch ? ` (branch ${ctx.branch})` : ''}` : 'no'}`
  ]
  parts.push(`# Environment\n${env.join('\n')}\nAll file paths are relative to the working directory, and tools cannot reach outside it.`)

  const instructions = projectInstructions(ctx.cwd)
  if (instructions) {
    parts.push(`# Project instructions (from ${instructions.file})\nFollow these; they override the defaults above.\n\n${instructions.text}`)
  }
  return parts.join('\n\n')
}
