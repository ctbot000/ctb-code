import { spawn } from 'node:child_process'
import { glob, stat } from 'node:fs/promises'
import { posix, relative, resolve } from 'node:path'
import { rgPath } from '@vscode/ripgrep'
import { z } from 'zod'
import { displayPath, resolveInside } from './paths'
import { clip, ToolError, type Tool, type ToolContext } from './types'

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

function runRipgrep(args: string[], cwd: string, signal: AbortSignal, most = 2_000_000): Promise<RgResult> {
  return new Promise((resolvePromise) => {
    const child = spawn(rgPath, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], signal })
    let stdout = ''
    let stderr = ''
    // Read as text, since a character may arrive in two parts.
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      if (stdout.length < most) stdout += text
    })
    child.stderr.setEncoding('utf8').on('data', (text: string) => (stderr += text))
    child.on('error', (error) => resolvePromise({ code: 2, stdout, stderr: stderr + error.message }))
    child.on('close', (code) => resolvePromise({ code, stdout, stderr }))
  })
}

const globs = (patterns: Iterable<string>): string[] => [...patterns].flatMap((pattern) => ['--glob', pattern])
/** Globs that only leave out, on top of what ripgrep leaves out by itself: hidden files, and those that git ignores. */
const SKIP = globs(SKIP_DIRS.map((dir) => `!${dir}`))

/** The files that ripgrep would search with these arguments. */
async function listFiles(args: string[], cwd: string, signal: AbortSignal): Promise<string[]> {
  const { code, stdout, stderr } = await runRipgrep(['--files', ...args], cwd, signal, Infinity)
  // One that it may not read is no reason to do without the others.
  if (code === 2 && (!stdout || signal.aborted)) throw new ToolError(`ripgrep failed: ${stderr.trim().slice(0, 500)}`)
  return stdout.split('\n').filter(Boolean)
}

/** The files of a project that Grep looks at. None, if that takes too long. */
export const projectFiles = (cwd: string): Promise<string[]> => listFiles(SKIP, cwd, AbortSignal.timeout(5000)).catch(() => [])

const escaped = (path: string): string => path.replace(/[\\*?[\]{}]/g, '\\$&')
/** The folders on the way to a file: src and src/js for src/js/game.js. */
const foldersOf = (file: string): string[] => [...file.matchAll(/\//g)].map(({ index }) => file.slice(0, index))

/**
 * The options for a search in the files that match a glob, or null where none
 * of those that Grep looks at do.
 *
 * To ripgrep, a glob that names files outweighs every reason to leave one out:
 * `**\/*` lets in .env, node_modules and the copies of the project in
 * .claude/worktrees. So what a glob lets in is left out again, by name, whole
 * folders at once.
 */
async function matching(glob: string, path: string, { cwd, signal }: ToolContext): Promise<string[] | null> {
  // One like this only leaves out.
  if (glob.startsWith('!')) return [...globs([glob]), ...SKIP]
  // The one way to a hidden file is to name it with its dot.
  const hidden = /(^|[/{,])\.[^./]/.test(glob) ? ['--hidden'] : []
  // A glob with folders in it counts from the working directory, or from the path that the model gave.
  const only = [...hidden, ...globs([glob, posix.join(escaped(path), glob)]), ...SKIP]
  const list = (options: string[]) => listFiles(path ? [...options, '--', path] : options, cwd, signal)
  const [usual, named] = await Promise.all([list([...hidden, ...SKIP]), list(only)])

  const files = new Set(usual)
  if (!named.some((file) => files.has(file))) return null
  const folders = new Set(usual.flatMap(foldersOf))
  const strays = named.filter((file) => !files.has(file)).map((file) => [...foldersOf(file), file].find((part) => !folders.has(part))!)
  return [...only, ...globs(new Set(strays.map((stray) => `!/${escaped(stray)}`)))]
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
    // Relative to the working directory (or none), so that ripgrep prints
    // relative paths, which are shorter and what the model expects.
    const path = relative(ctx.cwd, target)
    const nothing = {
      content:
        `There is no file to search${path && ` in ${path}`}${input.glob ? ` that matches the glob ${input.glob}` : ''}. ` +
        `Grep skips hidden files, what git ignores, and ${SKIP_DIRS.join(', ')}. To search one of those all the same, give it as the path.`
    }
    const which = input.glob ? await matching(input.glob, path, ctx) : SKIP
    if (!which) return nothing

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
      args.push(...which, '--regexp', input.pattern)
      // The model wrote it, and `--pre=sh` would be an option: ripgrep would run
      // every file as a script. After `--` it is a path.
      if (path) args.push('--', path)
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
    if (/^rg: No files were searched/m.test(result.stderr)) return nothing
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
