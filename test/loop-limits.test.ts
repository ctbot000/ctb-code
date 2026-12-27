import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PermissionMode } from '@shared/types'
import { CHARS_PER_TOKEN, IDLE_AGAIN, IDLE_REQUESTS, linesPerCall, TRIM_AT, TRIM_SPARES, TRIM_TO, WRAP_UP_LEFT } from '@shared/loop-limits'
import { AgentLoop, trimToolResults, type LoopHost } from '../src/main/agent/loop'
import { sentChars, type Message } from '../src/main/agent/conversation'
import { PermissionGate } from '../src/main/agent/permissions'
import { OpenAIProvider } from '../src/main/providers/openai'
import { TOOLS } from '../src/main/tools'
import { endOfRead, linesThatFit, readTool } from '../src/main/tools/files'
import { FileState } from '../src/main/tools/types'
import { remindersFor } from '../src/renderer/src/book/logic/reminders'
import { recordingHost } from './helpers/loop-host'
import { startMockOpenAI, type MockAnswer, type MockServer } from './helpers/mock-openai'

// What keeps a long turn on track: reminders before the request cap, a nudge
// after many requests without a change, a remark on reading the same lines
// again, reads sized to the window, and trims that say what they removed.

let mock: MockServer
let dir: string

// A model that never stops: it reads the README again and again.
const readAgain: MockAnswer = { text: 'Reading it once more.', call: { name: 'Read', args: { file_path: 'README.md' } } }
const write: MockAnswer = { text: 'Writing.', call: { name: 'Write', args: { file_path: 'new.js', content: 'export {}\n' } } }
/** What it does instead at one request of the turn. */
let instead: Record<number, MockAnswer> = {}
let turnStart = 0

beforeAll(async () => {
  mock = await startMockOpenAI((_, n) => instead[n - turnStart] ?? readAgain, 1)
  dir = mkdtempSync(join(tmpdir(), 'ctb-limits-'))
  writeFileSync(join(dir, 'README.md'), '# Demo\nhello\n')
})

afterAll(async () => {
  await mock.close()
  rmSync(dir, { recursive: true, force: true })
})

function makeLoop(host: LoopHost, options: { maxSteps?: number; contextWindow?: number; mode?: PermissionMode } = {}) {
  return new AgentLoop(
    {
      provider: new OpenAIProvider('mock-model', { baseURL: mock.url, apiKey: '', flavor: 'generic' }),
      tools: TOOLS,
      cwd: dir,
      system: () => 'You are a test agent.',
      gate: new PermissionGate(options.mode ?? 'default'),
      maxSteps: options.maxSteps ?? 8,
      maxTokens: 1000,
      contextWindow: options.contextWindow ?? 32768,
      env: process.env,
      canTrimHistory: true
    },
    host
  )
}

/** Run one turn and return each request the model was sent, as JSON text. */
async function runTurn(options: Parameters<typeof makeLoop>[1], other: Record<number, MockAnswer> = {}) {
  const start = mock.requests.length
  rmSync(join(dir, 'new.js'), { force: true })
  turnStart = start
  instead = other
  const recorded = recordingHost()
  const stats = await makeLoop(recorded.host, options).runTurn('Keep going.', new AbortController().signal)
  const sent = mock.requests.slice(start).map((request) => JSON.stringify(request['messages']))
  return { stats, sent, notices: recorded.notices() }
}

describe('the end of a turn', () => {
  it('asks the model to wrap up a few requests before the cap, and for a summary on the last one', async () => {
    const { stats, sent, notices } = await runTurn({ maxSteps: 8, mode: 'acceptEdits' }, { 2: write })
    expect(stats.stopReason).toBe('max_steps')
    expect(sent).toHaveLength(8)
    // Request #4 is the first with 5 left (8 - 4 + 1).
    const first = 8 - WRAP_UP_LEFT
    expect(sent.slice(0, first).some((s) => s.includes('requests are left'))).toBe(false)
    expect(sent[first]).toContain(`${WRAP_UP_LEFT} model requests are left in this turn; then the loop stops until the user says to continue. Use them to check your work`)
    expect(sent[6]).not.toContain('This is the last model request')
    expect(sent[7]).toContain('This is the last model request in this turn. Do not call any more tools: reply with a short summary of what you changed')
    expect(notices).toContain(`${WRAP_UP_LEFT} requests left in this turn: asked the model to check its work and sum up.`)
    expect(notices).toContain('Last request of this turn: asked the model for its summary.')
  })

  it('does not blame the model for calling no tool when it was told to call none', async () => {
    const promise: MockAnswer = { text: 'The page is done. I will write the tests next.' }
    const blamed = (notices: string[]) => notices.some((n) => n.startsWith('The model said what it would do next'))
    const early = await runTurn({ maxSteps: 8, mode: 'acceptEdits' }, { 2: write, 3: promise })
    expect([early.sent.length, blamed(early.notices)]).toEqual([3, true])
    const late = await runTurn({ maxSteps: 8, mode: 'acceptEdits' }, { 2: write, 8: promise })
    expect([late.sent.length, blamed(late.notices)]).toEqual([8, false])
  })

  it('does not ask a turn that has written nothing to check its work', async () => {
    // As in the fourth scored run, where a lane was asked for just that after 35 requests of reading.
    const { sent, notices } = await runTurn({ maxSteps: 8, mode: 'acceptEdits' })
    expect(sent[7]).not.toContain('check your work')
    expect(sent[3]).toContain(`${WRAP_UP_LEFT} model requests are left in this turn; then the loop stops until the user says to continue. Nothing is written yet. First say, before any tool call`)
    expect(sent[7]).toContain('Do not call any more tools: nothing was written in this turn. If the task needs no changes, give your answer. If it does, say what the next turn needs')
    expect(notices).toContain('Last request of this turn: asked the model for its answer, or notes for the next turn.')
  })

  it('asks for the plan in plan mode', async () => {
    const { sent } = await runTurn({ maxSteps: 8, mode: 'plan' })
    expect(sent[3]).toContain('Look up only what you still need, and end with your plan, or your answer.')
    expect(sent[7]).toContain('Do not call any more tools: reply with your plan, or your answer')
    expect(sent[7]).not.toMatch(/check your work|is written yet/)
  })

  it('points out reading the same lines a third time, once in the transcript', async () => {
    const { sent, notices } = await runTurn({ maxSteps: 6 })
    // Request #4 carries the result of the third Read.
    expect(sent[2]).not.toContain('You have now read these lines')
    expect(sent[3]).toContain('You have now read these lines of README.md 3 times in this turn')
    expect(sent[4]).toContain('README.md 4 times')
    expect(notices.filter((n) => n.includes('pointed that out'))).toEqual([
      'The model has now read lines 1-2 of README.md 3 times in this turn; the loop pointed that out to it.'
    ])
  })
})

describe('a turn without changes', () => {
  /** The requests that a reminder with this text came with first. */
  const cameWith = (sent: string[], text: RegExp) => sent.flatMap((s, i) => ((s.match(text)?.length ?? 0) > (sent[i - 1]?.match(text)?.length ?? 0) ? [i + 1] : []))
  const enough = IDLE_REQUESTS + 2 * IDLE_AGAIN + WRAP_UP_LEFT + 1

  it(`asks the model to begin after ${IDLE_REQUESTS} requests, and again every ${IDLE_AGAIN} while nothing is written`, async () => {
    const { sent, notices } = await runTurn({ maxSteps: enough })
    expect(cameWith(sent, /requests in this turn, and nothing is written yet\. First say, before any tool call/g)).toEqual([IDLE_REQUESTS + 1, IDLE_REQUESTS + IDLE_AGAIN + 1, IDLE_REQUESTS + 2 * IDLE_AGAIN + 1])
    expect(notices).toContain(`${IDLE_REQUESTS} requests, and nothing is written yet: asked the model to begin, or to answer.`)
  })

  it('asks once to go on when something is written already', async () => {
    const { sent, notices } = await runTurn({ maxSteps: enough, mode: 'acceptEdits' }, { 3: write })
    expect(cameWith(sent, /requests in this turn without a Write or Edit/g)).toEqual([3 + IDLE_REQUESTS + 1])
    expect(notices.filter((n) => n.includes('asked the model to go on with the change'))).toHaveLength(1)
    expect(sent.at(-1)).not.toContain('nothing is written yet')
  })

  it('leaves plan mode alone, where no change is expected', async () => {
    const { sent } = await runTurn({ maxSteps: enough, mode: 'plan' })
    expect(sent.some((s) => /without a Write or Edit|is written yet/.test(s))).toBe(false)
  })
})

describe('the book’s figure of the reminders', () => {
  it.each([[[]], [[3]], [[3, 30]]])('shows them where the loop puts them, with changes at %j', async (edits: number[]) => {
    const writes = edits.map((n): [number, MockAnswer] => [n, { ...write, call: { name: 'Write', args: { file_path: `new${n}.js`, content: '' } } }])
    for (const n of edits) rmSync(join(dir, `new${n}.js`), { force: true })
    const { sent } = await runTurn({ maxSteps: 40, mode: 'acceptEdits' }, Object.fromEntries(writes))
    const seen = sent.map((messages) => {
      const text = String((JSON.parse(messages) as Array<{ content: unknown }>).at(-1)!.content)
      if (!text.startsWith('[CTB Code:')) return null
      const kind = text.includes('last model request') ? 'summary' : text.includes('requests are left') ? 'wrap-up' : 'idle'
      return { kind, nothing: /nothing (is|was) written/i.test(text) }
    })
    expect(seen).toEqual(remindersFor(40, new Set(edits)))
  })
})

describe('reads sized to the window', () => {
  const lines = Array.from({ length: 100 }, (_, i) => `line ${i + 1} ${'x'.repeat(20)}`)
  const ctx = (readChars: number) => ({
    cwd: dir,
    signal: new AbortController().signal,
    fileState: new FileState(),
    maxResultChars: 60_000,
    readChars,
    env: process.env,
    setTodos: () => {}
  })

  it('returns whole lines that fit, and says where to go on', async () => {
    writeFileSync(join(dir, 'long.txt'), lines.join('\n') + '\n')
    const fit = linesThatFit(lines, 500)
    expect(fit).toBeGreaterThan(5)
    expect(fit).toBeLessThan(100)
    const first = await readTool.run({ file_path: 'long.txt' }, ctx(500))
    expect(first.content.match(/^ *\d+\t/gm)).toHaveLength(fit)
    expect(first.content).toContain(`(100 lines in total; showing 1-${fit}, as many as fit in one read here. Read on with offset ${fit + 1}.)`)
    expect(first.content).not.toContain('omitted')
    const next = await readTool.run({ file_path: 'long.txt', offset: fit + 1 }, ctx(500))
    expect(next.content).toMatch(new RegExp(`^ *${fit + 1}\\t`))
    const whole = await readTool.run({ file_path: 'long.txt' }, ctx(60_000))
    expect(whole.content).not.toContain('lines in total')
  })

  // A read that ended inside a function showed the model half of it, and in the
  // run of 2026-12-27 it made up the other half (test/book-logic.test.ts).
  const body = (name: string, indent = '') => [`${indent}${name} {`, ...Array.from({ length: 8 }, (_, i) => `${indent}  step(${i})`), `${indent}}`]
  /** The line that the next read begins with, when `fit` lines of these fit in one. */
  const nextAfter = (file: string[], fit: number) => file[endOfRead(file, fit)]

  it('ends a read between two functions, where the code leaves a choice', () => {
    const spaced = [...body('function a()'), '', ...body('function b()'), '', '/** What c does. */', ...body('function c()'), '', ...body('function d()')]
    for (const fit of [23, 25, 27]) expect(nextAfter(spaced, fit), `${fit} lines`).toBe('/** What c does. */')
    // Without blank lines between them, and in a class.
    const dense = ['a', 'b', 'c', 'd'].flatMap((name) => body(`function ${name}()`))
    for (const fit of [21, 23, 25]) expect(nextAfter(dense, fit), `${fit} lines`).toBe('function c() {')
    const methods = ['class Game {', ...['a()', 'b()', 'c()', 'd()'].flatMap((name) => [...body(name, '\t'), '']), '}']
    for (const fit of [24, 26, 28]) expect(nextAfter(methods, fit), `${fit} lines`).toBe('\tc() {')
    const python = ['a', 'b', 'c'].flatMap((name) => ['@cached', `def ${name}():`, ...Array.from({ length: 8 }, (_, i) => `    step(${i})`), '', ''])
    for (const fit of [25, 28, 30]) expect(nextAfter(python, fit), `${fit} lines`).toBe('@cached')
    // A closing line is never the first one of the next read.
    const page = ['<main>', ...['One', 'Two', 'Three'].flatMap((title) => ['  <section>', ...Array.from({ length: 8 }, () => `    <p>${title}</p>`), '  </section>']), '</main>']
    for (const fit of [21, 23, 26]) expect(nextAfter(page, fit), `${fit} lines`).toBe('  <section>')
  })

  it('ends one of a text between two paragraphs, and gives up no more than a fifth of what fits', () => {
    const text = Array.from({ length: 100 }, (_, i) => (i % 10 === 9 ? '' : `line ${i + 1}`))
    expect(nextAfter(text, 58)).toBe('line 51')
    expect(nextAfter(text, 60)).toBe('line 61')
    // The whole rest fits, or no line is better than another.
    expect(endOfRead(text, 100)).toBe(100)
    expect(endOfRead(lines, 58)).toBe(58)
    const long = [...body('function a()'), '', 'function b() {', ...Array.from({ length: 200 }, (_, i) => `  step(${i})`), '}']
    expect(endOfRead(long, 100)).toBe(100)
  })

  it('returns the lines that the model asks for as they are, and stops only its own reads early', async () => {
    const code = ['a', 'b', 'c', 'd', 'e'].flatMap((name) => [...body(`function ${name}()`), ''])
    writeFileSync(join(dir, 'code.js'), code.join('\n'))
    const asked = await readTool.run({ file_path: 'code.js', offset: 3, limit: 25 }, ctx(60_000))
    expect(asked.content).toContain('(54 lines in total; showing 3-27. Use offset/limit to read more.)')
    // Room for 25 lines: those of its own choosing, or two functions whole.
    const room = code.slice(0, 25).reduce((chars, line) => chars + line.length + 8, 0)
    expect((await readTool.run({ file_path: 'code.js' }, ctx(room))).content).toContain('showing 1-22, as many as fit in one read here. Read on with offset 23.')
    expect((await readTool.run({ file_path: 'code.js', limit: 25 }, ctx(room))).content).toContain('showing 1-25. Use offset/limit to read more.')
    expect((await readTool.run({ file_path: 'code.js', limit: 40 }, ctx(room))).content).toContain('showing 1-22, as many as fit in one read here.')
  })

  it('gives a small window a smaller read', () => {
    const { host } = recordingHost()
    expect(makeLoop(host, { contextWindow: 32768 }).maxReadChars).toBe(9175)
    expect(makeLoop(host, { contextWindow: 1_000_000 }).maxReadChars).toBe(60_000)
    expect(makeLoop(host, { contextWindow: 4096 }).maxReadChars).toBe(3000)
  })
})

describe('trimToolResults', () => {
  /** Trim as the loop does before a request, for a window of `window` tokens. */
  const trim = (history: Message[], window: number) =>
    trimToolResults(history, {
      total: sentChars(history, () => false) / CHARS_PER_TOKEN,
      charsPerToken: CHARS_PER_TOKEN,
      from: window * TRIM_AT,
      to: window * TRIM_TO,
      spare: TRIM_SPARES,
      tools: TOOLS
    })
  const numbered = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => `${String(from + i).padStart(6)}\tconst line${from + i} = '${'x'.repeat(30)}'`).join('\n')
  const exchange = (id: string, name: string, input: Record<string, unknown>, content: string): Message[] => [
    { role: 'assistant', blocks: [{ type: 'tool_call', id, name, input }] },
    { role: 'user', blocks: [{ type: 'tool_result', callId: id, name, content }] }
  ]

  it('turns old results into stubs that say what they held, and spares the latest, which the model has not seen', () => {
    const history: Message[] = [
      { role: 'user', blocks: [{ type: 'text', text: 'Add a daily reward.' }] },
      ...exchange('c1', 'Read', { file_path: 'src/profile.js' }, numbered(1, 240)),
      ...exchange('c2', 'Grep', { pattern: 'daily', path: 'src' }, 'src/a.js:1:daily\n'.repeat(300)),
      ...exchange('c3', 'Read', { file_path: 'src/main.js', offset: 100 }, numbered(100, 340)),
      ...exchange('c4', 'Read', { file_path: 'src/ui.js' }, numbered(1, 240))
    ]
    const { trimmed } = trim(history, 18_000)
    // The fourth scored run spared one exchange more, and its trims seldom came near their aim.
    expect(trimmed).toBe(3)
    const results = history.flatMap((m) => m.blocks.flatMap((b) => (b.type === 'tool_result' ? [b.content] : [])))
    expect(results[0]).toMatch(
      /^\[Earlier output of Read src\/profile\.js, lines 1-240, removed to save context \([\d,]+ characters\)\. Read those lines again only if you still need them\.\]$/
    )
    expect(results[1]).toMatch(/^\[Earlier output of Grep "daily" in src removed to save context \(5,100 characters\)\. Run it again only if you still need it\.\]$/)
    expect(results[2]).toContain('[Earlier output of Read src/main.js')
    expect(results[2]).toContain('lines 100-340, removed')
    expect(results[3]).toBe(numbered(1, 240))
  })

  it(`waits for ${TRIM_AT * 100}% of the window, then trims the oldest down to ${TRIM_TO * 100}%`, () => {
    const make = (): Message[] => [
      { role: 'user', blocks: [{ type: 'text', text: 'Look around.' }] },
      ...Array.from({ length: 10 }, (_, i) => exchange(`c${i}`, 'Read', { file_path: `f${i}.js` }, numbered(1, 60))).flat(),
      ...exchange('last1', 'Glob', { pattern: '*' }, 'a.js'),
      ...exchange('last2', 'Glob', { pattern: '*' }, 'b.js')
    ]
    const roomy = make()
    expect(trim(roomy, 100_000).trimmed).toBe(0)

    const history = make()
    const window = 12_000
    const { trimmed, total } = trim(history, window)
    expect(total).toBeLessThanOrEqual(window * TRIM_TO)
    expect(Math.abs(total - sentChars(history, () => false) / CHARS_PER_TOKEN)).toBeLessThan(1)
    const results = history.flatMap((m) => m.blocks.flatMap((b) => (b.type === 'tool_result' ? [b.content] : [])))
    // Oldest first: the trimmed ones are a prefix, and the newest old reads survive.
    expect(results.slice(0, trimmed).every((r) => r.startsWith('[Earlier output of Read'))).toBe(true)
    expect(results[trimmed]).toBe(numbered(1, 60))
    expect(trimmed).toBeLessThan(10)
  })
})

describe('linesPerCall', () => {
  it('asks for a quarter of what an answer has room for, in whole tens', () => {
    expect(linesPerCall(4915)).toBe(80)
    // Denser text, fewer lines.
    expect(linesPerCall(4915, 1.4)).toBe(40)
  })

  it('but for ten lines at least, and two hundred at most', () => {
    expect([0, 100, 600].map((room) => linesPerCall(room))).toEqual([10, 10, 10])
    expect(linesPerCall(16_384)).toBe(200)
  })
})
