import { spawn } from 'node:child_process'
import { glob, stat } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { rgPath } from '@vscode/ripgrep'
import { z } from 'zod'
import { displayPath, resolveInside } from './paths'
import { clip, ToolError, type Tool } from './types'

// Glob finds files by name; Grep finds text inside them (with ripgrep, the
// same engine Claude Code bundles). Both are read-only, so the gate lets them
// run without asking and the loop runs several of them in parallel.

const SKIP_DIRS = ['node_modules', '.git', 'out', 'dist', 'build', '.next', '.venv', '__pycache__']

const GlobInput = z.object({
  pattern: z.string().describe('Glob pattern, e.g. "**/*.ts" or "src/**/test_*.py".'),
  path: z.string().optional().describe('Directory to search in (default: the working directory).')
})

export const globTool: Tool<z.infer<typeof GlobInput>> = {
  name: 'Glob',
  kind: 'read',
  description:
    'Find files by name pattern. Returns matching paths, most recently modified first. ' +
    `Skips ${SKIP_DIRS.join(', ')}. Use it to locate files before reading them.`,
  schema: GlobInput,
  summarize: (input) => input.pattern + (input.path ? ` in ${input.path}` : ''),
  async run(input, ctx) {
    const base = resolveInside(ctx.cwd, input.path ?? '.')
    const found: { path: string; mtime: number }[] = []
    for await (const entry of glob(input.pattern, {
      cwd: base,
      exclude: (name: string) => SKIP_DIRS.some((dir) => name === dir || name.endsWith('/' + dir) || name.split('/').includes(dir))
    })) {
      if (ctx.signal.aborted) break
      const absolute = resolve(base, entry)
      try {
        const info = await stat(absolute)
        if (info.isFile()) found.push({ path: displayPath(ctx.cwd, absolute), mtime: info.mtimeMs })
      } catch {
        /* vanished meanwhile */
      }
      if (found.length >= 2000) break
    }
    if (found.length === 0) return { content: `No files match ${input.pattern}.` }
    found.sort((a, b) => b.mtime - a.mtime)
    const shown = found.slice(0, 200).map((f) => f.path)
    const more = found.length > shown.length ? `\n(${found.length - shown.length} more not shown; narrow the pattern.)` : ''
    return { content: clip(shown.join('\n') + more, ctx.maxResultChars) }
  }
}

const GrepInput = z.object({
  pattern: z.string().describe('Regular expression to search for (ripgrep syntax), e.g. "function\\s+load" or "TODO|FIXME".'),
  path: z.string().optional().describe('File or directory to search (default: the working directory).'),
  glob: z.string().optional().describe('Only search files matching this glob, e.g. "*.ts".'),
  output_mode: z
    .enum(['files_with_matches', 'content', 'count'])
    .optional()
    .describe('files_with_matches (default) lists files; content shows matching lines (default with context); count counts per file.'),
  ignore_case: z.boolean().optional().describe('Case-insensitive search.'),
  context: z.number().int().min(0).max(20).optional().describe('Lines of context around each match (content mode).'),
  head_limit: z.number().int().min(1).optional().describe('Return at most this many lines (default 100).'),
  literal: z.boolean().optional().describe('Treat the pattern as plain text instead of a regular expression.')
})

interface RgResult {
  code: number | null
  stdout: string
  stderr: string
}

function runRipgrep(args: string[], cwd: string, signal: AbortSignal): Promise<RgResult> {
  return new Promise((resolvePromise) => {
    const child = spawn(rgPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], signal })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => {
      if (stdout.length < 2_000_000) stdout += d.toString('utf8')
    })
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')))
    child.on('error', (error) => resolvePromise({ code: 2, stdout, stderr: stderr + error.message }))
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }))
  })
}

/** The files of a project with `part` in their names, among those that Grep looks at, or all of those. None, if that takes too long. */
export async function filesNamed(cwd: string, part = ''): Promise<string[]> {
  const globs = SKIP_DIRS.map((dir) => `!${dir}`)
  // A glob for any name would let in what git ignores, and hidden folders, such as copies of the project in .claude/worktrees.
  if (part) globs.push(`*${part.replace(/[*?[\]{}\\]/g, '\\$&')}*`)
  const { code, stdout } = await runRipgrep(['--files', ...globs.flatMap((glob) => ['--glob', glob])], cwd, AbortSignal.timeout(5000))
  return code === 0 ? stdout.trimEnd().split('\n') : []
}

export const grepTool: Tool<z.infer<typeof GrepInput>> = {
  name: 'Grep',
  kind: 'read',
  description:
    'Search file contents with ripgrep. The pattern is a regular expression (use `a|b` for either, escape `(`); ' +
    'set literal for plain text. Respects .gitignore. Prefer this over Bash grep.',
  schema: GrepInput,
  summarize: (input) => `"${input.pattern}"` + (input.path ? ` in ${input.path}` : '') + (input.glob ? ` (${input.glob})` : ''),
  async run(input, ctx) {
    const target = resolveInside(ctx.cwd, input.path ?? '.')
    // Who asks for the lines around a match wants to see it.
    const mode = input.output_mode ?? (input.context ? 'content' : 'files_with_matches')
    const limit = input.head_limit ?? 100

    const build = (literal: boolean) => {
      const args = ['--color', 'never', '--no-heading', '--with-filename', '--max-columns', '400', '--max-columns-preview']
      if (mode === 'files_with_matches') args.push('--files-with-matches')
      else if (mode === 'count') args.push('--count')
      else {
        args.push('--line-number')
        if (input.context) args.push('--context', String(input.context))
      }
      if (input.ignore_case) args.push('--ignore-case')
      if (literal) args.push('--fixed-strings')
      for (const dir of SKIP_DIRS) args.push('--glob', `!${dir}`)
      if (input.glob) args.push('--glob', input.glob)
      // Pass a path relative to the working directory (or none) so ripgrep
      // prints relative paths, which are shorter and what the model expects.
      args.push('--regexp', input.pattern)
      const rel = relative(ctx.cwd, target)
      // The model wrote it, and `--pre=sh` would be an option: ripgrep would run
      // every file as a script. After `--` it is a path.
      if (rel) args.push('--', rel)
      return args
    }

    // Models write regex by habit, but sometimes mean literal text. Try the
    // pattern as a regex; fall back to literal text if it does not compile,
    // or if it has metacharacters and found nothing — and say so.
    let note = ''
    let result = await runRipgrep(build(Boolean(input.literal)), ctx.cwd, ctx.signal)
    if (!input.literal) {
      const invalid = result.code === 2 && /regex parse error|error parsing regex/i.test(result.stderr)
      const noMatchWithMeta = result.code === 1 && /[\\^$.|?*+()[\]{}]/.test(input.pattern)
      if (invalid || noMatchWithMeta) {
        const literal = await runRipgrep(build(true), ctx.cwd, ctx.signal)
        if (literal.code === 0 || invalid) {
          note = invalid
            ? `(The pattern is not a valid regular expression, so it was searched as literal text.)\n`
            : `(No regex matches; searching the pattern as literal text found these.)\n`
          result = literal
        }
      }
    }
    if (result.code === 2) throw new ToolError(`ripgrep failed: ${result.stderr.trim().slice(0, 500)}`)
    if (result.code === 1 || !result.stdout.trim()) return { content: `${note}No matches for ${input.pattern}.` }

    const lines = result.stdout.trimEnd().split('\n')
    const shown = lines.slice(0, limit)
    const more = lines.length > limit ? `\n(${lines.length - limit} more lines not shown; refine the search or raise head_limit.)` : ''
    return { content: clip(note + shown.join('\n') + more, ctx.maxResultChars) }
  }
}

const TodoInput = z.object({
  todos: z
    .array(
      z.object({
        content: z.string().describe('The task, in imperative form ("Add tests").'),
        status: z.enum(['pending', 'in_progress', 'completed']),
        activeForm: z.string().optional().describe('The task in present continuous form ("Adding tests").')
      })
    )
    .describe('The complete, updated list. Exactly one item should be in_progress while you work.')
})

export const todoTool: Tool<z.infer<typeof TodoInput>> = {
  name: 'TodoWrite',
  kind: 'meta',
  description:
    'Keep a short task list for multi-step work, shown to the user. Send the whole list each time. ' +
    'Use it for tasks with three or more steps; mark items completed as soon as they are done.',
  schema: TodoInput,
  summarize: (input) => `${input.todos.filter((t) => t.status === 'completed').length}/${input.todos.length} done`,
  async run(input, ctx) {
    ctx.setTodos(input.todos)
    return {
      content: 'Task list updated. Continue with the task in progress.',
      display: { kind: 'todos', todos: input.todos }
    }
  }
}
