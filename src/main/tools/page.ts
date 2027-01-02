import { stat } from 'node:fs/promises'
import { z } from 'zod'
import type { OpenedPage, PageClock } from '@shared/types'
import { displayPath, resolveInside } from './paths'
import { clip, ToolError, type Tool, type ToolContext, type ToolResult } from './types'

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
  /** The project's files it asked for, itself included. */
  files: string[]
  /** The pages that the window went on to from there, since a script may follow a link. Each with its share of the errors. */
  then: OpenedPage[]
  /**
   * What came of the script, if one was given: the value it returned, as text (undefined for none), whether it left steps to be done later, whether it added to the text of a field, and what became of a clock that it started in the page. Or the error that ended it, and whether the window was leaving the page by then. Or that it ended with its page, when the window had left that.
   * `inVain`: it sent a field keys that it had made itself, and those type nothing.
   */
  script?: { returned: string | undefined; late?: boolean; added?: boolean; inVain?: boolean; clock?: PageClock } | { failed: string; leaving?: boolean; inVain?: boolean } | { left: true }
  /** Where the script led, if anywhere: on to another page, or to the same one, loaded anew. */
  led?: 'on' | 'anew'
  /** The page the window ended on. */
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
      'JavaScript to run in the page once it has loaded, to use it as a user would: with userEvent, of Testing Library, which is there already, and clicks and types key by key. type adds to the text in a field, and clear empties it. Do not set the value of a field, since no user can. passTime is there, too: await passTime(60) has a minute go by in the page at once, to see what comes when a time is up. May use await, for up to 90 seconds, and return. ' +
        "Example: await userEvent.type(document.querySelector('#answer'), '12'); await userEvent.click(document.querySelector('#ok')); return document.querySelector('#message').textContent"
    )
})

/** The most lines of one kind in a report. */
const MOST = 10

/**
 * The most characters of a page's text in a report. When this was set, our
 * recorded lanes had opened a page 23 times, and 21 times it showed fewer than
 * 3,400. The other two were test pages. They filled the 40,000 and 60,000 that
 * were allowed then, and every later request carried them again
 * (book/what-fills-the-window.md).
 */
const MOST_SHOWN = 4000

export interface PageTool extends Tool<z.infer<typeof PageInput>> {
  schema: typeof PageInput
  run(input: z.infer<typeof PageInput>, ctx: Pick<ToolContext, 'cwd' | 'signal' | 'maxResultChars'>): Promise<ToolResult>
}

export function openPageTool(open: OpenPage): PageTool {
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
      const { then } = report
      return {
        content: describePage(shown, report, ctx.maxResultChars, input.script),
        display: {
          kind: 'page',
          path: shown,
          files: report.files,
          errors: report.errors.length + report.missing.length - then.reduce((sum, { errors }) => sum + errors, 0),
          scriptFailed: failedScript(report),
          ...(typedNothing(report) ? { typedNothing: true } : {}),
          ...(report.script && 'clock' in report.script && report.script.clock ? { clock: report.script.clock } : {}),
          wantsMore: report.outside.length > 0,
          ...(then.length ? { then } : {})
        }
      }
    }
  }
}

/**
 * Whether the script failed in the page that it used. It did not when a link
 * that it followed ended it, or left it to look for the next page in the old
 * one. A page that loads itself anew has lost what the script did in it.
 */
function failedScript({ script, led }: PageReport): boolean {
  if (!script || 'returned' in script) return false
  return 'left' in script ? led === 'anew' : !(script.leaving && led === 'on')
}

/** Whether that may be the script's own fault: the keys that it sent typed nothing, in this page or in any other. */
const typedNothing = (report: PageReport): boolean => failedScript(report) && 'inVain' in report.script! && report.script.inVain === true

export function describePage(page: string, report: PageReport, maxChars: number, code = ''): string {
  const { errors, missing, outside, messages, script } = report
  const problems = [...missing.map((file) => `Not found: ${file}`), ...errors]
  // Chromium's own words for this name neither the file nor the reason.
  const unbuilt = errors.some((error) => error.startsWith('Failed to load module script')) ? [report, ...report.then].flatMap(({ files }) => files).filter((file) => /\.(tsx?|mts|jsx|vue|svelte)$/i.test(file)) : []
  const parts = [
    `Opened ${page}. ${problems.length ? `${problems.length} ${problems.length === 1 ? 'error' : 'errors'}:\n${list(problems)}` : 'No errors.'}`,
    unbuilt.length
      ? `A browser cannot run ${unbuilt.join(' or ')} before it is built, so this page does not work when it is opened by itself. If you can build the project, open the page that the build writes. If you cannot, say in your answer that nobody has opened the page.`
      : '',
    outside.length ? `Not loaded, since this window reaches nothing outside the project, which may be behind an error above:\n${list(outside)}` : '',
    messages.length ? `Console:\n${list(messages)}` : '',
    script ? describeScript(script, report, code) : ''
  ].filter(Boolean)
  // A page can start well and do nothing with what a user does. Small models look at it, and call it done.
  const usable = /\[(?!link|picture)/.test(report.shown)
  const used = /userEvent|\.click\(|dispatchEvent|\.value\s*=[^=]|[sS]ubmit\(/.test(code)
  const ended = script && !('returned' in script)
  const next =
    usable && !used && !ended && !errors.length
      ? '\n\nThis opened the page and did not use it. To see whether it works, use it: in a script, type into its fields and press its buttons the way its user will, with userEvent.'
      : ''
  const head = `${parts.join('\n\n')}\n\n${report.at === page ? 'The page' : `The window went on to ${report.at}. It`} ${script ? 'now shows' : 'shows'}:\n`
  const room = Math.max(500, Math.min(MOST_SHOWN, maxChars - head.length - next.length - REST.length - 100))
  return head + clip(report.shown || '(nothing)', room) + (report.shown.length > room ? REST : '') + next
}

/** After a page that was cut. */
const REST = '\n\nThis page shows a lot, and only the start and the end of that are above. To see another part, have a script return the text of just that part.'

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

/** Qwen's script did that, found no answer in the field, and failed. Its page was fine (book/checking-the-work.md). */
const IN_VAIN = 'It made key events itself and sent them to a field. No browser types anything for those, in any page. To type, use await userEvent.type(field, text), which is there already.'

/** Three models looked at the first second of a round, and called the game done. One of them did not work after the last (book/checking-the-work.md). */
const CLOCK =
  'A clock still runs in the page. If it ends something, such as a round or a break, see that end, too: await passTime(90) has 90 seconds go by at once. Then use the page once more, as after any end.'

/** ornith was only told that the window "went on to addition.html?", and did not see what that means. */
const ANEW = 'A form does that when it is sent, unless its submit handler calls event.preventDefault().'

function describeScript(script: NonNullable<PageReport['script']>, { led, at, then }: PageReport, code: string): string {
  const use = then.some(({ path }) => path === at) ? ` To use ${at}, open it with OpenPage and a script of its own.` : ''
  if ('left' in script) {
    if (led === 'anew') return `The script ended early, because the page loaded itself anew. ${ANEW}`
    return `The script ended when the window went on to ${at}, so any steps after that did not run.${use}`
  }
  if ('failed' in script) {
    const why = [`The script failed: ${script.failed}`]
    if (script.inVain) why.push(IN_VAIN)
    if (/import statement|module specifier/.test(script.failed)) why.push('Take the import out: userEvent is there without one.')
    if (script.leaving && led === 'on') why.push(`By then the window was on its way to ${at}, and a script stays behind with the page it began in.${use}`)
    if (led === 'anew') why.push(`Then the page loaded itself anew. ${ANEW}`)
    return why.join('\n')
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
  if (script.inVain) said.push(IN_VAIN)
  // Of eight pages that Qwen wrote, one took a value set like that, and broke when it was typed.
  else if (/\.value\s*=[^=]/.test(code) && !code.includes('userEvent')) {
    said.push('It set the value of a field itself, which no user can do. Whether typing works is still open: use await userEvent.type(field, text), which is there already, and types key by key.')
  }
  if (led === 'anew') said.push(`Then the page loaded itself anew. ${ANEW}`)
  else if (script.clock === 'runs') said.push(CLOCK)
  return said.join('\n')
}

function list(lines: string[]): string {
  const more = lines.length - MOST
  return [...lines.slice(0, MOST).map((line) => `- ${line}`), ...(more > 0 ? [`- … and ${more} more`] : [])].join('\n')
}
