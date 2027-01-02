import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { HookInput, Options } from '@anthropic-ai/claude-agent-sdk'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { AppSettings, ModelProfile, SessionSnapshot, TranscriptItem } from '@shared/types'
import { ClaudeAgentEngine } from '../src/main/engines/claude-agent-sdk'
import type { LaneHost } from '../src/main/engines/types'
import type { Workdir } from '../src/main/workspace'
import { serve } from './helpers/hosted'

// The lane that runs Claude Code, with a stand-in for Claude Code itself: it
// says what a test has it say, and notes how it was started and what it was
// asked to stop.
let says: (interrupted: Promise<void>) => AsyncGenerator<object>
let started: Options
const stopTask = vi.fn(async () => undefined)
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: ({ options }: { options: Options }) => {
    started = options
    let stop = (): void => {}
    const interrupted = new Promise<void>((resolve) => (stop = resolve))
    return Object.assign(says(interrupted), { interrupt: async () => stop(), stopTask, close() {} })
  }
}))
/** Each time that the lane asked git what has changed. The answer takes as long as the computer is busy. */
const looks: Promise<unknown>[] = []
vi.mock('../src/main/workspace', async (original) => {
  const real = await original<typeof import('../src/main/workspace')>()
  const workdirDiff: typeof real.workdirDiff = (...args) => {
    const look = real.workdirDiff(...args)
    looks.push(look)
    return look
  }
  return { ...real, workdirDiff }
})
/** The lane has asked, git has answered, and the lane has made up its mind. */
const looked = async () => {
  await sleep(0)
  await Promise.allSettled(looks)
  await sleep(0)
}
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const event = (type: string, more: object = {}) => ({ type: 'stream_event', parent_tool_use_id: null, event: { type, ...more } })
const retries = (status: number | null) => ({ type: 'system', subtype: 'api_retry', error_status: status, attempt: 1, max_retries: 10, retry_delay_ms: 1000 })
const result = (more: object = {}) => ({
  ...{ type: 'result', subtype: 'success', is_error: false, result: 'Done.', num_turns: 1, total_cost_usd: 0, duration_ms: 1, duration_api_ms: 1, stop_reason: 'end_turn' },
  ...more
})

// A folder of its own: the tests that run beside these keep files in the one for all, and take them away again.
const plain: Workdir = { path: mkdtempSync(join(tmpdir(), 'ctb-sdk-')), isolation: 'shared', isGitRepo: false }
afterAll(() => rmSync(plain.path, { recursive: true }))

async function turn(generator: typeof says, more: Partial<ModelProfile> = {}, workdir = plain, maxStepsPerTurn = 3) {
  says = generator
  stopTask.mockClear()
  vi.stubEnv('ZAI_API_KEY', 'k')
  const notices: string[] = []
  const trace: { kind: string; title: string; summary?: string; data?: unknown }[] = []
  const items = new Map<string, TranscriptItem>()
  const known = {
    notice: (_level: string, text: string) => notices.push(text),
    trace: (entry: (typeof trace)[number]) => trace.push(entry),
    newId: () => `i${items.size}`,
    addItem: (item: TranscriptItem) => items.set(item.id, item),
    patchItem: (id: string, patch: object) => items.set(id, { ...items.get(id)!, ...patch } as TranscriptItem)
  }
  const host = new Proxy(known as unknown as LaneHost, { get: (_target, name) => (name in known ? known[name as keyof typeof known] : () => undefined) })
  const profile = { ...DEFAULT_PROFILES.find((p) => p.id === 'claude-code-glm')!, ...more }
  const engine = await ClaudeAgentEngine.create(host, profile, profile.contextWindow, { servers: [], maxStepsPerTurn, lanesTakeTurns: true } as unknown as AppSettings, workdir, undefined, new AbortController().signal)
  const stats = await engine.send('Hello', new AbortController().signal)
  await engine.dispose()
  return { notices, trace, items: [...items.values()], stopReason: stats?.stopReason, costUsd: stats?.costUsd, url: profile.baseUrl }
}

it('ends the turn when another server rejects the key, instead of trying it ten times', async () => {
  const { notices, stopReason, url } = await turn(async function* (interrupted) {
    yield retries(401)
    await interrupted
    yield result({ subtype: 'error_during_execution' })
  })
  expect(notices).toEqual([`The server at ${url} rejected the API key (401). Check the key in the environment variable this model uses.`])
  expect(stopReason).toBe('error')
})

it('asks for the effort of its profile, of any model', async () => {
  const effort = async (more: Partial<ModelProfile>) => {
    await turn(async function* () {
      yield result()
    }, more)
    return started.effort
  }
  expect(await effort({ effort: 'low' })).toBe('low')
  expect(await effort({ effort: 'medium', model: 'claude-sonnet-5-6', baseUrl: undefined })).toBe('medium')
  // Left to Claude Code, which then asks for "high".
  expect(await effort({})).toBeUndefined()
})

it('lets Claude Code try again after any other failure', async () => {
  const { notices, stopReason } = await turn(async function* () {
    yield retries(529)
    yield result()
  })
  expect(notices).toEqual(['API request failed (529); Claude Code retries (1/10) in 1 s.'])
  expect(stopReason).toBe('end_turn')
})

it('says how to go on when a server of your own ran out of memory', async () => {
  const guard = 'API Error: 400 oMLX memory guard: Request aborted mid-prefill: process memory limit exceeded (usage 23.5 GB).'
  const { notices, stopReason } = await turn(async function* () {
    yield result({ is_error: true, result: guard })
  })
  expect(notices).toEqual([expect.stringContaining(`${guard}\nSend “continue” to try once more. If that fails too, give this model’s profile a smaller context window`)])
  expect(stopReason).toBe('error')
})

it('says where the trouble is when a hosted API has nothing but errors, and how to go on', async () => {
  // All that two lanes of the ninth scored run got: eleven tries, and this.
  const words = (status: number) => `API Error: ${status} The service is temporarily unavailable. Please try again later.`
  const said = async (status: number, more: Partial<ModelProfile>) =>
    (
      await turn(async function* () {
        yield result({ is_error: true, result: words(status) })
      }, more)
    ).notices
  vi.stubEnv('KILO_API_KEY', 'k')
  const kilo = { apiKeyEnv: 'KILO_API_KEY', baseUrl: 'https://ai-gateway.kilo.ai/api' }
  expect(await said(503, kilo)).toEqual([`${words(503)}\nThe trouble is at Kilo, and may last for hours. To go on now, add a lane with another model: More models… there shows all that Kilo has.`])
  // No trouble of the host's, and no host at all.
  expect(await said(400, kilo)).toEqual([words(400)])
  expect(await said(503, { apiKeyEnv: undefined, baseUrl: undefined })).toEqual([words(503)])
})

it('takes no answer for one in which the server gave up, though Claude Code does', async () => {
  // What Claude Code said of the last lane of the fifth scored run: success, with the server's error at the end of the answer.
  const { session } = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-28-addition-speed-game.json'), 'utf8')) as { session: SessionSnapshot }
  const said = session.lanes.at(-1)!.trace.find((entry) => entry.title.startsWith('Result:'))!.data as { subtype: string; is_error: boolean; result: string }
  expect(said).toMatchObject({ subtype: 'success', is_error: false })
  const { notices, stopReason } = await turn(async function* () {
    yield result(said)
  })
  expect(notices).toEqual([expect.stringMatching(/^The server gave up in the middle of this answer: Request aborted during generation: process memory limit exceeded .*context length\.\nSend “continue”/)])
  expect(stopReason).toBe('error')
  // An answer that only speaks of such an error is one.
  const about = await turn(async function* () {
    yield result({ result: 'It ended with "[Error: Request aborted]", so I ran it again. All tests pass.' })
  })
  expect(about).toMatchObject({ notices: [], stopReason: 'end_turn' })
})

it('counts the lines that only say how an answer is coming along', async () => {
  const { trace } = await turn(async function* () {
    yield result()
  })
  const progress = [{ type: 'stream_event' }, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: 7 }]
  const lines = [...progress, ...progress, { type: 'stream_event' }, { type: 'assistant' }, { type: 'keep_alive' }, { type: 'system', subtype: 'status' }]
  trace.length = 0
  const code = `for (const line of ${JSON.stringify(lines)}) console.log(JSON.stringify(line))`
  const child = started.spawnClaudeCodeProcess!({ command: process.execPath, args: ['-e', code], env: process.env, signal: new AbortController().signal })
  await once(child.stdout.resume(), 'end')
  expect(trace.filter(({ title }) => title.startsWith('◀')).map(({ title, summary }) => [title, summary])).toEqual([
    ['◀ Claude Code → SDK: assistant', 'after 3 stream_event and 2 thinking_tokens lines (tokens as they arrived; not shown one by one)'],
    ['◀ Claude Code → SDK: system / status', undefined]
  ])
})

it('records a long line with every character whole, though one may arrive in two parts', async () => {
  const { trace } = await turn(async function* () {
    yield result()
  })
  trace.length = 0
  const code = `console.log(JSON.stringify({ type: 'user', text: ' ' + '점수'.repeat(50_000) }))`
  const child = started.spawnClaudeCodeProcess!({ command: process.execPath, args: ['-e', code], env: process.env, signal: new AbortController().signal })
  await once(child.stdout.resume(), 'end')
  expect(trace.find(({ title }) => title === '◀ Claude Code → SDK: user')?.data).toEqual({ type: 'user', text: ` ${'점수'.repeat(50_000)}` })
})

it('stops at the limit of requests per message, and says so as the other loop does', async () => {
  const { notices, stopReason } = await turn(async function* () {
    yield result({ subtype: 'error_max_turns', is_error: true, stop_reason: 'tool_use', errors: ['Reached maximum number of turns (3)'] })
  })
  expect(started.maxTurns).toBe(3)
  expect(notices).toEqual(['Stopped after 3 model requests in one turn. Send "continue" to let it go on.'])
  expect(stopReason).toBe('max_steps')
})

it('says when the model writes much slower than before, and does not count the time it reads', async () => {
  // A server of your own, which is asked first whether it is an Ollama.
  const server = createServer((_, res) => void res.writeHead(404).end('{}')).listen(0, '127.0.0.1')
  await once(server, 'listening')
  let now = 0
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const { notices } = await turn(async function* () {
    for (const seconds of [4, 4, 4, 20, 20]) {
      yield event('message_start', { message: { id: `m${now}` } })
      now += 60_000
      yield event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'A' } })
      now += seconds * 1000
      yield event('message_delta', { usage: { output_tokens: 100 } })
      yield event('message_stop')
    }
    yield result()
  }, { baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, apiKeyEnv: undefined })
  server.closeAllConnections()
  server.close()
  expect(notices.filter((text) => text.includes('slow'))).toEqual([expect.stringContaining('it now writes about 5 tokens a second, and wrote about 25 before.')])
})

it('stops when the window is full for the third time in a row and no file has changed', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ctb-circles-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim()
  git('init', '-q')
  git('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '--allow-empty', '-m', 'Base')
  const repository: Workdir = { path: folder, isolation: 'worktree', isGitRepo: true, baseCommit: git('rev-parse', 'HEAD') }
  const window = { contextWindow: 65536, maxOutputTokens: 16384 }
  /** The window fills once for each step, which comes first. How many times until the lane stops? */
  const fills = async (steps: (() => void)[], more: Partial<ModelProfile> = window, workdir = repository) => {
    let filled = 0
    const { notices, stopReason } = await turn(async function* (interrupted) {
      let stopped = false
      void interrupted.then(() => (stopped = true))
      // A first answer takes longer than git, and so does a summary.
      await looked()
      for (const step of steps) {
        step()
        filled++
        // As Claude Code says it: again every half minute.
        yield* [0, 900, 1800].map((compact_output_chars) => ({ type: 'system', subtype: 'status', status: 'compacting', compact_output_chars }))
        await looked()
        if (stopped) return yield result({ subtype: 'error_during_execution', is_error: true, errors: ['[ede_diagnostic] …'] })
        yield { type: 'system', subtype: 'status', status: null, compact_result: 'success' }
      }
      yield result()
    }, more, workdir)
    return { filled, notices, stopReason }
  }
  const [read, write] = [() => {}, () => writeFileSync(join(folder, 'game.js'), String(Math.random()))]
  try {
    expect(await fills([read, read, read, read])).toEqual({
      filled: 3,
      notices: [expect.stringMatching(/^Stopped: this conversation has filled the window 3 times in a row with no file changed in between.* of 65,536 tokens it happens at 36,152\..* Send “continue”/)],
      stopReason: 'no_progress'
    })
    // A file that Bash wrote counts, and starts the count again. So does the same file, changed.
    expect(await fills([read, read, write, read, read, write, read, read])).toEqual({ filled: 8, notices: [], stopReason: 'end_turn' })
    expect((await fills([write, read, read, read, read])).filled).toBe(4)
    // Claude itself has a large window. Without git, there is only what Claude Code's own tools changed.
    expect((await fills([read, read, read, read], { ...window, model: 'claude-sonnet-5-6', baseUrl: undefined })).filled).toBe(4)
    expect((await fills([read, read, read, read], window, plain)).filled).toBe(3)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

it('stops a subagent that has made as many requests as a lane may, and no other', async () => {
  const began = (call: string, task: string) => ({ type: 'system', subtype: 'task_started', task_id: task, tool_use_id: call })
  const answers = (call: string, id: string, ...blocks: string[]) => blocks.map((type) => ({ type: 'assistant', parent_tool_use_id: call, message: { id, content: [{ type, name: 'Read' }] } }))
  const { notices, stopReason } = await turn(async function* () {
    yield began('endless', 'task-1')
    yield began('done in three', 'task-2')
    for (const id of ['a', 'b', 'c', 'd']) yield* answers('endless', id, 'text', 'tool_use', 'tool_use')
    yield* [...answers('done in three', 'e', 'tool_use'), ...answers('done in three', 'f', 'tool_use'), ...answers('done in three', 'g', 'text')]
    yield result()
  })
  expect(stopTask.mock.calls).toEqual([['task-1']])
  expect(notices).toEqual(['Stopped a subagent after 3 model requests, as many as a lane may make in one turn.'])
  expect(stopReason).toBe('end_turn')
})

let calls = 0
/** A request, a call in its answer, and the result, as Claude Code reports them. */
const did = (name: string, input: object, output: string, { failed = false, subagent = null as string | null, id = `call-${++calls}` } = {}) => [
  ...(subagent ? [] : [event('message_start', { message: { id: `answer-${id}` } })]),
  { type: 'assistant', parent_tool_use_id: subagent, message: { id: `answer-${id}`, content: [{ type: 'tool_use', id, name, input }] } },
  { type: 'user', parent_tool_use_id: subagent, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: failed, content: output }] } }
]
const ran = (command: string, output: string, more: { failed?: boolean; subagent?: string } = {}) => did('Bash', { command }, output, more)

it('says at the end which tests failed when they were last run', async () => {
  const notices = async (...messages: object[][]) => {
    const said = await turn(async function* () {
      yield* messages.flat()
      yield result()
    })
    return said.notices
  }
  const failed = ['When the model last ran “npm test”, it failed, so something may not work.']
  expect(await notices(ran('npm test', 'Exit code 1\n✖ adds (0.3ms)', { failed: true }))).toEqual(failed)
  // `tail` ends well, whatever goes through it.
  const piped = ran('npm test 2>&1 | tail -20', 'ℹ pass 1\nℹ fail 1')
  expect(await notices(piped)).toEqual(failed)
  expect(await notices(piped, ran('npm test 2>&1 | tail -20', 'ℹ pass 2\nℹ fail 0'))).toEqual([])
  // A subagent may have run them since.
  expect(await notices(piped, ran('npm test', 'ℹ pass 2\nℹ fail 0', { subagent: 'agent' }))).toEqual([])
  // You did not allow it, or stopped it: it ran no tests.
  expect(await notices(ran('npm test', "The user doesn't want to proceed with this tool use.", { failed: true }))).toEqual([])
  // It may have mended them since. Muse did, with its last request (book/checking-the-work.md).
  const edit = (more = {}) => did('Edit', { file_path: join(plain.path, 'sum.js') }, 'The file has been updated successfully.', more)
  const outdated = ['Nobody has run “npm test” since the last change. Before that it failed, so it may still not pass.']
  expect(await notices(piped, edit())).toEqual(outdated)
  expect(await notices(piped, edit({ subagent: 'agent' }))).toEqual(outdated)
  expect(await notices(piped, edit({ failed: true }))).toEqual(failed)
})

describe('near the end of a turn', () => {
  let folder: string
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'ctb-end-'))
    for (const name of ['sum.js', 'sum.test.js']) writeFileSync(join(folder, name), '')
  })
  afterEach(() => rmSync(folder, { recursive: true }))

  /** What Claude Code hears from the lane when the calls of an answer are done, before the next request. */
  const heard = async (ids: string[], more: object = {}) => {
    const input = { hook_event_name: 'PostToolBatch', tool_calls: ids.map((tool_use_id) => ({ tool_use_id })), ...more } as unknown as HookInput
    const answer = await started.hooks!.PostToolBatch![0]!.hooks[0]!(input, undefined, { signal: new AbortController().signal })
    return (answer as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext
  }
  const edit = (id: string) => did('Edit', { file_path: join(folder, 'sum.js') }, 'The file has been updated successfully.', { id })
  const run = (id: string) => did('Bash', { command: 'node sum.test.js' }, 'Exit code 1\nAssertionError', { id, failed: true })

  it('tells the model so, and what nobody has checked yet, as the other loop does', async () => {
    const words: (string | undefined)[] = []
    const { notices, trace } = await turn(
      async function* () {
        for (const step of [edit, run, edit, edit, edit, run]) {
          const id = `step-${words.length + 1}`
          yield* step(id)
          words.push(await heard([id]))
        }
        yield result({ subtype: 'error_max_turns', is_error: true })
      },
      {},
      { ...plain, path: folder },
      7
    )
    expect(words).toEqual([
      undefined,
      '[CTB Code: 5 model requests are left in this turn; then the loop stops until the user says to continue. When you last ran sum.test.js, it failed. Before anything else that is left, find out why sum.test.js failed, fix that, and run it again. Then end with a short summary: what you changed, what works, and what is left.]',
      ...[undefined, undefined, undefined],
      '[CTB Code: This is the last model request in this turn. Do not call any more tools: reply with a short summary of what you changed, what works, and what is left. Say, too, that sum.test.js failed when last run.]'
    ])
    expect(notices).toEqual([
      '5 requests left in this turn: asked the model to see why sum.test.js failed, fix what does not work and sum up.',
      'Last request of this turn: asked the model for its summary.',
      'Stopped after 7 model requests in one turn. Send "continue" to let it go on.',
      'When the model last ran sum.test.js, it failed, so something may not work.'
    ])
    expect(trace.filter(({ title }) => title.startsWith('Reminder')).map(({ title }) => title)).toEqual(['Reminder added to request #3', 'Reminder added to request #7'])
  })

  it('knows a file by its real path, too, which is what Claude Code calls it', async () => {
    const link = `${folder}-link`
    symlinkSync(folder, link)
    let words: string | undefined
    await turn(
      async function* () {
        yield* did('Write', { file_path: join(realpathSync(folder), 'sum.js') }, 'File created successfully.', { id: 'real' })
        words = await heard(['real'])
        yield result()
      },
      {},
      { ...plain, path: link },
      6
    )
    rmSync(link)
    expect(words).toContain('Nobody has run sum.test.js since the last change.')
  })

  it('waits for the results of these calls, which come by another way', async () => {
    let words: string | undefined
    await turn(
      async function* () {
        const [request, call, done] = edit('late')
        yield request!
        yield call!
        const answer = heard(['late'])
        yield done!
        words = await answer
        yield result()
      },
      {},
      { ...plain, path: folder },
      6
    )
    expect(words).toContain('Nobody has run sum.test.js since the last change. Before anything else that is left, run sum.test.js with Bash, and fix what fails.')
  })

  it('leaves a subagent alone, and asks a model that has written nothing to do it all now', async () => {
    const words: (string | undefined)[] = []
    await turn(
      async function* () {
        yield* did('Read', { file_path: join(folder, 'sum.js') }, '1', { id: 'read' })
        words.push(await heard(['read'], { agent_id: 'a1' }), await heard(['read']))
        yield result()
      },
      {},
      { ...plain, path: folder },
      6
    )
    expect(words).toEqual([undefined, expect.stringMatching(/^\[CTB Code: 5 model requests are left in this turn; .* Nothing is written yet\. If the task needs changes, make them now, as many in one answer as you can, .*\]$/)])
  })
})

describe('on a server of your own', () => {
  /** One turn on a server that answers every request with this. */
  async function onServer(status: number, body: object, generator: (ask: () => Promise<number>) => AsyncGenerator<object>) {
    const server = createServer((_, res) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const { port } = server.address() as AddressInfo
    const ask = async () => (await fetch(`${started.env!['ANTHROPIC_BASE_URL']}/v1/messages`, { method: 'POST', body: '{}' })).status
    const said = await turn(() => generator(ask), { baseUrl: `http://127.0.0.1:${port}`, apiKeyEnv: undefined })
    server.closeAllConnections()
    server.close()
    return { ...said, port }
  }

  it('goes through the relay, says what the server complains of, and says each error once', async () => {
    const { notices, stopReason, port, trace } = await onServer(507, { error: { message: 'No memory left' } }, async function* (ask) {
      yield retries(await ask())
      // Claude Code says it as an answer, and as the result of the turn. It knows the relay only.
      const words = `API Error: 507 No memory left. This is a server-side issue. Check your inference gateway (${new URL(started.env!['ANTHROPIC_BASE_URL']!).host}).`
      yield { type: 'assistant', error: 'server_error', parent_tool_use_id: null, message: { id: 'm', content: [{ type: 'text', text: words }] } }
      yield result({ is_error: true, result: words })
    })
    expect(notices).toEqual([
      'API request failed (507: No memory left); Claude Code retries (1/10) in 1 s.',
      `API Error: 507 No memory left. This is a server-side issue. Check your inference gateway (127.0.0.1:${port}).`
    ])
    expect(stopReason).toBe('error')
    expect(started.env!['ANTHROPIC_BASE_URL']).not.toContain(String(port))
    expect(started.env!['NO_PROXY']).toMatch(/(^|,)127\.0\.0\.1$/)
    const { env } = trace.find(({ title }) => title.startsWith('query()'))!.data as { env: Record<string, string> }
    expect(env['ANTHROPIC_BASE_URL']).toBe(`${started.env!['ANTHROPIC_BASE_URL']} (a relay to http://127.0.0.1:${port}, which keeps a request while that server is gone)`)
  })

  it('says that the connection broke, and leaves nothing as if it were still being written', async () => {
    const { notices, items } = await onServer(404, {}, async function* () {
      yield event('message_start', { message: { id: 'm1' } })
      yield event('content_block_start', { index: 0, content_block: { type: 'text' } })
      yield event('content_block_stop', { index: 0 })
      yield event('content_block_start', { index: 1, content_block: { type: 'tool_use', id: 't1', name: 'Write' } })
      yield retries(null)
      yield event('message_start', { message: { id: 'm2' } })
      yield event('content_block_start', { index: 0, content_block: { type: 'text' } })
      yield result()
    })
    expect(notices).toEqual(['The connection to 127.0.0.1 broke; Claude Code retries (1/10) in 1 s.'])
    expect(items.filter(({ kind }) => kind !== 'step')).toMatchObject([{ kind: 'assistant', streaming: false }, { name: 'Write', status: 'interrupted' }, { kind: 'assistant', streaming: false }])
  })
})

describe('on a free model', () => {
  const free = (id: string) => DEFAULT_PROFILES.find((p) => p.id === `claude-code-${id}`)!
  const KILO = free('kilo-nemotron-3.5-super-vl')
  const NVIDIA = free('nvidia-nemotron-3.5-super-vl')
  const { fetch } = globalThis
  afterEach(() => vi.unstubAllGlobals())
  const done = async function* () {
    yield result()
  }
  const startedWith = (trace: Awaited<ReturnType<typeof turn>>['trace']) => (trace.find(({ title }) => title.startsWith('query()'))!.data as { env: Record<string, string> }).env

  it('of a host that wants no key gets one that means nothing, and the relay takes that out', async () => {
    vi.stubEnv('KILO_API_KEY', undefined)
    vi.stubEnv('ANTHROPIC_API_KEY', 'yours')
    const { trace } = await turn(done, KILO)
    const { ANTHROPIC_BASE_URL: here, ANTHROPIC_AUTH_TOKEN, ANTHROPIC_API_KEY } = started.env!
    expect(startedWith(trace)['ANTHROPIC_BASE_URL']).toBe(`${here} (a relay to https://ai-gateway.kilo.ai/api, which takes out the key that Claude Code always sends)`)
    // Without one of its own, Claude Code would send your login.
    expect(ANTHROPIC_AUTH_TOKEN).toMatch(/^\w+$/)
    expect(ANTHROPIC_API_KEY).toBe('')
    expect(started.disallowedTools).not.toContain('WebSearch')
  })

  it('asks the host itself with the key, if you have one', async () => {
    vi.stubEnv('KILO_API_KEY', 'kilo-key')
    await turn(done, KILO)
    expect(started.env).toMatchObject({ ANTHROPIC_BASE_URL: KILO.baseUrl, ANTHROPIC_AUTH_TOKEN: 'kilo-key' })
  })

  /** One request of the lane's, by way of the translator. */
  const ask = async () => {
    const { ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN } = started.env!
    const body = JSON.stringify({ model: 'm', max_tokens: 9, messages: [{ role: 'user', content: 'Hello' }] })
    return (await fetch(`${ANTHROPIC_BASE_URL}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${ANTHROPIC_AUTH_TOKEN}` }, body })).status
  }

  it('costs what its host says, if that is OpenRouter or Kilo, and elsewhere what the prices come to', async () => {
    const answers = async function* () {
      yield event('message_start', { message: { model: 'm', usage: { input_tokens: 1000, output_tokens: 1 } } })
      yield event('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { input_tokens: 1000, output_tokens: 10, cost: 0.0123 } })
      yield event('message_stop')
      yield result({ total_cost_usd: 0.17 })
    }
    vi.stubEnv('KILO_API_KEY', 'kilo-key')
    const pricing = { input: 1, output: 4 }
    expect((await turn(answers, { ...KILO, pricing })).costUsd).toBe(0.0123)
    expect((await turn(answers, { pricing })).costUsd).toBeCloseTo(0.00104, 9)
  })

  it('of a host without Anthropic’s format goes through the translator, and says what is wrong in the host’s words', async () => {
    vi.stubEnv('NVIDIA_API_KEY', 'nvidia-key')
    const asked = serve(() => Response.json({ title: 'Too Many Requests', detail: 'Forty a minute.' }, { status: 429 }))
    const { notices, trace } = await turn(async function* () {
      yield retries(await ask())
      yield result()
    }, NVIDIA)
    expect(notices).toEqual(['Rate limited (429): Forty a minute; Claude Code retries (1/10) in 1 s.'])
    const at = 'integrate.api.nvidia.com/v1/chat/completions'
    expect(asked.map(({ url, headers }) => [url, headers.get('authorization')])).toEqual([[`https://${at}`, 'Bearer nvidia-key']])
    // Each request is in the inspector, and who sent it.
    expect(trace.filter(({ kind }) => kind === 'request' || kind === 'response').map(({ title }) => title)).toEqual([`POST ${at}`, `HTTP 429 from ${at}`])
    expect(startedWith(trace)['ANTHROPIC_BASE_URL']).toContain(`(CTB Code’s translator, which asks https://${at} in OpenAI’s format)`)
    // A key for this lane alone. Anthropic's web search is not to be had there.
    expect(started.env!['ANTHROPIC_AUTH_TOKEN']).not.toBe('nvidia-key')
    expect(started.disallowedTools).toContain('WebSearch')
  })

  it('ends the turn when nothing more is to be had there today', async () => {
    vi.stubEnv('NVIDIA_API_KEY', 'nvidia-key')
    serve(() => Response.json({ detail: 'No more today' }, { status: 429, headers: { 'retry-after': '7200' } }))
    const { notices, stopReason } = await turn(async function* (interrupted) {
      await ask()
      await interrupted
      yield result({ subtype: 'error_during_execution' })
    }, NVIDIA)
    expect(notices).toEqual(['Rate limited (429): No more today. The server takes requests again in 2 h.'])
    expect(stopReason).toBe('error')
  })

  it('says where to make a key that is missing', async () => {
    vi.stubEnv('NVIDIA_API_KEY', undefined)
    await expect(turn(done, NVIDIA)).rejects.toMatchObject({ message: 'No API key: the environment variable NVIDIA_API_KEY is not set.', hint: expect.stringContaining('build.nvidia.com/settings/api-keys') })
  })
})
