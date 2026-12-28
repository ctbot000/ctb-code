import { tmpdir } from 'node:os'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { AppSettings } from '@shared/types'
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

async function turn(generator: typeof says) {
  says = generator
  stopTask.mockClear()
  vi.stubEnv('ZAI_API_KEY', 'k')
  const notices: string[] = []
  const host = new Proxy({ notice: (_level: string, text: string) => notices.push(text) } as unknown as LaneHost, {
    get: (known, name) => (name in known ? known[name as keyof LaneHost] : () => undefined)
  })
  const profile = DEFAULT_PROFILES.find((p) => p.id === 'claude-code-glm')!
  const engine = await ClaudeAgentEngine.create(host, profile, profile.contextWindow, { servers: [], maxStepsPerTurn: 3 } as unknown as AppSettings, tmpdir(), undefined)
  const stats = await engine.send('Hello', new AbortController().signal)
  return { notices, stopReason: stats?.stopReason, url: profile.baseUrl }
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
