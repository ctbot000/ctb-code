import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { AppSettings } from '@shared/types'
import { ClaudeAgentEngine } from '../src/main/engines/claude-agent-sdk'
import type { LaneHost } from '../src/main/engines/types'

// The lane that runs Claude Code, with a stand-in for Claude Code itself: its
// first request fails with this status, and it waits before it tries again.
// Then it ends its turn, with this error if there is one.
let status = 0
let error = ''
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: () => {
    let stop = (): void => {}
    const stopped = new Promise<void>((resolve) => (stop = resolve))
    async function* messages() {
      yield { type: 'system', subtype: 'api_retry', error_status: status, attempt: 1, max_retries: 10, retry_delay_ms: 1000 }
      if (status === 401) await stopped
      yield { type: 'result', subtype: status === 401 ? 'error_during_execution' : 'success', is_error: error !== '', result: error || 'Done.', num_turns: 1, total_cost_usd: 0, duration_ms: 1, duration_api_ms: 1, stop_reason: 'end_turn' }
    }
    return Object.assign(messages(), { interrupt: async () => stop(), close() {} })
  }
}))
afterEach(() => vi.unstubAllEnvs())

async function turn(failsWith: number, endsWith = '') {
  status = failsWith
  error = endsWith
  vi.stubEnv('ZAI_API_KEY', 'k')
  const notices: string[] = []
  const host = new Proxy({ notice: (_level: string, text: string) => notices.push(text) } as unknown as LaneHost, {
    get: (known, name) => (name in known ? known[name as keyof LaneHost] : () => undefined)
  })
  const profile = DEFAULT_PROFILES.find((p) => p.id === 'claude-code-glm')!
  const engine = await ClaudeAgentEngine.create(host, profile, profile.contextWindow, { servers: [] } as unknown as AppSettings, tmpdir(), undefined)
  const stats = await engine.send('Hello', new AbortController().signal)
  return { notices, stopReason: stats?.stopReason, url: profile.baseUrl }
}

it('ends the turn when another server rejects the key, instead of trying it ten times', async () => {
  const { notices, stopReason, url } = await turn(401)
  expect(notices).toEqual([`The server at ${url} rejected the API key (401). Check the key in the environment variable this model uses.`])
  expect(stopReason).toBe('error')
})

it('lets Claude Code try again after any other failure', async () => {
  const { notices, stopReason } = await turn(529)
  expect(notices).toEqual(['API request failed (529); Claude Code retries (1/10) in 1 s.'])
  expect(stopReason).toBe('end_turn')
})

it('says how to go on when a server of your own ran out of memory', async () => {
  const guard = 'API Error: 400 oMLX memory guard: Request aborted mid-prefill: process memory limit exceeded (usage 23.5 GB).'
  const { notices, stopReason } = await turn(529, guard)
  expect(notices.at(-1)).toMatch(`${guard}\nSend “continue” to try once more. If that fails too, give this model’s profile a smaller context window`)
  expect(stopReason).toBe('error')
})
