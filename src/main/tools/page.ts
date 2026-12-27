import { stat } from 'node:fs/promises'
import { z } from 'zod'
import { displayPath, resolveInside } from './paths'
import { clip, ToolError, type Tool } from './types'

// OpenPage: open a page of the project and say what a user would see.
//
// Models write a page, test its parts, and call it done without ever having
// opened it (book/checking-the-work.md). This is the way to open it. The
// window itself is in ../open-page.ts, because it needs Electron. Here is what
// the model sees of it: errors first, and then the page as text, with the ids
// that a script needs to use it.

/** What came of opening a page. */
export interface PageReport {
  /** Uncaught errors and console errors, each with its place in the project. */
  errors: string[]
  /** Everything else the page wrote to the console, and its dialogs. */
  messages: string[]
  /** Files of the project it asked for and did not get. */
  missing: string[]
  /** Addresses outside the project, which it cannot reach. */
  outside: string[]
  /** The project's files it loaded, itself included. */
  files: string[]
  /** What came of the script, if one was given: the value it returned, as text (undefined for none), whether it left steps to be done later, and whether it added to the text of a field. Or the error that ended it. */
  script?: { returned: string | undefined; late?: boolean; added?: boolean } | { failed: string }
  /** The page the window ended on: the script may have followed a link. */
  at: string
  /** What it shows, as text. */
  shown: string
}

export type OpenPage = (root: string, page: string, options: { script?: string; signal: AbortSignal }) => Promise<PageReport>

const PageInput = z.object({
  file_path: z.string().describe('The HTML file to open, absolute or relative to the working directory.'),
  script: z
    .string()
    .optional()
    .describe(
      'JavaScript to run in the page once it has loaded, to use it as a user would: with userEvent, of Testing Library, which is there already, and clicks and types key by key. type adds to the text in a field, and clear empties it. Do not set the value of a field, since no user can. May use await, for up to 90 seconds, and return. ' +
        "Example: await userEvent.type(document.querySelector('#answer'), '12'); await userEvent.click(document.querySelector('#ok')); return document.querySelector('#message').textContent"
    )
})

/** The most lines of one kind in a report. */
const MOST = 10

export function openPageTool(open: OpenPage): Tool<z.infer<typeof PageInput>> {
  return {
    name: 'OpenPage',
    kind: 'read',
    description:
      'Open an HTML page of the project in a hidden browser window, and get its errors and what it shows. ' +
      'Do this with every page you wrote or changed before you call the work done: tests of its parts do not tell whether the page works. ' +
      'With script, use the page the way its user will. Every call opens it anew. The window reaches nothing outside the project.',
    schema: PageInput,
    summarize: (input) => input.file_path,
    async run(input, ctx) {
      const path = resolveInside(ctx.cwd, input.file_path)
      const shown = displayPath(ctx.cwd, path)
      if (!/\.html?$/i.test(path)) throw new ToolError(`${shown} is not an HTML page. Open the page that loads it.`)
      if (!(await stat(path).catch(() => null))?.isFile()) throw new ToolError(`${shown} does not exist. Use Glob to find files.`)
      const report = await open(ctx.cwd, shown, { script: input.script, signal: ctx.signal })
      return {
        content: describePage(shown, report, ctx.maxResultChars, input.script),
        display: {
          kind: 'page',
          path: shown,
          files: [...report.files, ...report.missing],
          errors: report.errors.length + report.missing.length,
          scriptFailed: Boolean(report.script && 'failed' in report.script),
          wantsMore: report.outside.length > 0
        }
      }
    }
  }
}

export function describePage(page: string, report: PageReport, maxChars: number, code = ''): string {
  const { errors, missing, outside, messages, script } = report
  const problems = [...missing.map((file) => `Not found: ${file}`), ...errors]
  // Chromium's own words for this name neither the file nor the reason.
  const unbuilt = errors.some((error) => error.startsWith('Failed to load module script')) ? report.files.filter((file) => /\.(tsx?|mts|jsx|vue|svelte)$/i.test(file)) : []
  const parts = [
    `Opened ${page}. ${problems.length ? `${problems.length} ${problems.length === 1 ? 'error' : 'errors'}:\n${list(problems)}` : 'No errors.'}`,
    unbuilt.length
      ? `A browser cannot run ${unbuilt.join(' or ')} before it is built, so this page does not work when it is opened by itself. If you can build the project, open the page that the build writes. If you cannot, say in your answer that nobody has opened the page.`
      : '',
    outside.length ? `Not loaded, since this window reaches nothing outside the project, which may be behind an error above:\n${list(outside)}` : '',
    messages.length ? `Console:\n${list(messages)}` : '',
    script ? describeScript(script, code) : ''
  ].filter(Boolean)
  // A page can start well and do nothing with what a user does. Small models look at it, and call it done.
  const usable = /\[(?!link|picture)/.test(report.shown)
  const used = /userEvent|\.click\(|dispatchEvent|\.value\s*=[^=]|[sS]ubmit\(/.test(code)
  const failed = script && 'failed' in script
  const next =
    usable && !used && !failed && !errors.length
      ? '\n\nThis opened the page and did not use it. To see whether it works, use it: in a script, type into its fields and press its buttons the way its user will, with userEvent.'
      : ''
  const head = `${parts.join('\n\n')}\n\n${report.at === page ? 'The page' : `The window went on to ${report.at}. It`} ${script ? 'now shows' : 'shows'}:\n`
  return head + clip(report.shown || '(nothing)', Math.max(500, maxChars - head.length - next.length - 100)) + next
}

/** A name, with whatever is called, looked up or read on it: el.card, $('#a').rows[0]. All of it, so nothing that it could go on from may stand before. */
const NAMED = String.raw`(?<![\w$.)\]/'"\`])[\w$]+(?:\([^()]*\)|\[[^[\]]*\]|\??\.[\w$]+)*`

/**
 * An error with the line it happened on. Told only its number, Qwen guessed what
 * stands there, and mended something else (book/checking-the-work.md). And
 * "Cannot read properties of null (reading 'hidden')" leaves open what was null.
 * The place says it: whatever stands before.
 */
export function quoteLine(error: string, line: string, number: number, column: number): string {
  // All of a file that was made small for the web is in one line.
  const from = line.length > 200 ? Math.max(0, column - 100) : 0
  const quoted = line.slice(from, from + 200).trim()
  if (!quoted) return error
  const [, does, nothing] = /Cannot (read|set) properties of (null|undefined)/.exec(error) ?? []
  // Chromium points to the = where something is set, and else to the property, or to the dot before it.
  const what = nothing && new RegExp(`(${NAMED})${does === 'set' ? '\\.[\\w$]+' : '\\.?'}\\s*$`).exec(line.slice(from, column))?.[1]
  return `${error}\n  ${number + 1}: ${quoted}${what ? `\n  Here ${what} is ${nothing}.` : ''}`
}

function describeScript(script: NonNullable<PageReport['script']>, code: string): string {
  if ('failed' in script) {
    const imports = /import statement|module specifier/.test(script.failed)
    return `The script failed: ${script.failed}${imports ? '\nTake the import out: userEvent is there without one.' : ''}`
  }
  const said = [script.returned === undefined ? 'The script returned nothing.' : `The script returned: ${clip(script.returned, 2000)}`]
  if (script.added) said.push('It typed into a field that held text already, and type adds to that text, as a user does. To replace it, clear the field first: await userEvent.clear(field).')
  // Shown that 32 °F made 20 °C, Qwen called the page done five times out of six. Asked to compare, once (book/checking-the-work.md).
  if (script.returned !== undefined && !script.late) said.push('Work out what each value should be, and compare.')
  if (script.late) said.push('It returned before it was done: some of its steps were in timers, or had no await. The page below is as they left it.')
  // Small models wrap the whole script in a listener that never runs, and take the silence for success.
  if (script.returned === undefined && /\bonload\b|['"`](load|DOMContentLoaded)['"`]/.test(code)) {
    said.push('It runs when the page has already loaded, so the part that waits for that event did not run. Take that listener out, and do its steps directly.')
  }
  const name = /^\s*(?:async\s+)?function\s+(\w+)/.exec(code)?.[1]
  if (name && code.match(new RegExp(`\\b${name}\\b`, 'g'))!.length === 1) said.push(`It defines ${name}, and never calls it, so nothing in it ran.`)
  // Of eight pages that Qwen wrote, one took a value set like that, and broke when it was typed.
  if (/\.value\s*=[^=]/.test(code) && !code.includes('userEvent')) {
    said.push('It set the value of a field itself, which no user can do. Whether typing works is still open: use await userEvent.type(field, text), which is there already, and types key by key.')
  }
  return said.join('\n')
}

function list(lines: string[]): string {
  const more = lines.length - MOST
  return [...lines.slice(0, MOST).map((line) => `- ${line}`), ...(more > 0 ? [`- … and ${more} more`] : [])].join('\n')
}
