import { spawn } from 'node:child_process'
import { z } from 'zod'
import { clip, type Tool } from './types'

// Bash: run a shell command in the working directory.
//
// This is the most powerful tool and the one the permission gate guards most
// closely: a command can do anything you can. Unlike Claude Code, which keeps
// one shell alive for the whole session (so `cd` and exported variables
// persist), each call here starts a fresh shell in the working directory —
// simpler to reason about, at the cost of re-running setup.

const DEFAULT_TIMEOUT = 120_000
const MAX_TIMEOUT = 600_000

const BashInput = z.object({
  command: z.string().describe('The command to run with bash -c, in the working directory.'),
  timeout: z.number().int().min(1000).max(MAX_TIMEOUT).optional().describe(`Milliseconds before the command is killed (default ${DEFAULT_TIMEOUT}).`),
  description: z.string().optional().describe('Five to ten words on what the command does, for the user.')
})

/** Kill the whole process group, so `npm test` does not leave children running. */
function killGroup(pid: number | undefined): void {
  if (!pid) return
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    /* already gone */
  }
  setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      /* already gone */
    }
  }, 2000).unref()
}

export const bashTool: Tool<z.infer<typeof BashInput>> = {
  name: 'Bash',
  kind: 'exec',
  description:
    'Run a shell command (bash -c) in the working directory and return its combined output and exit code. ' +
    'Use it for builds, tests, git, and package managers. Each call starts a fresh shell in the working directory. ' +
    'Prefer Read, Glob and Grep over cat, find and grep. Never run interactive commands; they will hang until the timeout.',
  schema: BashInput,
  summarize: (input) => input.description || input.command,
  permissionTarget: (input) => input.command,
  run(input, ctx) {
    return new Promise((resolvePromise) => {
      const started = Date.now()
      const timeout = Math.min(input.timeout ?? DEFAULT_TIMEOUT, MAX_TIMEOUT)
      const child = spawn('/bin/bash', ['-c', input.command], {
        cwd: ctx.cwd,
        env: ctx.env,
        detached: true, // its own process group, so we can kill the whole tree
        stdio: ['ignore', 'pipe', 'pipe']
      })
      let output = ''
      const keep = ctx.maxResultChars * 2
      const collect = (chunk: Buffer) => {
        output += chunk.toString('utf8')
        // Keep the first part and a rolling tail; the middle of a long log
        // rarely matters. The cut's note keeps count of what went.
        if (output.length > keep * 2) output = clip(output, keep)
      }
      child.stdout.on('data', collect)
      child.stderr.on('data', collect)

      let reason: 'timeout' | 'aborted' | null = null
      const timer = setTimeout(() => {
        reason = 'timeout'
        killGroup(child.pid)
      }, timeout)
      const onAbort = () => {
        reason = 'aborted'
        killGroup(child.pid)
      }
      ctx.signal.addEventListener('abort', onAbort, { once: true })

      const finish = (code: number | null, error?: Error) => {
        clearTimeout(timer)
        ctx.signal.removeEventListener('abort', onAbort)
        const durationMs = Date.now() - started
        let content = output.trimEnd() || '(no output)'
        if (error) content += `\n[failed to start: ${error.message}]`
        if (reason === 'timeout') content += `\n[killed after ${timeout} ms timeout]`
        if (reason === 'aborted') content += '\n[interrupted by the user]'
        if (code !== null && code !== 0) content += `\n[exit code ${code}]`
        resolvePromise({
          content: clip(content, ctx.maxResultChars),
          isError: Boolean(error) || reason !== null || (code !== null && code !== 0),
          display: { kind: 'command', exitCode: code, durationMs }
        })
      }
      child.on('error', (error) => finish(null, error))
      child.on('close', (code) => finish(code))
    })
  }
}

/**
 * Commands that only look at things, which the gate lets run without asking.
 * Anything with redirection, chaining or substitution is excluded: `cat a > b`
 * writes, and `ls; rm -rf x` does more than list.
 */
export function isReadOnlyCommand(command: string): boolean {
  const c = command.trim()
  if (/[;&|<>`]|\$\(/.test(c)) return false
  return /^(ls|pwd|cat|head|tail|wc|which|file|stat|tree|du|df|echo|date|whoami|uname|rg|grep|git (status|diff|log|show|branch|rev-parse|ls-files|blame))(\s|$)/.test(c) ||
    (/^find(\s|$)/.test(c) && !/\s-(delete|exec|execdir|ok|fprint)/.test(c))
}
