import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PermissionMode } from '@shared/types'
import { CHARS_PER_TOKEN, linesPerCall } from '@shared/loop-limits'
import { AgentLoop, IDLE_REQUESTS, TRIM_AT, TRIM_TO, trimToolResults, WRAP_UP_LEFT, type LoopHost } from '../src/main/agent/loop'
import { sentChars, type Message } from '../src/main/agent/conversation'
import { PermissionGate } from '../src/main/agent/permissions'
import { OpenAIProvider } from '../src/main/providers/openai'
import { TOOLS } from '../src/main/tools'
import { linesThatFit, readTool } from '../src/main/tools/files'
import { FileState } from '../src/main/tools/types'
import { recordingHost } from './helpers/loop-host'
import { startMockOpenAI, type MockServer } from './helpers/mock-openai'

// What keeps a long turn on track: reminders before the request cap, a nudge
// after many requests without a change, a remark on reading the same lines
// again, reads sized to the window, and trims that say what they removed.

let mock: MockServer
let dir: string

beforeAll(async () => {
  // A model that never stops: it reads the README again and again.
  mock = await startMockOpenAI(() => ({ text: 'Reading it once more.', call: { name: 'Read', args: { file_path: 'README.md' } } }), 1)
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
async function runTurn(options: Parameters<typeof makeLoop>[1]) {
  const start = mock.requests.length
  const recorded = recordingHost()
  const stats = await makeLoop(recorded.host, options).runTurn('Keep going.', new AbortController().signal)
  const sent = mock.requests.slice(start).map((request) => JSON.stringify(request['messages']))
  return { stats, sent, notices: recorded.notices() }
}

describe('the end of a turn', () => {
  it('asks the model to wrap up a few requests before the cap, and for a summary on the last one', async () => {
    const { stats, sent, notices } = await runTurn({ maxSteps: 8 })
    expect(stats.stopReason).toBe('max_steps')
    expect(sent).toHaveLength(8)
    // Request #4 is the first with 5 left (8 - 4 + 1).
    const first = 8 - WRAP_UP_LEFT
    expect(sent.slice(0, first).some((s) => s.includes('requests are left'))).toBe(false)
    expect(sent[first]).toContain(`${WRAP_UP_LEFT} model requests are left in this turn`)
    expect(sent[6]).not.toContain('This is the last model request')
    expect(sent[7]).toContain('This is the last model request in this turn. Do not call any more tools')
    expect(notices).toContain(`${WRAP_UP_LEFT} requests left in this turn: asked the model to check its work and sum up.`)
    expect(notices).toContain('Last request of this turn: asked the model for its summary.')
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
  it(`nudges the model once after ${IDLE_REQUESTS} requests without a Write or Edit`, async () => {
    const { sent, notices } = await runTurn({ maxSteps: IDLE_REQUESTS + WRAP_UP_LEFT + 3 })
    const nudge = `${IDLE_REQUESTS} requests in this turn without a Write or Edit`
    expect(sent.findIndex((s) => s.includes(nudge))).toBe(IDLE_REQUESTS)
    expect(notices.filter((n) => n.includes('without a Write or Edit'))).toHaveLength(1)
  })

  it('leaves plan mode alone, where no change is expected', async () => {
    const { sent } = await runTurn({ maxSteps: IDLE_REQUESTS + WRAP_UP_LEFT + 3, mode: 'plan' })
    expect(sent.some((s) => s.includes('without a Write or Edit'))).toBe(false)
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
      spare: 4,
      tools: TOOLS
    })
  const numbered = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => `${String(from + i).padStart(6)}\tconst line${from + i} = '${'x'.repeat(30)}'`).join('\n')
  const exchange = (id: string, name: string, input: Record<string, unknown>, content: string): Message[] => [
    { role: 'assistant', blocks: [{ type: 'tool_call', id, name, input }] },
    { role: 'user', blocks: [{ type: 'tool_result', callId: id, name, content }] }
  ]

  it('turns old results into stubs that say what they held, and spares the latest exchanges', () => {
    const history: Message[] = [
      { role: 'user', blocks: [{ type: 'text', text: 'Add a daily reward.' }] },
      ...exchange('c1', 'Read', { file_path: 'src/profile.js' }, numbered(1, 240)),
      ...exchange('c2', 'Grep', { pattern: 'daily', path: 'src' }, 'src/a.js:1:daily\n'.repeat(300)),
      ...exchange('c3', 'Read', { file_path: 'src/main.js', offset: 100 }, numbered(100, 340)),
      ...exchange('c4', 'Read', { file_path: 'src/ui.js' }, numbered(1, 240))
    ]
    const { trimmed } = trim(history, 18_000)
    expect(trimmed).toBe(2)
    const results = history.flatMap((m) => m.blocks.flatMap((b) => (b.type === 'tool_result' ? [b.content] : [])))
    expect(results[0]).toMatch(
      /^\[Earlier output of Read src\/profile\.js, lines 1-240, removed to save context \([\d,]+ characters\)\. Read those lines again only if you still need them\.\]$/
    )
    expect(results[1]).toMatch(/^\[Earlier output of Grep "daily" in src removed to save context \(5,100 characters\)\. Run it again only if you still need it\.\]$/)
    expect(results[2]).toBe(numbered(100, 340))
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
