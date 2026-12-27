import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { ModelProfile } from '@shared/types'
import { smallestWindow } from '../src/main/engines/claude-code-lane'
import { isWindowedCopy, sameModel, sharedWindow, windowedName, withWindow } from '../src/main/providers/ollama-window'
import { startMockOllama, type MockModel, type MockOllama } from './helpers/mock-ollama'

// The window of a model on Ollama. In the third scored run the lane with
// Claude Code asked for none, got one its first prompt did not fit into, and
// lost the task without a word.

let ollama: MockOllama | null = null
afterEach(async () => {
  await ollama?.close()
  ollama = null
})

const MODEL = 'ornith-1.5:9b'

async function ask(model: MockModel, options: { model?: string; contextWindow?: number; atLeast?: number } = {}, version?: unknown) {
  ollama = await startMockOllama({ [MODEL]: model }, version)
  return withWindow({ host: ollama.url, model: MODEL, contextWindow: 65536, atLeast: 53248, ...options })
}

describe('a model for Claude Code', () => {
  it('is a copy with the window written in', async () => {
    expect(await ask({})).toEqual({ model: 'ctb-code/ornith-1.5:9b-64k', contextWindow: 65536 })
    expect(ollama!.requests).toEqual([
      { path: '/api/create', body: { model: 'ctb-code/ornith-1.5:9b-64k', from: MODEL, parameters: { num_ctx: 65536 }, stream: false } }
    ])
  })

  it('is the model itself when that has the same window written in', async () => {
    expect(await ask({ parameters: 'temperature    0.6\nnum_ctx    65536\n' })).toEqual({ model: MODEL, contextWindow: 65536 })
    expect(ollama!.requests).toEqual([])
  })

  it('has no larger window than the model was made for', async () => {
    expect(await ask({ maxContext: 60000 })).toEqual({ model: 'ctb-code/ornith-1.5:9b-60000', contextWindow: 60000 })
  })

  it('is refused, with the reason, when it cannot work', async () => {
    await expect(ask({ maxContext: 32768 })).rejects.toThrow('ornith-1.5:9b has a window of 32,768 tokens at most, and Claude Code needs 53,248 with this output limit.')
    await ollama!.close()
    await expect(ask({ capabilities: ['completion'] })).rejects.toThrow('ornith-1.5:9b does not support tool calling')
    await ollama!.close()
    await expect(ask({}, { model: 'qwen4:8b' })).rejects.toMatchObject({ message: 'Ollama does not have the model qwen4:8b.', hint: 'Run `ollama pull qwen4:8b`.' })
    expect(ollama!.requests).toEqual([])
  })

  it('is left to other servers, and missed when none answers', async () => {
    expect(await ask({}, {}, null)).toBeNull()
    await ollama!.close()
    expect(await ask({}, {}, { name: 'Not Ollama' })).toBeNull()
    await ollama!.close()
    await expect(withWindow({ host: ollama!.url, model: MODEL, contextWindow: 65536, atLeast: 53248 })).rejects.toThrow(`Nothing answers at ${ollama!.url}.`)
  })

  it('has a name that says what it is', () => {
    expect(windowedName('ornith-1.5:9b', 53248)).toBe('ctb-code/ornith-1.5:9b-52k')
    expect(windowedName('ornith-1.5', 65536)).toBe('ctb-code/ornith-1.5:latest-64k')
    expect(windowedName('hf.co/bartowski/Qwen3-8B-GGUF:Q4_K_M', 100000)).toBe('ctb-code/hf.co-bartowski-Qwen3-8B-GGUF:Q4_K_M-100000')
    expect(windowedName('localhost:5000/me/model', 65536)).toBe('ctb-code/localhost-5000-me-model:latest-64k')
    expect(isWindowedCopy('ctb-code/ornith-1.5:9b-64k')).toBe(true)
    expect(isWindowedCopy(MODEL)).toBe(false)
  })
})

describe('the window of lanes on one model', () => {
  const settings = { ollamaUrl: 'http://127.0.0.1:11434', servers: [] }
  const loop = DEFAULT_PROFILES.find((p) => p.id === 'local-ornith-1.5')!
  const claudeCode = DEFAULT_PROFILES.find((p) => p.id === 'claude-code-local')!
  const window = (profile: ModelProfile, ...session: ModelProfile[]) => sharedWindow(profile, session, settings)

  it('is the largest that any of them asks for', () => {
    expect(window(loop)).toBe(32768)
    expect(window(claudeCode)).toBe(65536)
    expect(window(loop, loop, claudeCode)).toBe(65536)
    expect(window(claudeCode, loop, claudeCode)).toBe(65536)
    expect(window({ ...claudeCode, contextWindow: 131072 }, loop)).toBe(131072)
  })

  it('is no smaller than Claude Code can work in, whatever its profile says', () => {
    const old = { ...claudeCode, contextWindow: 32768, maxOutputTokens: 4096 }
    expect(window(old)).toBe(smallestWindow(4096))
    expect(window(loop, old)).toBe(smallestWindow(4096))
  })

  it('is shared only on the same server and model', () => {
    const others: ModelProfile[] = [
      { ...claudeCode, model: 'ornith-1.5:27b' },
      { ...claudeCode, baseUrl: 'http://192.168.0.7:11434' },
      // Ollama's OpenAI format has no field for a window either, and nobody makes that lane a copy.
      { ...loop, provider: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', contextWindow: 65536 },
      ...DEFAULT_PROFILES.filter((p) => p !== loop && p !== claudeCode)
    ]
    expect(window(loop, ...others)).toBe(32768)
    const same: ModelProfile[] = [
      { ...loop, baseUrl: '' },
      { ...loop, baseUrl: 'localhost:11434' },
      { ...claudeCode, baseUrl: 'http://localhost:11434/' }
    ]
    for (const other of same) expect(sameModel(loop, other, settings), other.baseUrl).toBe(true)
    expect(sameModel({ ...loop, model: 'ornith-1.5' }, { ...loop, model: 'ornith-1.5:latest' }, settings)).toBe(true)
    // Two lanes on one hosted model share nothing.
    const glm = DEFAULT_PROFILES.find((p) => p.id === 'glm-5.4')!
    expect(sameModel(glm, glm, settings)).toBe(false)
  })
})
