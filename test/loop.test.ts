import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { TranscriptItem } from '@shared/types'
import { AgentLoop, type LoopHost } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { OpenAIProvider } from '../src/main/providers/openai'
import { TOOLS } from '../src/main/tools'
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

function recordingHost(answer: 'allow' | 'deny' = 'allow') {
  const items = new Map<string, TranscriptItem>()
  const asked: string[] = []
  let n = 0
  const host: LoopHost = {
    newId: () => `i${++n}`,
    addItem: (item) => void items.set(item.id, item),
    patchItem: (id, patch) => void items.set(id, { ...items.get(id)!, ...patch } as TranscriptItem),
    appendText: (id, field, text) => {
      const item = items.get(id) as Record<string, unknown>
      items.set(id, { ...item, [field]: String(item[field] ?? '') + text } as TranscriptItem)
    },
    setStatus: () => {},
    setPhase: () => {},
    setStep: () => {},
    trace: () => {},
    usage: () => {},
    askPermission: async (_itemId, prompt) => {
      asked.push(prompt.title)
      return { requestId: 'r', decision: answer }
    },
    gate: async () => {},
    setTodos: () => {},
    setContextWindow: () => {}
  }
  return { host, items, asked }
}

function makeLoop(host: LoopHost) {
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
      canTrimHistory: true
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
    // The second request carried the tool result back.
    const second = mock.requests.at(-1)!
    expect(JSON.stringify(second['messages'])).toContain('hello')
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
