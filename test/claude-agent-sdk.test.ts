import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { AppSettings, ModelProfile, SessionSnapshot } from '@shared/types'
import { ClaudeAgentEngine } from '../src/main/engines/claude-agent-sdk'
import type { LaneHost } from '../src/main/engines/types'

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
afterEach(() => vi.unstubAllEnvs())

const retries = (status: number) => ({ type: 'system', subtype: 'api_retry', error_status: status, attempt: 1, max_retries: 10, retry_delay_ms: 1000 })
const result = (more: object = {}) => ({
  ...{ type: 'result', subtype: 'success', is_error: false, result: 'Done.', num_turns: 1, total_cost_usd: 0, duration_ms: 1, duration_api_ms: 1, stop_reason: 'end_turn' },
  ...more
})

async function turn(generator: typeof says, more: Partial<ModelProfile> = {}) {
  says = generator
  stopTask.mockClear()
  vi.stubEnv('ZAI_API_KEY', 'k')
  const notices: string[] = []
  const trace: { kind: string; title: string; summary?: string }[] = []
  const host = new Proxy({ notice: (_level: string, text: string) => notices.push(text), trace: (entry: (typeof trace)[number]) => trace.push(entry) } as unknown as LaneHost, {
    get: (known, name) => (name in known ? known[name as keyof LaneHost] : () => undefined)
  })
  const profile = { ...DEFAULT_PROFILES.find((p) => p.id === 'claude-code-glm')!, ...more }
  const engine = await ClaudeAgentEngine.create(host, profile, profile.contextWindow, { servers: [], maxStepsPerTurn: 3 } as unknown as AppSettings, tmpdir(), undefined)
  const stats = await engine.send('Hello', new AbortController().signal)
  return { notices, trace, stopReason: stats?.stopReason, url: profile.baseUrl }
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

it('stops at the limit of requests per message, and says so as the other loop does', async () => {
  const { notices, stopReason } = await turn(async function* () {
    yield result({ subtype: 'error_max_turns', is_error: true, stop_reason: 'tool_use', errors: ['Reached maximum number of turns (3)'] })
  })
  expect(started.maxTurns).toBe(3)
  expect(notices).toEqual(['Stopped after 3 model requests in one turn. Send "continue" to let it go on.'])
  expect(stopReason).toBe('max_steps')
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
