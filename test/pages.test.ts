import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WRAP_UP_LEFT } from '@shared/loop-limits'
import type { OpenedPage, PermissionMode } from '@shared/types'
import { Checks } from '../src/main/agent/checks'
import { AgentLoop } from '../src/main/agent/loop'
import { UnopenedPages } from '../src/main/agent/pages'
import { PermissionGate } from '../src/main/agent/permissions'
import { OpenAIProvider } from '../src/main/providers/openai'
import { TOOLS } from '../src/main/tools'
import { describePage, openPageTool, quoteLine, type PageReport } from '../src/main/tools/page'
import { recordingHost } from './helpers/loop-host'
import { startMockOpenAI, type MockAnswer, type MockServer } from './helpers/mock-openai'

// A page is opened before the work on it is called done: what counts as not
// opened, when the loop asks, and what the model is told about the page. The
// window itself needs Electron: e2e/app.spec.ts opens a real one.

const fine: PageReport = { errors: [], messages: [], missing: [], outside: [], files: ['game.html', 'game.js'], then: [], at: 'game.html', shown: 'Title: Game\n[button #ok "OK"]' }

const PAGE = '<!doctype html><p>hi</p>'

describe('the pages that nobody has opened', () => {
  let cwd: string
  let pages: UnopenedPages
  const write = (file: string, content = PAGE) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), content)
  }
  const wrote = (file: string, content?: string) => {
    write(file, content)
    return pages.after({}, { kind: 'diff', path: file, patch: '', added: 1, removed: 0 }, 0)
  }
  const opened = (path: string, files: string[], errors = 0, scriptFailed = false, wantsMore = false, then?: OpenedPage[]) =>
    pages.after({}, { kind: 'page', path, files, errors, scriptFailed, wantsMore, then }, 0)
  const ran = (command: string, started: number) => pages.after({ command }, { kind: 'command', exitCode: 0, durationMs: 1 }, started)

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'ctb-unopened-'))
    pages = new UnopenedPages(cwd)
  })
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))

  it('waits for each page that was written, and for no other file', async () => {
    expect(await wrote('a.html')).toEqual(['a.html'])
    expect(await wrote('a.js')).toEqual([])
    expect(await wrote('docs/b.HTM')).toEqual(['docs/b.HTM'])
    expect(await wrote('a.html')).toEqual([])
    expect(pages.names).toEqual(['docs/b.HTM', 'a.html'])
    await opened('a.html', ['a.html', 'a.js'])
    expect(pages.names).toEqual(['docs/b.HTM'])
  })

  it('does not wait for a template or a part of a page', async () => {
    expect(await wrote('app/user.component.html', '<h1>{{ name }}</h1>')).toEqual([])
    expect(await wrote('templates/list.html', '{% extends "base.html" %}')).toEqual([])
    expect(await wrote('app/user.component.html', '<body><h1>Hi</h1></body>')).toEqual(['app/user.component.html'])
  })

  it('waits for an opened page again when a file that it asked for changes', async () => {
    await wrote('a.html')
    await opened('a.html', ['a.html', 'a.js', 'gone.css'])
    expect(await wrote('other.js')).toEqual([])
    expect(await wrote('gone.css')).toEqual(['a.html'])
    expect(await wrote('a.js')).toEqual([])
    expect(pages.names).toEqual(['a.html'])
    // A turn that ran out of requests leaves it to the next one.
    pages.startTurn()
    expect(pages.names).toEqual(['a.html'])
  })

  it('sees the pages that a command wrote, moved or removed', async () => {
    write('old.html')
    const long = Date.now() + 60_000
    expect(await ran('cat old.html', long)).toEqual([])
    write('a.html')
    expect(await ran("cat > a.html <<'EOF'\n<p>hi</p>\nEOF", 0)).toEqual(['a.html'])
    await opened('a.html', ['a.html', 'a.js', 'gone.css'])
    write('a.js')
    expect(await ran('npm test', long)).toEqual([])
    expect(await ran("sed -i '' s/a/b/ *.js", 0)).toEqual(['a.html'])
    renameSync(join(cwd, 'a.html'), join(cwd, 'b.html'))
    expect(await ran(`mv ${cwd}/a.html "${cwd}/b.html"; ls ../c.html`, 0)).toEqual(['b.html'])
    expect(pages.names).toEqual(['b.html'])
    rmSync(join(cwd, 'b.html'))
    expect(await ran('rm b.html', 0)).toEqual([])
    expect(pages.names).toEqual([])
  })

  it('asks for a page once until it changes again, and only so often in a turn', async () => {
    await wrote('a.html')
    expect(pages.toAskFor()).toEqual(['a.html'])
    expect(pages.toAskFor()).toEqual([])
    for (const asked of [['a.html'], ['a.html'], []]) {
      await wrote('a.html')
      expect(pages.toAskFor()).toEqual(asked)
    }
    pages.startTurn()
    expect(pages.toAskFor()).toEqual(['a.html'])
    pages.startTurn()
    expect(pages.toAskFor()).toEqual([])
  })

  it('remembers what went wrong when a page was last opened, for as long as it is news', async () => {
    write('a.html')
    await opened('a.html', ['a.html', 'a.js'], 1)
    await opened('b.html', ['b.html'], 0, true)
    expect(pages.faults).toEqual(['When the model last opened a.html, it had 1 error, so it may not work.', 'When the model last opened b.html, its script failed, so it may not work.'])
    // Mended, perhaps: nobody has opened it since, and that is what the user hears.
    await wrote('a.js')
    expect([pages.faults.length, pages.names]).toEqual([1, ['a.html']])
    await opened('a.html', ['a.html', 'a.js'], 2, true)
    expect(pages.faults).toContain('When the model last opened a.html, it had 2 errors and its script failed, so it may not work.')
    await opened('a.html', ['a.html', 'a.js'])
    expect(pages.faults).toHaveLength(1)
    pages.startTurn()
    expect(pages.faults).toEqual([])
    // A page may need a library from the internet, which its window does not reach.
    await opened('a.html', ['a.html'], 1, false, true)
    expect(pages.faults).toEqual(['When the model last opened a.html, it had 1 error, perhaps only because its window cannot load what is outside the project.'])
  })

  it('does not blame a page for keys that type nothing, in any page', async () => {
    const failed = (errors: number) => pages.after({}, { kind: 'page', path: 'a.html', files: ['a.html'], errors, scriptFailed: true, typedNothing: true, wantsMore: false }, 0)
    await failed(0)
    const why = 'its script failed, perhaps only because the script made key events itself, which type nothing.'
    expect(pages.faults).toEqual([`When the model last opened a.html, ${why}`])
    // Nobody knows yet whether the page works, so it is to be opened again.
    expect(pages.failed).toEqual(['a.html'])
    expect(pages.whatFailed(pages.failed)).toBe(`When you last opened a.html, ${why}`)
    await failed(1)
    expect(pages.faults).toEqual(['When the model last opened a.html, it had 1 error and its script failed, so it may not work.'])
  })

  it('knows when the model has seen a clock begin, and not its end', async () => {
    const used = (clock?: 'runs' | 'passed', errors = 0) => pages.after({}, { kind: 'page', path: 'game.html', files: ['game.html', 'game.js'], errors, scriptFailed: false, clock, wantsMore: false }, 0)
    await used()
    expect(pages.unseenEnds).toEqual([])
    await used('runs')
    expect(pages.unseenEnds).toEqual(['game.html'])
    // Looking at something else in the page does not show the end.
    await used()
    expect(pages.unseenEnds).toEqual(['game.html'])
    // That it has errors, or has changed since, is worse, and is said instead.
    await used(undefined, 1)
    expect(pages.unseenEnds).toEqual([])
    await used()
    await wrote('game.js')
    expect([pages.names, pages.unseenEnds]).toEqual([['game.html'], []])
    await used('passed')
    expect(pages.unseenEnds).toEqual([])
    // Once seen, it may run again, until the page changes.
    await used('runs')
    expect(pages.unseenEnds).toEqual([])
    await wrote('game.js')
    await used('runs')
    expect(pages.unseenEnds).toEqual(['game.html'])
    // Nor does a change show it.
    await wrote('game.js')
    await used()
    expect(pages.unseenEnds).toEqual(['game.html'])
    pages.startTurn()
    expect(pages.unseenEnds).toEqual([])
  })

  it('looks for the end of a clock in the page that has it, for as long as there is one', async () => {
    write('home.html')
    const then = [{ path: 'game.html', files: ['game.html'], errors: 0 }]
    await pages.after({}, { kind: 'page', path: 'home.html', files: ['home.html'], errors: 0, scriptFailed: false, clock: 'runs', wantsMore: false, then }, 0)
    expect(pages.unseenEnds).toEqual(['home.html'])
    rmSync(join(cwd, 'home.html'))
    await ran('rm home.html', 0)
    expect(pages.unseenEnds).toEqual([])
  })

  it('has the user hear of it when the turn is over', async () => {
    const checks = new Checks(cwd)
    await checks.after({}, { content: '', display: { kind: 'page', path: 'game.html', files: ['game.html'], errors: 0, scriptFailed: false, clock: 'runs', wantsMore: false } }, 0)
    expect(checks.warnings({ open: true, run: true })).toEqual(['A clock was still running in game.html when the model last used it. Nobody has seen what comes when the time is up.'])
  })

  it('has seen the page that a link led to, too, and keeps the two apart', async () => {
    await wrote('home.html')
    await wrote('game.html')
    await opened('home.html', ['home.html', 'home.js'], 0, false, false, [{ path: 'game.html', files: ['game.html', 'game.js'], errors: 0 }])
    expect([pages.names, pages.faults]).toEqual([[], []])
    // Each answers for its own files. Those of the game used to count for the page with the link, too.
    expect(await wrote('game.js')).toEqual(['game.html'])
    await opened('home.html', ['home.html', 'home.js'], 0, false, false, [{ path: 'game.html', files: ['game.html', 'game.js'], errors: 2 }])
    expect(pages.failed).toEqual(['game.html'])
    expect(pages.faults).toEqual(['When the model last opened game.html, it had 2 errors, so it may not work.'])
  })
})

describe('the loop asks for the page to be opened', () => {
  let mock: MockServer
  let dir: string
  let answers: MockAnswer[] = []
  let first = 0
  let opened: { page: string; script?: string }[] = []
  let report: PageReport = fine

  const write = (file: string, content = PAGE): MockAnswer => ({ text: 'Writing.', call: { name: 'Write', args: { file_path: file, content } } })
  const open = (script?: string): MockAnswer => ({ text: 'Opening.', call: { name: 'OpenPage', args: { file_path: 'game.html', ...(script ? { script } : {}) } } })
  const done: MockAnswer = { text: 'It is done and works.' }
  const read: MockAnswer = { text: 'Reading.', call: { name: 'Glob', args: { pattern: '*' } } }

  beforeAll(async () => {
    mock = await startMockOpenAI((_, n) => answers[n - first - 1] ?? done, 1)
  })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ctb-pages-'))
    opened = []
    report = fine
  })
  afterAll(() => mock.close())

  async function turn(script: MockAnswer[], { maxSteps = 20, tool = true, mode = 'acceptEdits' as PermissionMode } = {}) {
    answers = script
    first = mock.requests.length
    const { host, notices } = recordingHost()
    const page = openPageTool(async (_root, name, { script: use }) => {
      opened.push({ page: name, script: use })
      return report
    })
    const loop = new AgentLoop(
      {
        provider: new OpenAIProvider('mock-model', { baseURL: mock.url, apiKey: '', flavor: 'generic' }),
        tools: tool ? [...TOOLS, page] : TOOLS,
        cwd: dir,
        system: () => 'You are a test agent.',
        gate: new PermissionGate(mode),
        maxSteps,
        maxTokens: 1000,
        contextWindow: 32768,
        env: process.env,
        canTrimHistory: true
      },
      host
    )
    const stats = await loop.runTurn('Make a game.', new AbortController().signal)
    rmSync(dir, { recursive: true, force: true })
    const sent = mock.requests.slice(first).map((request) => JSON.stringify(request['messages']))
    return { stats, sent, last: sent.at(-1)!, asks: notices().filter((n) => n.includes('called its work done')), notices: notices() }
  }

  it('when it is written, and once more before the turn ends', async () => {
    const { sent, asks, stats } = await turn([write('game.html'), done, open('go()'), done])
    expect(sent[1]).toContain('Created game.html (1 lines).\\n\\n[CTB Code: Nobody has opened game.html since this change.')
    expect(sent[1]).not.toContain('You have not opened')
    expect(sent[2]).toContain('[CTB Code: You have not opened game.html since you last changed it.')
    expect(asks).toEqual(['The model called its work done, but nobody has opened game.html since the last change: asked it to see to that first.'])
    expect(opened).toEqual([{ page: 'game.html', script: 'go()' }])
    expect(stats.steps).toBe(4)
    expect(stats.stopReason).toBe('stop')
  })

  it('and takes no for an answer', async () => {
    const { asks, stats } = await turn([write('game.html'), done, { text: 'It needs a server.' }])
    expect(asks).toHaveLength(1)
    expect(stats.steps).toBe(3)
  })

  it('again after a change, to the page or to a file that it loaded', async () => {
    const { asks, stats, sent } = await turn([write('game.html'), open(), write('game.js', 'go()'), done, open(), done])
    expect(sent[3]).toContain('Created game.js (1 lines).\\n\\n[CTB Code: Nobody has opened game.html since this change.')
    expect(asks).toHaveLength(1)
    expect(opened).toHaveLength(2)
    expect(stats.steps).toBe(6)
  })

  it('after a command that changed it, even one that failed', async () => {
    const run: MockAnswer = { text: 'Writing.', call: { name: 'Bash', args: { command: `echo '${PAGE}' > game.html; exit 1` } } }
    const { sent, asks } = await turn([run, done, open(), done], { mode: 'bypassPermissions' })
    expect(sent[1]).toContain('[exit code 1]\\n\\n[CTB Code: Nobody has opened game.html since this change.')
    expect(asks).toHaveLength(1)
  })

  it('but not when it was opened, when no page changed, or when there is no way to open it', async () => {
    expect((await turn([write('game.html'), open(), done])).asks).toEqual([])
    dir = mkdtempSync(join(tmpdir(), 'ctb-pages-'))
    expect((await turn([write('game.js', 'go()'), done])).asks).toEqual([])
    dir = mkdtempSync(join(tmpdir(), 'ctb-pages-'))
    expect((await turn([write('game.html'), done], { tool: false })).asks).toEqual([])
  })

  it('and not when only the request for the summary is left', async () => {
    const { asks, stats, last } = await turn([write('game.html'), read, read, done], { maxSteps: 5 })
    expect(asks).toEqual([])
    expect(stats.steps).toBe(4)
    expect(last).not.toContain('You have not opened')
  })

  it('and tells the user when the page still had a fault, whatever the model says', async () => {
    report = { ...fine, script: { failed: 'Uncaught Error: the score is still 0' } }
    const { notices, asks, sent, stats } = await turn([write('game.html'), open('play()'), done])
    expect(notices).toContain('When the model last opened game.html, its script failed, so it may not work.')
    // Once it is asked to mend it. After that, its word stands.
    expect(sent[3]).toContain('[CTB Code: When you last opened game.html, its script failed. Fix that before you call the work done, and open it again with OpenPage')
    expect(asks).toEqual(['The model called its work done, but game.html failed when last opened: asked it to see to that first.'])
    expect(stats.steps).toBe(4)
    dir = mkdtempSync(join(tmpdir(), 'ctb-pages-'))
    report = fine
    const works = await turn([write('game.html'), open('play()'), done])
    expect(works.notices.join()).not.toContain('may not work')
    expect(works.stats.steps).toBe(3)
  })

  it('does not blame a page for a link that led on, and ended the script', async () => {
    rmSync(dir, { recursive: true, force: true })
    const alarm = 'When the model last opened game.html, its script failed, so it may not work.'
    const after = async (change: Partial<PageReport>) => {
      dir = mkdtempSync(join(tmpdir(), 'ctb-pages-'))
      report = { ...fine, ...change }
      return (await turn([write('game.html'), open('next.click()'), done])).notices
    }
    const on: Partial<PageReport> = { led: 'on', at: 'end.html', then: [{ path: 'end.html', files: ['end.html'], errors: 0 }] }
    expect(await after({ ...on, script: { left: true } })).toEqual([])
    // The old page lives on for a moment, and the script looks for the new one in it.
    expect(await after({ ...on, script: { failed: '#a is not in the page.', leaving: true } })).toEqual([])
    // Here it failed first.
    expect(await after({ ...on, script: { failed: 'The score is 0.', leaving: false } })).toContain(alarm)
    // A page that loads itself anew has lost what the script did.
    expect(await after({ led: 'anew', script: { left: true } })).toContain(alarm)
    expect(await after({ led: 'anew', script: { failed: 'It says nothing.', leaving: true } })).toContain(alarm)
  })

  it('names a page that failed, too, when few requests are left', async () => {
    report = { ...fine, errors: ['Uncaught TypeError: el.guide is undefined'] }
    const { sent, notices, last } = await turn([write('game.html'), open(), read, read, read, read, read], { maxSteps: WRAP_UP_LEFT + 2 })
    expect(sent[2]).toContain('When you last opened game.html, it had 1 error. Before anything else that is left, fix game.html, and open it again to see that it works. Then end with a short summary')
    expect(notices).toContain(`${WRAP_UP_LEFT} requests left in this turn: asked the model to mend game.html, fix what does not work and sum up.`)
    expect(last).toContain('Say, too, that game.html failed when last opened.')
  })

  it('does not blame a page for what its window cannot load', async () => {
    report = { ...fine, errors: ['Uncaught ReferenceError: Chart is not defined'], outside: ['https://cdn.example.com/chart.js'] }
    const { asks, notices } = await turn([write('game.html'), open(), done])
    expect(asks).toEqual([])
    expect(notices.join()).toContain('perhaps only because its window cannot load what is outside the project')
  })

  it('names the page when few requests are left', async () => {
    const maxSteps = WRAP_UP_LEFT + 2
    const { sent, notices } = await turn([write('game.html'), read, read, open(), done], { maxSteps })
    expect(sent[2]).toContain(`${WRAP_UP_LEFT} model requests are left in this turn`)
    expect(sent[2]).toContain('Nobody has opened game.html since the last change, so nobody knows whether it works. Before anything else that is left, open game.html now with OpenPage')
    expect(notices).toContain(`${WRAP_UP_LEFT} requests left in this turn: asked the model to open game.html, fix what does not work and sum up.`)
  })
})

describe('what the model is told about a page', () => {
  it('starts with the errors, and asks for no more when there are any', () => {
    const text = describePage('game.html', { ...fine, missing: ['js/gone.js'], errors: ['Uncaught TypeError: x is null (game.js:3 in start)'] }, 5000)
    expect(text).toBe(
      'Opened game.html. 2 errors:\n- Not found: js/gone.js\n- Uncaught TypeError: x is null (game.js:3 in start)\n\nThe page shows:\nTitle: Game\n[button #ok "OK"]'
    )
  })

  it('asks to use the page, when there is something to use and nobody did', () => {
    const ask = 'This opened the page and did not use it. To see whether it works, use it: in a script, type into its fields and press its buttons the way its user will, with userEvent.'
    const looked = { ...fine, script: { returned: '0' } }
    const text = (report: typeof fine, code?: string) => describePage('game.html', report, 5000, code)
    expect(text(fine)).toMatch(/^Opened game\.html\. No errors\.\n\nThe page shows:\n/)
    expect(text(fine).endsWith(`\n\n${ask}`)).toBe(true)
    // A missing stylesheet keeps nobody from using a page. An error at its start does.
    expect(text({ ...fine, missing: ['game.css'] })).toContain(ask)
    expect(text({ ...fine, errors: ['Uncaught TypeError'] })).not.toContain(ask)
    expect(text(looked, "return document.querySelector('#score').textContent")).toContain(ask)
    for (const code of ["await userEvent.type('#a', '5')", "ok.click(); return say.textContent", "field.value = '5'", 'form.requestSubmit()']) expect(text(looked, code)).not.toContain(ask)
    expect(text({ ...fine, script: { failed: 'It did not finish.' } }, 'await forever')).not.toContain(ask)
    expect(describePage('about.html', { ...fine, at: 'about.html', shown: 'Title: About\n[link "Home" to index.html]' }, 5000)).not.toContain(ask)
  })

  it('says what a script came to, and where it led', () => {
    expect(describePage('game.html', { ...fine, script: { returned: '3' } }, 5000)).toContain('The script returned: 3\nWork out what each value should be, and compare.\n\nThe page now shows:\n')
    expect(describePage('game.html', { ...fine, script: { failed: 'It did not finish.' }, at: 'end.html' }, 5000)).toContain('The script failed: It did not finish.\n\nThe window went on to end.html. It now shows:\n')
  })

  it('says so when a link ended the script, or the page loaded itself anew', () => {
    const ended = 'The script ended when the window went on to end.html, so any steps after that did not run.'
    const text = (report: Partial<PageReport>) => describePage('game.html', { ...fine, script: { left: true }, ...report }, 5000)
    const on: Partial<PageReport> = { led: 'on', at: 'end.html', then: [{ path: 'end.html', files: ['end.html'], errors: 0 }] }
    const use = 'To use end.html, open it with OpenPage and a script of its own.\n\nThe window went on to end.html. It now shows:\n'
    expect(text(on)).toContain(`No errors.\n\n${ended} ${use}`)
    expect(text(on)).not.toContain('This opened the page and did not use it')
    expect(text({ ...on, script: { failed: '#a is not in the page.', leaving: true } })).toContain(`The script failed: #a is not in the page.\nBy then the window was on its way to end.html, and a script stays behind with the page it began in. ${use}`)
    // There is no such page to open.
    expect(text({ at: 'end.html', missing: ['end.html'] })).toContain(`1 error:\n- Not found: end.html\n\n${ended}\n\n`)
    const form = 'A form does that when it is sent, unless its submit handler calls event.preventDefault().'
    expect(text({ led: 'anew' })).toContain(`The script ended early, because the page loaded itself anew. ${form}\n\nThe page now shows:\n`)
    for (const [script, said] of [[{ returned: undefined }, 'returned nothing.'], [{ failed: 'It says nothing.', leaving: true }, 'failed: It says nothing.']] as const) {
      expect(text({ led: 'anew', script })).toContain(`The script ${said}\nThen the page loaded itself anew. ${form}\n\nThe page now shows:\n`)
    }
  })

  it('says so when a script did nothing, or not all of it', () => {
    const report = { ...fine, script: { returned: undefined } }
    expect(describePage('game.html', report, 5000, "document.querySelector('#ok').click()")).toContain('The script returned nothing.\n\nThe page now shows:')
    for (const code of ["window.addEventListener('load', () => go())", 'document.addEventListener("DOMContentLoaded", go)', 'window.onload = go']) {
      expect(describePage('game.html', report, 5000, code)).toContain('The script returned nothing.\nIt runs when the page has already loaded, so the part that waits for that event did not run.')
    }
    const never = 'It defines run, and never calls it, so nothing in it ran.'
    expect(describePage('game.html', report, 5000, 'function run() {\n  return document.title\n}')).toContain(`The script returned nothing.\n${never}`)
    for (const code of ['async function run() {}\nrun()', 'function run() { return 1 }\nreturn run()']) expect(describePage('game.html', report, 5000, code)).not.toContain(never)
    const failed = "Uncaught SyntaxError: Cannot use import statement outside a module"
    expect(describePage('game.html', { ...fine, script: { failed } }, 5000)).toContain(`The script failed: ${failed}\nTake the import out: userEvent is there without one.\n`)
    expect(describePage('game.html', { ...fine, script: { returned: '2', late: true } }, 5000)).toContain('It returned before it was done: some of its steps were in timers, or had no await.')
    const runs = 'A clock still runs in the page.'
    expect(describePage('game.html', { ...fine, script: { returned: '90초', clock: 'runs' } }, 5000)).toContain(`The script returned: 90초\nWork out what each value should be, and compare.\n${runs}`)
    expect(describePage('game.html', { ...fine, script: { returned: '90초', clock: 'runs' }, led: 'anew' }, 5000)).not.toContain(runs)
    expect(describePage('game.html', { ...fine, script: { returned: '0초', clock: 'passed' } }, 5000)).not.toContain(runs)
    expect(describePage('game.html', { ...fine, script: { returned: '4314.78', late: false, added: true } }, 5000)).toContain('The script returned: 4314.78\nIt typed into a field that held text already')
  })

  it('says so when a script did what no user can', () => {
    const report = { ...fine, script: { returned: '212' } }
    const remark = 'It set the value of a field itself, which no user can do.'
    expect(describePage('game.html', report, 5000, "field.value = '100'; field.dispatchEvent(new Event('input')); return other.value")).toContain(`compare.\n${remark}`)
    for (const code of ["await userEvent.type(field, '100'); return other.value", "return other.value === '212'"]) expect(describePage('game.html', report, 5000, code)).not.toContain(remark)
  })

  it('says so when the keys that a script sent typed nothing', () => {
    const remark = 'It made key events itself and sent them to a field. No browser types anything for those, in any page. To type, use await userEvent.type(field, text), which is there already.'
    const failed = "Uncaught TypeError: Cannot read properties of null (reading 'textContent')"
    expect(describePage('game.html', { ...fine, script: { failed, inVain: true } }, 5000)).toContain(`The script failed: ${failed}\n${remark}\n\nThe page now shows:\n`)
    // It had emptied the field first. One remark on how to type is enough.
    const code = "field.value = ''; field.dispatchEvent(new KeyboardEvent('keydown', { key: '5' })); return say.textContent"
    const returned = describePage('game.html', { ...fine, script: { returned: 'Write an answer.', inVain: true } }, 5000, code)
    expect(returned).toContain(`compare.\n${remark}\n\nThe page now shows:\n`)
  })

  it('shows the start and the end of a page that shows a lot, and how to see the rest', () => {
    const tests = Array.from({ length: 3000 }, (_, i) => `✓ test ${i + 1}`)
    const text = (count: number) => describePage('game.html', { ...fine, shown: [...tests.slice(0, count), 'All passed.'].join('\n') }, 60_000)
    expect(text(3000)).toMatch(/^Opened game\.html\. No errors\.\n\nThe page shows:\n✓ test 1\n✓ test 2\n[\s\S]*\[\d+ characters omitted to save context\][\s\S]*\n✓ test 3000\nAll passed\.\n\nThis page shows a lot, and only the start and the end of that are above\./)
    expect(text(3000).length).toBeLessThan(4300)
    // One with 3,500 characters, as our longest game pages have, is shown whole.
    expect(text(300)).toMatch(/\n✓ test 150\n[\s\S]*\nAll passed\.$/)
  })

  it('says so when the page has to be built first', () => {
    const errors = ['Failed to load module script: Expected a JavaScript-or-Wasm module script but the server responded with a MIME type of "text/plain".']
    const text = describePage('index.html', { ...fine, errors, files: ['index.html', 'src/main.tsx'] }, 5000)
    expect(text).toContain('A browser cannot run src/main.tsx before it is built, so this page does not work when it is opened by itself.')
    expect(describePage('index.html', { ...fine, errors, files: ['index.html', 'src/main.js'] }, 5000)).not.toContain('before it is built')
  })

  it('says what could not be loaded from outside the project, and keeps to its room', () => {
    const text = describePage('game.html', { ...fine, outside: ['https://cdn.example/a.js'], shown: 'word '.repeat(5000), errors: Array.from({ length: 30 }, (_, i) => `error ${i}`) }, 4000)
    expect(text).toContain('this window reaches nothing outside the project, which may be behind an error above:\n- https://cdn.example/a.js')
    expect(text).toContain('30 errors:')
    expect(text).toContain('- … and 20 more')
    expect(text.length).toBeLessThanOrEqual(4000)
  })
})

describe('an error with its line', () => {
  const NULL = "Uncaught TypeError: Cannot read properties of null (reading 'x')"
  const quote = (line: string, before: string, error = NULL) => quoteLine(error, line, 11, line.indexOf(before) + before.length).replace(`${error}\n  12: `, '')

  it('says what was null', () => {
    expect(quoteLine(NULL, "    el.card.querySelector('form').hidden = false;", 185, 12)).toBe(`${NULL}\n  186: el.card.querySelector('form').hidden = false;\n  Here el.card is null.`)
    // After a call, Chromium points to the dot.
    expect(quote("  document.querySelector('#gone').focus()", "'#gone')")).toBe("document.querySelector('#gone').focus()\n  Here document.querySelector('#gone') is null.")
    expect(quote("go(q.w['k'])", 'q.w')).toBe("go(q.w['k'])\n  Here q.w is null.")
    expect(quote('if (a && rows[i - 1].cells(0).x) go()', 'cells(0).')).toMatch(/\n  Here rows\[i - 1\]\.cells\(0\) is null\.$/)
    expect(quote('a = b?.c.x', 'c.', NULL.replace('null', 'undefined'))).toMatch(/\n  Here b\?\.c is undefined\.$/)
    expect(quote("$('#gone').style.x = 1", 'x ', "Uncaught TypeError: Cannot set properties of null (setting 'x')")).toMatch(/\n  Here \$\('#gone'\)\.style is null\.$/)
  })
  it('says no more than the line where that is not plain', () => {
    expect(quote("const [, a] = text.match(/\\d+/)", '= ')).toBe("const [, a] = text.match(/\\d+/)")
    expect(quote("a = /x/.exec('y')[1]", "exec('y')")).toBe("a = /x/.exec('y')[1]")
    expect(quote("[...a].at(3).x", 'at(3)')).toBe("[...a].at(3).x")
    expect(quote('go((a || b).x)', '(a || b).')).toBe('go((a || b).x)')
    expect(quote("throw new Error('no x')", 'throw ', 'Uncaught Error: no x')).toBe("throw new Error('no x')")
    expect(quoteLine(NULL, '', 3, 0)).toBe(NULL)
  })
  it('takes a part of a long line', () => {
    const long = `${'var a=1;'.repeat(60)}q.deep.x;${'var b=2;'.repeat(60)}`
    const [, quoted, nothing] = quoteLine(NULL, long, 0, long.indexOf('x;')).split('\n')
    expect(quoted!.length).toBeLessThan(210)
    expect(quoted).toContain('q.deep.x;')
    expect(nothing).toBe('  Here q.deep is null.')
  })
})

describe('OpenPage', () => {
  let report = fine
  const tool = openPageTool(async () => report)
  let cwd: string
  const run = (file_path: string) => tool.run({ file_path }, { cwd, signal: new AbortController().signal, maxResultChars: 5000 })

  beforeAll(() => {
    cwd = mkdtempSync(join(tmpdir(), 'ctb-open-'))
    mkdirSync(join(cwd, 'dir.html'))
    writeFileSync(join(cwd, 'game.html'), '')
    writeFileSync(join(cwd, 'game.js'), '')
  })
  afterAll(() => rmSync(cwd, { recursive: true, force: true }))

  it('opens a page of the project, and says what it loaded', async () => {
    const result = await run(join(cwd, 'game.html'))
    expect(result.display).toEqual({ kind: 'page', path: 'game.html', files: ['game.html', 'game.js'], errors: 0, scriptFailed: false, wantsMore: false })
  })

  it('counts the errors of each page that the window has shown', async () => {
    const then = [{ path: 'end.html', files: ['end.html'], errors: 1 }]
    report = { ...fine, errors: ['Uncaught Error: here', 'Uncaught Error: there'], missing: ['game.css'], script: { left: true }, at: 'end.html', then }
    expect((await run('game.html')).display).toMatchObject({ path: 'game.html', errors: 2, scriptFailed: false, then })
    report = fine
  })

  it('says when it may be the script that is wrong, and not the page', async () => {
    report = { ...fine, script: { failed: 'It says nothing.', inVain: true } }
    expect((await run('game.html')).display).toMatchObject({ scriptFailed: true, typedNothing: true })
    report = { ...fine, script: { returned: 'nothing', inVain: true } }
    expect((await run('game.html')).display).toEqual({ kind: 'page', path: 'game.html', files: ['game.html', 'game.js'], errors: 0, scriptFailed: false, wantsMore: false })
    report = fine
  })

  it('passes on what became of a clock in the page', async () => {
    for (const clock of ['runs', 'passed'] as const) {
      report = { ...fine, script: { returned: '90', clock } }
      expect((await run('game.html')).display).toMatchObject({ clock })
    }
    report = fine
  })

  it('refuses what is not a page, not there, or not in the project', async () => {
    await expect(run('game.js')).rejects.toThrow('game.js is not an HTML page. Open the page that loads it.')
    await expect(run('gone.html')).rejects.toThrow('gone.html does not exist.')
    await expect(run('dir.html')).rejects.toThrow('dir.html does not exist.')
    await expect(run('../game.html')).rejects.toThrow('outside the working directory')
  })
})
