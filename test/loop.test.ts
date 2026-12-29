import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { TranscriptItem } from '@shared/types'
import { WritingSpeed } from '@shared/writing-speed'
import { AgentLoop, type LoopConfig, type LoopHost } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { OpenAIProvider } from '../src/main/providers/openai'
import { TOOLS } from '../src/main/tools'
import { recordingHost } from './helpers/loop-host'
import { startMockOpenAI, type MockServer } from './helpers/mock-openai'

// The agent loop against a scripted fake model: no network, no cost.

let mock: MockServer
let dir: string

beforeAll(async () => {
  mock = await startMockOpenAI()
  dir = mkdtempSync(join(tmpdir(), 'ctb-loop-'))
  writeFileSync(join(dir, 'README.md'), '# Demo\nhello\n')
  execFileSync('git', ['init', '-q'], { cwd: dir })
})

afterAll(async () => {
  await mock.close()
  rmSync(dir, { recursive: true, force: true })
})

function makeLoop(host: LoopHost, more: Partial<LoopConfig> = {}) {
  return new AgentLoop(
    {
      provider: new OpenAIProvider('mock-model', { baseURL: mock.url, apiKey: '', flavor: 'generic' }),
      tools: TOOLS,
      cwd: dir,
      system: () => 'You are a test agent.',
      gate: new PermissionGate('default'),
      maxSteps: 5,
      maxTokens: 1000,
      contextWindow: 32768,
      env: process.env,
      canTrimHistory: true,
      ...more
    },
    host
  )
}

describe('AgentLoop', () => {
  it('reads a file, returns the result to the model, and finishes', async () => {
    const { host, items } = recordingHost()
    const loop = makeLoop(host)
    const stats = await loop.runTurn('What is in the README?', new AbortController().signal)
    const tool = [...items.values()].find((i) => i.kind === 'tool') as Extract<TranscriptItem, { kind: 'tool' }>
    expect(tool.name).toBe('Read')
    expect(tool.result).toContain('hello')
    expect(tool.status).toBe('done')
    expect(stats.steps).toBe(2)
    expect(stats.toolCalls).toBe(1)
    // Each request starts with a divider, which gets the answer's numbers.
    const order = [...items.values()].map((i) => (i.kind === 'step' ? `step ${i.step}` : i.kind))
    expect(order.filter((k) => k.startsWith('step'))).toEqual(['step 1', 'step 2'])
    expect(order.indexOf('step 1')).toBeLessThan(order.indexOf('tool'))
    expect(order.indexOf('step 2')).toBeGreaterThan(order.indexOf('tool'))
    for (const step of [...items.values()].filter((i) => i.kind === 'step')) {
      expect(step).toMatchObject({ promptTokens: 1200, outputTokens: 40 })
      expect((step as { durationMs?: number }).durationMs).toBeGreaterThanOrEqual(0)
    }
    // The tool item names the call as the conversation does.
    const call = loop.history.flatMap((m) => m.blocks).find((b) => b.type === 'tool_call') as { id: string }
    expect(tool.callId).toBe(call.id)
    // The second request carried the tool result back.
    const second = mock.requests.at(-1)!
    expect(JSON.stringify(second['messages'])).toContain('hello')
  })

  it('passes on what a slower model means, and times only the writing', async () => {
    const { host, items } = recordingHost()
    const answers: number[][] = []
    const speed = Object.assign(new WritingSpeed(), { add: (tokens: number, ms: number) => (answers.push([tokens, ms]) === 2 ? 'The model has become slow.' : null) })
    const started = performance.now()
    await makeLoop(host, { speed }).runTurn('What is in the README?', new AbortController().signal)
    expect(answers.map(([tokens]) => tokens)).toEqual([40, 40])
    expect(answers.every(([, ms]) => ms! >= 0 && ms! < performance.now() - started)).toBe(true)
    expect([...items.values()].flatMap((i) => (i.kind === 'notice' ? [i.text] : []))).toEqual(['The model has become slow.'])
  })

  it('asks before running a command, and tells the model when you deny', async () => {
    const { host, items, asked } = recordingHost('deny')
    const loop = makeLoop(host)
    await loop.runTurn('Please run a command', new AbortController().signal)
    expect(asked).toEqual(['Run this command?'])
    const tool = [...items.values()].find((i) => i.kind === 'tool') as Extract<TranscriptItem, { kind: 'tool' }>
    expect(tool.status).toBe('denied')
    const toolMessage = (mock.requests.at(-1)!['messages'] as Array<{ role: string; content: string }>).findLast((m) => m.role === 'tool')
    expect(toolMessage?.content).toMatch(/denied/i)
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toContain('hello')
  })
})
