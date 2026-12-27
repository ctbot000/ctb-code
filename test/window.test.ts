import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHARS_PER_TOKEN, maxPromptTokens, RESULTS_SHARE, TRIM_AT } from '@shared/loop-limits'
import { PromptSize } from '@shared/prompt-size'
import type { TranscriptItem } from '@shared/types'
import { sentChars, type AssistantMessage, type Message } from '../src/main/agent/conversation'
import { AgentLoop, cutNewestResults, dropOldestCalls } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { AnthropicProvider } from '../src/main/providers/anthropic'
import { OllamaProvider } from '../src/main/providers/ollama'
import { OpenAIProvider } from '../src/main/providers/openai'
import { TOOLS } from '../src/main/tools'
import { recordingHost } from './helpers/loop-host'
import { startMockOpenAI, type MockAnswer, type MockScript } from './helpers/mock-openai'

// Every prompt has to fit the window with the task in it. In the second
// scored run one answer read eight files, the next prompt was 143% of the
// window, and Ollama made it fit by dropping the task (docs/10-scorecard.md).

const TASK = 'Add three stickers for the daily reward.'
const WINDOW = 32768
const FILES = Array.from({ length: 8 }, (_, i) => `file${i}.js`)

/** What the loop wanted to wait, in milliseconds. Here it never does. */
const waits = vi.hoisted((): number[] => [])
vi.mock('node:timers/promises', () => ({ setTimeout: async (ms: number) => void waits.push(ms) }))
beforeEach(() => void (waits.length = 0))

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ctb-window-'))
  for (const file of FILES) writeFileSync(join(dir, file), Array.from({ length: 800 }, (_, i) => `const ${file.slice(0, 5)}_${i} = 'some code, line ${i}'`).join('\n') + '\n')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

type Body = { messages?: Array<{ role: string; content?: unknown }>; tools?: unknown }

/**
 * A model server with a window of `size.window` tokens. Like llama.cpp's, it
 * counts each prompt, and refuses one that does not fit. Tool results come to
 * `perToken` characters a token, and the rest, English and JSON, to 3.2.
 */
function server(perToken: number, answer: (body: Body, answered: number) => MockAnswer, size = { window: WINDOW }) {
  const prompts: Array<{ tokens: number; refused: boolean; messages: string }> = []
  let answered = 0
  const script: MockScript = (body) => {
    const { window } = size
    const results = strings(body.messages?.filter((m) => m.role === 'tool'))
    const rest = strings(body.messages) - results + JSON.stringify((body as Body).tools ?? '').length
    const tokens = Math.ceil(results / perToken + rest / 3.2)
    const refused = tokens > window
    prompts.push({ tokens, refused, messages: JSON.stringify(body.messages) })
    if (refused) {
      const message = `request (${tokens} tokens) exceeds the available context size (${window} tokens), try increasing it`
      return { error: { status: 400, body: { error: { code: 400, type: 'exceed_context_size_error', message } } } }
    }
    return { ...answer(body, ++answered), promptTokens: tokens }
  }
  return { prompts, script }
}

function strings(value: unknown): number {
  if (typeof value === 'string') return value.length
  if (value && typeof value === 'object') return Object.values(value).reduce((sum: number, v) => sum + strings(v), 0)
  return 0
}

const readAll: MockAnswer = { text: 'I will read them all.', calls: FILES.map((file_path) => ({ name: 'Read', args: { file_path } })) }

async function run(script: MockScript, prompts: string[] = [TASK], after?: (loop: AgentLoop) => Promise<void>, maxSteps = 12, contextWindow = WINDOW) {
  const mock = await startMockOpenAI(script, 0)
  const recorded = recordingHost()
  const loop = new AgentLoop(
    {
      provider: new OpenAIProvider('mock-model', { baseURL: mock.url, apiKey: '', flavor: 'generic' }),
      tools: TOOLS,
      cwd: dir,
      system: () => 'You are a test agent.',
      gate: new PermissionGate('default'),
      maxSteps,
      maxTokens: 16384,
      contextWindow,
      env: process.env,
      canTrimHistory: true
    },
    recorded.host
  )
  try {
    const stats = []
    for (const prompt of prompts) stats.push(await loop.runTurn(prompt, new AbortController().signal))
    await after?.(loop)
    return { loop, stats, items: [...recorded.items.values()], notices: recorded.notices() }
  } finally {
    await mock.close()
  }
}

const toolItems = (items: TranscriptItem[]) => items.filter((i): i is Extract<TranscriptItem, { kind: 'tool' }> => i.kind === 'tool')

describe('one answer that asks for a lot', () => {
  it('shares half the window among its results, in whole lines, and keeps the task', async () => {
    const { prompts, script } = server(2.7, (_, n) => (n === 1 ? readAll : { text: 'Done.' }))
    const { items, stats } = await run(script)
    expect(stats[0]!.stopReason).toBe('stop')
    expect(prompts.map((p) => p.refused)).toEqual([false, false])
    expect(prompts[1]!.messages).toContain(TASK)
    expect(prompts[1]!.tokens).toBeLessThan(WINDOW * 0.65)
    const results = toolItems(items).map((i) => i.result!)
    expect(results).toHaveLength(8)
    const together = results.reduce((sum, r) => sum + r.length, 0)
    expect(together).toBeLessThanOrEqual(WINDOW * RESULTS_SHARE * CHARS_PER_TOKEN)
    expect(together).toBeGreaterThan(WINDOW * RESULTS_SHARE * CHARS_PER_TOKEN * 0.9)
    // Shorter reads, not reads with a hole in them.
    for (const result of results) {
      expect(result).not.toContain('omitted')
      expect(result).toMatch(/\(800 lines in total; showing 1-(\d+), as many as fit in one read here\. Read on with offset \d+\.\)$/)
    }
  })

  it('does not shorten reads that fit', async () => {
    const { script } = server(2.7, (_, n) => (n === 1 ? { calls: readAll.calls!.slice(0, 3) } : { text: 'Done.' }))
    const { items } = await run(script)
    // A tenth of the window each, as when one is read alone.
    for (const item of toolItems(items)) expect(item.result!.length).toBeGreaterThan(9000)
  })
})

describe('a prompt the server refuses', () => {
  // Dense text, Korean for one, takes twice the tokens the loop expects.
  const dense = 1.3

  it('is shortened by the server’s own count and sent again, with the task still in it', async () => {
    const { prompts, script } = server(dense, (_, n) => (n === 1 ? readAll : { text: 'Done.' }))
    const { items, stats, notices } = await run(script)
    expect(stats[0]!).toMatchObject({ steps: 2, stopReason: 'stop' })
    expect(prompts.map((p) => p.refused)).toEqual([false, true, false])
    const { tokens, messages } = prompts[2]!
    expect(messages).toContain(TASK)
    expect(tokens).toBeLessThanOrEqual(maxPromptTokens(WINDOW, 16384) * 1.02)
    expect(tokens).toBeGreaterThan(WINDOW * 0.75)
    expect(notices).toContain(`The prompt is ${prompts[1]!.tokens} tokens long, and the model's window holds ${WINDOW}. Shortening it to fit.`)
    // The transcript shows what the model got in the end.
    for (const item of toolItems(items)) {
      expect(item.result).toContain('characters omitted to save context')
      expect(messages).toContain(JSON.stringify(item.result).slice(1, -1))
    }
  })

  it('teaches the loop how dense the conversation is, so the next ones fit', async () => {
    const { prompts, script } = server(dense, (_, n) =>
      n === 1 ? readAll : n < 9 ? { calls: [{ name: 'Read', args: { file_path: FILES[n - 2]!, offset: 100 * n } }] } : { text: 'Done.' }
    )
    const { stats } = await run(script)
    expect(stats[0]!.stopReason).toBe('stop')
    expect(prompts.filter((p) => p.refused)).toHaveLength(1)
    for (const prompt of prompts) expect(prompt.messages).toContain(TASK)
  })

  it('tells the loop the real window, when it is smaller than the profile says', async () => {
    const { prompts, script } = server(2.7, (_, n) => (n === 1 ? readAll : { text: 'Done.' }), { window: 16384 })
    const { stats } = await run(script)
    expect(stats[0]!.stopReason).toBe('stop')
    expect(prompts.at(-1)!.tokens).toBeLessThanOrEqual(maxPromptTokens(16384, 16384) * 1.02)
    expect(prompts.at(-1)!.messages).toContain(TASK)
  })

  it('ends the turn when nothing can be shortened, and leaves the message that is too long out', async () => {
    const { prompts, script } = server(2.7, () => ({ text: 'Hello.' }))
    const { loop, stats, notices } = await run(script, ['x'.repeat(200_000), 'Are you there?'])
    expect(stats.map((s) => s.stopReason)).toEqual(['error', 'stop'])
    expect(prompts.map((p) => p.refused)).toEqual([true, false])
    expect(notices.some((n) => n.includes('Start a new session, or give this model a larger context window'))).toBe(true)
    expect(notices).toContain('Your message was left out of the conversation, because there is no room for it.')
    expect(loop.history).toHaveLength(2)
  })
})

describe('a server that runs out of memory', () => {
  const guard = 'oMLX memory guard: … Close other apps to free RAM.'
  const noMemory = (status = 400, text = ''): MockAnswer => ({ text, error: { status, body: { error: { message: guard, code: status === 400 ? 'prefill_memory_exceeded' : 'prefill_memory_aborted' } } } })
  const SHORT = 'The server has too little memory for this prompt.'
  const smaller = /^The server has too little memory for this prompt\. From here on this lane has a window of ([\d,]+) tokens\. To begin with that next time, set it in this model's profile, in Settings\.$/
  const again = (seconds: number) => `${SHORT} Something else there may be using it. Trying again in ${seconds} s.`

  it.each([
    ['refused at once', 400, ''],
    ['given up in the middle of the answer', 200, 'The rewards live in ']
  ])('has a long prompt that it %s shortened, and the lane goes on with a smaller window', async (_, status, text) => {
    const { prompts, script } = server(2.7, (body, n) => (n === 1 ? readAll : strings(body.messages) > 40_000 ? noMemory(status, text) : { text: 'Done.' }))
    const { items, stats, notices } = await run(script)
    expect(stats[0]!).toMatchObject({ steps: 2, stopReason: 'stop' })
    const [, failed, next] = prompts.map((p) => p.tokens)
    expect(prompts).toHaveLength(3)
    expect(next).toBeLessThan(failed! * 0.9)
    expect(prompts[2]!.messages).toContain(TASK)
    const window = Number(smaller.exec(notices[0]!)![1]!.replace(',', ''))
    expect(window / failed!).toBeCloseTo(1, 0)
    expect(waits).toEqual([5000])
    // What had arrived before stays, but not as if more were to come.
    const said = items.flatMap((i) => (i.kind === 'assistant' ? [[i.text, i.streaming]] : []))
    expect(said).toEqual([['I will read them all.', false], ...(text ? [[text, false]] : []), ['Done.', false]])
  })

  it('has a prompt shortened only once, and then gets time', async () => {
    // As on 2026-12-27: it gave up a prompt of 32K, and a moment later it had no memory for 15K either.
    const { prompts, script } = server(2.7, (_, n) => (n === 1 ? readAll : n < 5 ? noMemory() : { text: 'Done.' }))
    const { stats, notices } = await run(script)
    expect(stats[0]!).toMatchObject({ steps: 2, stopReason: 'stop' })
    const [, failed, ...later] = prompts
    expect(later).toHaveLength(3)
    expect(later[0]!.tokens).toBeLessThan(failed!.tokens * 0.9)
    for (const prompt of later) expect(prompt.messages).toBe(later[0]!.messages)
    expect(waits).toEqual([5000, 15_000, 30_000])
    expect(notices.filter((n) => n.startsWith(SHORT))).toEqual([expect.stringMatching(smaller), again(15), again(30)])
  })

  it('gets time at once for a prompt that is short, next to one that it has answered', async () => {
    const window = 131_072
    const few: MockAnswer = { calls: readAll.calls!.slice(0, 2) }
    const { prompts, script } = server(2.7, (body, n) => {
      if (JSON.stringify(body.messages!.at(-1)).includes('Summarize this conversation')) return { text: 'A summary.' }
      return [readAll, { text: 'All read.' }, null, few, noMemory()][n - 1] ?? { text: 'Done.' }
    }, { window })
    const { stats, notices } = await run(script, [TASK], async (loop) => {
      await loop.compact(new AbortController().signal, 'manual')
      expect((await loop.runTurn('Read two of them again.', new AbortController().signal)).stopReason).toBe('stop')
    }, 12, window)
    expect(stats[0]!.stopReason).toBe('stop')
    const [longest, failed, sentAgain] = [prompts[1]!, ...prompts.slice(-2)]
    expect(failed!.tokens).toBeGreaterThan(16_384)
    expect(failed!.tokens).toBeLessThan(longest.tokens / 2)
    expect(sentAgain!.messages).toBe(failed!.messages)
    expect(waits).toEqual([5000])
    expect(notices.filter((n) => n.startsWith(SHORT))).toEqual([again(5)])
  })

  it('ends the turn when it never has any, and what you asked for waits until it does', async () => {
    let free = false
    const { prompts, script } = server(2.7, () => (free ? { text: 'Done.' } : noMemory()))
    const { stats, notices } = await run(script, [TASK], async (loop) => {
      free = true
      expect((await loop.runTurn('Try again.', new AbortController().signal)).stopReason).toBe('stop')
    })
    expect(stats[0]!.stopReason).toBe('error')
    expect(waits).toEqual([5000, 15_000, 30_000])
    expect(notices).toEqual([again(5), again(15), again(30), `${SHORT}\n${guard}`])
    expect(prompts).toHaveLength(5)
    expect(prompts[4]!.messages).toContain(TASK)
  })

  it('has a message left out that no pause made room for', async () => {
    const { prompts, script } = server(2.7, (body) => (strings(body.messages) > 60_000 ? noMemory() : { text: 'Hello.' }))
    const { stats, notices } = await run(script, ['x'.repeat(70_000), 'Are you there?'])
    expect(stats.map((s) => s.stopReason)).toEqual(['error', 'stop'])
    expect(prompts).toHaveLength(5)
    expect(notices.at(-1)).toBe('Your message was left out of the conversation, because there is no room for it.')
  })
})

describe('a trim', () => {
  const STUB = '[Earlier output of Read'
  const ASKED = 'The context is nearly full: the results of your earlier tool calls will be removed after this answer.'
  const NOTES = `Notes: ${'the rewards live in one list, in file3.js. '.repeat(8)}`
  const read = (n: number, text = '', limit = 800): MockAnswer => ({
    text,
    calls: [{ name: 'Read', args: { file_path: FILES[n % FILES.length], offset: 1 + 100 * Math.floor(n / FILES.length), limit } }]
  })
  /** A model that reads one file after another, and says `text` with each, or when it is asked for notes. */
  const reads = async (text: (asked: boolean) => string, maxSteps = 18, lines?: number) => {
    const { prompts, script } = server(2.7, (body, n) => read(n, text(JSON.stringify(body.messages?.at(-1)).includes(ASKED)), lines))
    const { notices, stats } = await run(script, [TASK], undefined, maxSteps)
    expect(prompts.some((p) => p.refused)).toBe(false)
    const asked = prompts.flatMap((p, i) => (p.messages.split(ASKED).length > (prompts[i - 1]?.messages.split(ASKED).length ?? 1) ? [i + 1] : []))
    const trimmed = prompts.flatMap((p, i) => (p.messages.split(STUB).length > (prompts[i - 1]?.messages.split(STUB).length ?? 1) ? [i + 1] : []))
    return { prompts, notices, stats, asked, trimmed }
  }

  it('waits for the notes it asks for, which stay', async () => {
    const { prompts, asked, trimmed, notices } = await reads((noting) => (noting ? NOTES : ''))
    expect(asked.length).toBeGreaterThan(1)
    // Each time the request after, with the notes in it.
    expect(trimmed).toEqual(asked.map((n) => n + 1))
    const [first, second] = asked as [number, number]
    expect(prompts[first - 1]!.messages).not.toContain(STUB)
    expect(prompts[first - 1]!.tokens).toBeGreaterThan(WINDOW * TRIM_AT * 0.95)
    expect(prompts[first]!.messages).toContain(NOTES.trim())
    expect(prompts[first]!.tokens).toBeLessThan(WINDOW * 0.45)
    expect(prompts[first - 1]!.messages).toContain('what you learned from those results that this task needs')
    expect(prompts[second - 1]!.messages).toContain('what you learned from those results and have not said yet that this task needs')
    expect(notices).toContain('Context nearly full: before old results are removed, asked the model to say what it learned from them, and to go on from there.')
  })

  it('asks once more when none came and there is room, and then goes ahead', async () => {
    const { prompts, asked, trimmed } = await reads(() => 'Let me read on.', 30, 60)
    expect(asked.slice(0, 2)).toEqual([asked[0], asked[0]! + 1])
    expect(prompts[asked[1]! - 1]!.messages).toContain('Your last answer did not say what was in them. So first say')
    expect(trimmed[0]).toBe(asked[0]! + 2)
  })

  it('goes on when the model gave only the notes, and ends when it was done', async () => {
    // The loop had asked for these words. Taken for a final answer, they would end the turn.
    const answer = (words: string) => {
      let said = 0
      return server(2.7, (body, n) => (said ? { text: 'Done.' } : JSON.stringify(body.messages?.at(-1)).includes(ASKED) ? (said++, { text: words }) : read(n)))
    }
    const only = answer(NOTES)
    const { stats, notices } = await run(only.script)
    expect(stats[0]!.stopReason).toBe('stop')
    const [asked, after] = only.prompts.slice(-2)
    expect(asked!.messages).not.toContain('There was no tool call in your answer')
    expect(after!.messages).toContain('There was no tool call in your answer. If the task is not done yet, take the next step now.')
    expect(after!.messages).toContain(NOTES.trim())
    expect(after!.messages).toContain(STUB)
    expect(notices).toContain('The model said what it has learned, but took no step: asked it to go on, or to answer.')

    const done = answer('All done: the reward is in place, and the tests pass.')
    expect((await run(done.script)).stats[0]!.stopReason).toBe('stop')
    expect(done.prompts.at(-1)!.messages).toContain(ASKED)
    expect(done.prompts).toHaveLength(only.prompts.length - 1)

    // On the way to the turn's last request there is no step left to ask for.
    const late = answer(NOTES)
    await run(late.script, [TASK], undefined, only.prompts.length)
    expect(late.prompts).toHaveLength(only.prompts.length)
    expect(late.prompts.at(-1)!.messages).toContain('This is the last model request in this turn. Do not call any more tools')
    expect(late.prompts.at(-1)!.messages).not.toContain('There was no tool call in your answer')
  })

  it('does not wait when there is no room to ask', async () => {
    // Four reads at once, from under the point where it trims to past what a prompt may be.
    const { prompts, script } = server(2.7, (_, n) => (n === 3 ? { calls: [3, 4, 5, 6].map((i) => read(i).calls![0]!) } : n < 6 ? read(n) : { text: 'Done.' }))
    const { stats } = await run(script)
    expect(stats[0]!.stopReason).toBe('stop')
    expect(prompts.some((p) => p.refused)).toBe(false)
    for (const { tokens } of prompts) expect(tokens).toBeLessThanOrEqual(maxPromptTokens(WINDOW, 16384) * 1.02)
  })

  it('leaves the last request of a turn whole when it fits', async () => {
    const { asked } = await reads(() => NOTES)
    const { prompts, notices } = await reads(() => NOTES, asked[0])
    expect(prompts).toHaveLength(asked[0]!)
    expect(prompts.at(-1)!.tokens).toBeGreaterThan(WINDOW * TRIM_AT)
    expect(prompts.at(-1)!.messages).not.toMatch(/The context is nearly full|removed to save context/)
    expect(notices.at(-1)).toContain('Stopped after')
  })
})

describe('a model that writes one file after another', () => {
  const text = (name: string) => Array.from({ length: 200 }, (_, i) => `const ${name}_${i} = 'written by the model'`).join('\n')
  const SCRIPT = `cat > /dev/null <<'EOF'\n${text('script')}\nEOF`
  const writeFile = (name: string) => ({ name: 'Write', args: { file_path: `${name}.js`, content: text(name) } })
  const sizeOf = (args: object) => JSON.stringify(args).length / 3.2 / WINDOW
  /** The files whose text a prompt still has, and how many scripts. */
  const inPrompt = (messages: string, names: string[]) => [names.filter((name) => messages.includes(`${name}_199 =`)), messages.split('script_199 =').length - 1]

  it('has its older files left out of the prompt, not its scripts, and not its newest file', async () => {
    const names = Array.from({ length: 14 }, (_, i) => `made${i}`)
    // One script, and then only files. Each has the model look at something short afterwards.
    const { prompts, script } = server(2.7, (_, n) =>
      n === 1 ? { calls: [{ name: 'Bash', args: { command: SCRIPT } }] } : n > 28 ? { text: 'Done.' } : { text: 'Next.', calls: [n % 2 ? { name: 'Bash', args: { command: 'echo ok' } } : writeFile(names[n / 2 - 1]!)] }
    )
    const { stats, items, notices } = await run(script, [TASK], undefined, 40)
    expect(stats[0]!.stopReason).toBe('stop')
    expect(prompts).toHaveLength(29)
    expect(Math.max(...prompts.map((p) => p.tokens))).toBeLessThan(WINDOW * (TRIM_AT + sizeOf(writeFile('made10').args)))

    // The results alone would have freed next to nothing.
    const trims = notices.filter((n) => n.startsWith('Context nearly full: replaced'))
    expect(trims.length).toBeGreaterThan(1)
    expect(trims[0]).toMatch(/^Context nearly full: replaced (1 old tool result and )?\d+ old file writes with short stubs that say what each held\.$/)
    const after = prompts.flatMap((p, i) => (i && p.tokens < prompts[i - 1]!.tokens ? [i] : []))
    expect(after).toHaveLength(trims.length)
    for (const i of after) expect(prompts[i]!.tokens).toBeLessThan(WINDOW * 0.4)

    for (const [i, { messages }] of prompts.entries()) {
      const written = names.slice(0, Math.floor(i / 2))
      const [whole, scripts] = inPrompt(messages, written) as [string[], number]
      // What is left out is always the oldest, and the newest stays even when the last answer wrote nothing.
      expect(whole, `request ${i + 1}`).toEqual(written.slice(written.length - whole.length))
      if (written.length) expect(whole.at(-1)).toBe(written.at(-1))
      expect(scripts, `request ${i + 1}`).toBe(i ? 1 : 0)
    }
    // On the disk and in the transcript, all of it is there.
    for (const name of names) expect(readFileSync(join(dir, `${name}.js`), 'utf8')).toBe(text(name))
    expect(toolItems(items).filter((item) => item.name === 'Write').map((item) => (item.input as { content: string }).content)).toEqual(names.map(text))
  })

  it('keeps all it wrote as long as stubs for old results are enough', async () => {
    const { prompts, script } = server(2.7, (_, n) => (n === 1 ? { calls: [writeFile('kept')] } : n < 16 ? { calls: [{ name: 'Read', args: { file_path: FILES[n % 8], offset: 10 * n } }] } : { text: 'Done.' }))
    const { notices } = await run(script, [TASK], undefined, 20)
    expect(notices.filter((n) => /replaced \d+ old tool results with short stubs/.test(n)).length).toBeGreaterThan(1)
    for (const { messages } of prompts.slice(1)) expect(messages).toContain('kept_199 =')
  })

  it('gets a full read next to a new file, since its old ones will make room for it', async () => {
    const files = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => writeFile(`room${from + i}`))
    const { prompts, script } = server(2.7, (_, n) => (n === 1 ? { calls: files(0, 5) } : n === 2 ? { calls: [...files(5, 7), { name: 'Read', args: { file_path: FILES[0] } }] } : { text: 'Done.' }))
    const { items, stats } = await run(script)
    expect(stats[0]!.stopReason).toBe('stop')
    expect(prompts.map((p) => p.refused)).toEqual([false, false, false])
    expect(prompts[1]!.tokens).toBeLessThan(WINDOW * TRIM_AT)
    expect(toolItems(items).at(-1)!.result!.length).toBeGreaterThan(9000)
    expect(inPrompt(prompts[2]!.messages, ['room0', 'room4', 'room5', 'room6'])[0]).toEqual(['room5', 'room6'])
  })
})

describe('an answer that is cut off', () => {
  it('says whether the window ended, or only the answer’s own limit', async () => {
    const cutAt = async (promptTokens: number, outputTokens: number) =>
      (await run(() => ({ text: 'on'.repeat(9000), cut: true, promptTokens, outputTokens }))).notices.filter((n) => n.includes('cut off'))
    // Request 39 of a try at the second run's task: the model thought until the window was full.
    expect(await cutAt(19306, 13462)).toEqual(['The answer was cut off where the context window ends.'])
    expect(await cutAt(2423, 16384)).toEqual(['The answer was cut off at the output token limit.'])
  })

  it('goes on when it was all thinking: without it, and with one small step to take now', async () => {
    // Request 2 of the third scored run: 16,384 tokens of thinking, and the turn ended there.
    const sent: Body[] = []
    const { loop, stats, items, notices } = await run((body, n) => {
      sent.push(body)
      if (n === 1) return { calls: [{ name: 'Read', args: { file_path: FILES[0] } }] }
      return n === 2 ? { thinking: 'What about "accommodate"? '.repeat(40), cut: true, outputTokens: 16384, reasoningTokens: 16384 } : { text: 'Done.' }
    })
    expect(stats[0]).toMatchObject({ steps: 3, stopReason: 'stop' })
    const [, before, after] = sent.map((body) => body.messages!)
    expect(after!.slice(0, before!.length)).toEqual(before)
    expect(after!.slice(before!.length)).toEqual([
      { role: 'user', content: expect.stringMatching(/^\[CTB Code: Your last answer was cut off after 16,384 tokens, while you were still thinking\..* at most 200 lines, .*\]$/) }
    ])
    // The transcript keeps the thinking, and says what happened to it.
    expect(items.filter((i) => i.kind === 'thinking')).toHaveLength(1)
    expect(notices).toEqual([
      'The answer was cut off after 16,384 tokens, before the model got past thinking, so nothing was said or done. Asked it to take one small step now.'
    ])
    expect(loop.history.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
  })

  it('asks for a shorter call when the server has left the call out, and goes on', async () => {
    for (const text of ['', 'I will write the whole game now.']) {
      const { loop, stats, notices } = await run((_, n) => (n === 1 ? { text, cut: true, outputTokens: 16384 } : { text: 'Done.' }))
      expect(stats[0]).toMatchObject({ steps: 2, stopReason: 'stop' })
      expect(notices).toEqual(['The answer was cut off after 16,384 tokens, in a tool call that the server then left out, so nothing was done. Asked the model for a shorter call.'])
      const asked = loop.history.findLast((m) => m.role === 'user')!
      expect(JSON.stringify(asked)).toMatch(/cut off after 16,384 tokens, in the middle of a tool call that was too long\. .* at most 200 lines/)
      expect(loop.history.map((m) => m.role)).toEqual(text ? ['user', 'assistant', 'user', 'assistant'] : ['user', 'assistant'])
    }
  })

  it('stops after three in a row that did nothing, and can go on from there', async () => {
    const half = { calls: [{ name: 'Write', args: { file_path: 'half.js', content: 'x' } }], cut: true }
    const thought = { thinking: 'On and on.', cut: true, outputTokens: 16384, reasoningTokens: 16384 }
    const { loop, stats, notices } = await run((_, n) => [thought, half, thought][n - 1] ?? { text: 'Going on.' }, [TASK, 'continue'])
    expect(stats.map((s) => [s.steps, s.stopReason])).toEqual([[3, 'max_tokens'], [1, 'stop']])
    expect(notices.at(-1)).toMatch(/^3 answers in a row were too long and were cut off before they did anything, so the loop stopped\./)
    // The call has its result, and no message is empty.
    expect(loop.history.map((m) => m.blocks.map((b) => b.type))).toEqual([['text', 'text'], ['tool_call'], ['tool_result'], ['text'], ['text']])
  })

  it('ends the turn as before when it got as far as saying something', async () => {
    const { stats } = await run(() => ({ thinking: 'Hm.', text: 'First of all,', cut: true }))
    expect(stats[0]).toMatchObject({ steps: 1, stopReason: 'length' })
  })

  it('runs no call that was cut off, even one that reads as whole, and asks for less the fuller the window is', async () => {
    const half: MockAnswer = { calls: [{ name: 'Write', args: { file_path: 'half.js', content: 'export const a = [' } }] }
    const asked = async (prompt: string, cut: string) => {
      const { script } = server(2.7, (_, n) => (n === 1 ? { ...half, cut } : { text: 'Done.' }))
      const { items, stats } = await run(script, [prompt])
      expect(stats[0]).toMatchObject({ steps: 2, stopReason: 'stop' })
      expect(existsSync(join(dir, 'half.js'))).toBe(false)
      const [write] = toolItems(items)
      expect(write).toMatchObject({ name: 'Write', status: 'error' })
      return Number(/about (\d+) lines in each answer/.exec(write!.result!)![1])
    }
    expect(await asked(TASK, 'length')).toBe(200)
    // Z.ai's word for an answer that reached the window's end.
    const nearlyFull = await asked(`${TASK} ${'Some notes. '.repeat(6600)}`, 'model_context_window_exceeded')
    expect(nearlyFull).toBeGreaterThan(50)
    expect(nearlyFull).toBeLessThan(150)
  })
})

describe('compacting a conversation that no longer fits', () => {
  it('shortens it enough to be summarized', async () => {
    const asksForSummary = (messages: string) => messages.includes('Summarize this conversation')
    const size = { window: WINDOW }
    const { prompts, script } = server(
      2.7,
      (body, n) => (asksForSummary(JSON.stringify(body.messages)) ? { text: 'The goal: three stickers.' } : n === 1 ? readAll : { text: 'Done.' }),
      size
    )
    const { loop } = await run(script, [TASK], async (loop) => {
      // The model is served with half the window from here on.
      size.window = 16384
      await loop.compact(new AbortController().signal, 'manual')
    })
    const summaries = prompts.filter((p) => asksForSummary(p.messages))
    expect(summaries.map((p) => p.refused)).toEqual([true, false])
    expect(summaries[1]!.messages).toContain(TASK)
    // It gave up no more of the reads than it had to.
    expect(summaries[1]!.tokens).toBeGreaterThan(16384 * 0.7)
    expect(loop.history).toHaveLength(1)
    expect(JSON.stringify(loop.history)).toContain('The goal: three stickers.')
  })
})

describe('PromptSize', () => {
  it('starts from the last count, and guesses only at what changed since', () => {
    const size = new PromptSize()
    expect(size.tokens(28_000)).toBe(10_000)
    // A server that fits more into a token than the guess: the count holds, and new text is guessed as usual.
    size.counted(28_000, 8000)
    expect(size.tokens(28_000)).toBe(8000)
    expect(size.tokens(28_000 + 2800)).toBe(9000)
    // Denser text than the guess: what comes next is taken to be as dense.
    size.counted(30_000, 20_000)
    expect(size.tokens(33_000)).toBe(22_000)
    expect(size.tokens(15_000)).toBe(10_000)
  })

  it('ignores a count that leaves out what the server had cached', () => {
    const size = new PromptSize()
    size.counted(28_000, 9000)
    size.counted(31_000, 300)
    expect(size.tokens(28_000)).toBe(9000)
    size.forget()
    expect(size.tokens(28_000)).toBe(10_000)
  })
})

describe('what counts as sent', () => {
  const thought = 'Let me think about it. '.repeat(100)
  const answer = (provider?: 'openai' | 'anthropic'): AssistantMessage => ({
    role: 'assistant',
    blocks: [
      { type: 'thinking', text: thought },
      { type: 'text', text: 'Reading.' },
      { type: 'tool_call', id: 'c1', name: 'Read', input: { file_path: 'a.js' } }
    ],
    ...(provider ? { native: { provider, model: 'm', message: {} } } : {})
  })
  const without = 'Reading.'.length + 'Read'.length + '{"file_path":"a.js"}'.length
  const ollama = new OllamaProvider('ornith-1.5:9b', { host: 'http://127.0.0.1:11434', numCtx: WINDOW })
  const generic = new OpenAIProvider('m', { baseURL: 'http://127.0.0.1:1/v1', apiKey: '', flavor: 'generic' })
  const glm = new OpenAIProvider('glm-5.4', { baseURL: 'http://127.0.0.1:1/v1', apiKey: 'k', flavor: 'zai' })
  const claude = new AnthropicProvider('claude-opus-5-5', { apiKey: 'k' })

  it.each([
    ['Ollama', ollama, answer(), false],
    ['an OpenAI-format server', generic, answer('openai'), false],
    ['GLM', glm, answer('openai'), true],
    ['Claude', claude, answer('anthropic'), true],
    ['Claude, given another model’s answer', claude, answer('openai'), false]
  ])('includes thinking only where it goes back: %s', (_, provider, message, sent) => {
    const chars = sentChars([message], (m) => provider.sendsThinking(m))
    expect(chars).toBe(without + (sent ? thought.length : 0))
    // And the request agrees.
    const native = {
      openai: { role: 'assistant', content: 'Reading.', reasoning_content: thought },
      anthropic: { role: 'assistant', content: [{ type: 'thinking', thinking: thought, signature: 's' }] }
    }
    const by = message.native?.provider as keyof typeof native | undefined
    const real: AssistantMessage = by ? { ...message, native: { provider: by, model: 'm', message: native[by] } } : message
    const body = JSON.stringify(provider.buildBody({ system: '', messages: [real], tools: [], maxTokens: 1 }))
    expect(body.includes(thought.slice(0, 50))).toBe(sent)
  })
})

describe('cutNewestResults', () => {
  const results = (lengths: number[]): Message[] => [
    { role: 'user', blocks: [{ type: 'text', text: TASK }] },
    { role: 'user', blocks: lengths.map((n, i) => ({ type: 'tool_result', callId: `c${i}`, name: 'Read', content: 'x'.repeat(n) })) }
  ]
  const lengthsOf = (messages: Message[]) => messages.at(-1)!.blocks.map((b) => (b.type === 'tool_result' ? b.content.length : 0))

  it('cuts the longest to one common length, and leaves the short ones whole', () => {
    const messages = results([9000, 300, 5000, 8000])
    const seen: string[] = []
    const { cut, longest, chars } = cutNewestResults(messages, 5000, 1000, (id) => seen.push(id))
    expect({ cut, longest, chars, seen }).toEqual({ cut: 2, longest: 6000, chars: 5000, seen: ['c0', 'c3'] })
    expect(lengthsOf(messages)).toEqual([6000, 300, 5000, 6000])
  })

  it('leaves each at least what it is told to', () => {
    const messages = results([9000, 300, 5000])
    expect(cutNewestResults(messages, 14_000, 1000, () => {})).toEqual({ cut: 2, longest: 1000, chars: 12_000 })
    expect(lengthsOf(messages)).toEqual([1000, 300, 1000])
  })

  it('touches only the last message', () => {
    const messages = [...results([5000]), { role: 'assistant', blocks: [] } as Message]
    expect(cutNewestResults(messages, 4000, 1000, () => {}).cut).toBe(0)
  })
})

describe('dropOldestCalls', () => {
  const say = (text: string): Message => ({ role: 'user', blocks: [{ type: 'text', text }] })
  const exchange = (id: string, calls = 1): Message[] => [
    { role: 'assistant', blocks: Array.from({ length: calls }, (_, i) => ({ type: 'tool_call' as const, id: `${id}${i}`, name: 'Read', input: { file_path: `${id}.js` } })) },
    { role: 'user', blocks: Array.from({ length: calls }, (_, i) => ({ type: 'tool_result' as const, callId: `${id}${i}`, name: 'Read', content: 'x'.repeat(280) })) }
  ]
  const answer = (text: string): Message => ({ role: 'assistant', blocks: [{ type: 'text', text }] })
  const kept = (messages: Message[]) =>
    messages.map((m) => m.blocks.map((b) => (b.type === 'text' ? b.text : b.type === 'tool_call' ? `${b.id}()` : b.type === 'tool_result' ? `=${b.callId}` : '')).join(' | '))

  it('drops whole exchanges, oldest first, keeps what was said, and notes what is gone once', () => {
    const messages = [say(TASK), ...exchange('a', 2), ...exchange('b'), answer('Done.'), say('Now the tests.'), ...exchange('c'), ...exchange('d')]
    const total = sentChars(messages, () => false) / 2.8
    const first = dropOldestCalls([...messages], { total, charsPerToken: 2.8, to: total - 150 })
    expect(first.dropped).toBe(2)

    const { dropped, total: left } = dropOldestCalls(messages, { total, charsPerToken: 2.8, to: 0 })
    expect(dropped).toBe(4)
    expect(kept(messages)).toEqual([
      `${TASK} | [CTB Code: 3 earlier tool calls and what came back were left out here, to save context.]`,
      'Done.',
      'Now the tests. | [CTB Code: 1 earlier tool call and what came back were left out here, to save context.]',
      'd0()',
      '=d0'
    ])
    const notes = 2 * '[CTB Code: 3 earlier tool calls and what came back were left out here, to save context.]'.length
    expect(Math.abs(left - (sentChars(messages, () => false) - notes) / 2.8)).toBeLessThan(2)
  })

  it('lets a long turn go on in a very small window, where stubs alone fill it', async () => {
    const small = { window: 6000 }
    const { prompts, script } = server(
      2.5,
      (_, n) => (n < 12 ? { text: 'Next.', calls: FILES.map((file_path) => ({ name: 'Read', args: { file_path, offset: 10 * n, limit: 5 } })) } : { text: 'Done.' }),
      small
    )
    const { stats, notices } = await run(script)
    expect(stats[0]!.stopReason).toBe('stop')
    expect(notices.some((n) => /^Context full: left out the \d+ oldest tool call/.test(n))).toBe(true)
    for (const { messages } of prompts) expect(messages).toContain(TASK)
    expect(prompts.at(-1)!.messages).toMatch(/\[CTB Code: \d+ earlier tool calls and what came back were left out here/)
  })
})
