import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { AppSettings, ModelProfile } from '@shared/types'
import { isLocalServer } from '../src/main/providers/local-server'
import { createProvider } from '../src/main/providers/registry'

// A server of your own may be silent for many minutes and still be at work.
// In the third scored run an answer of a local model was given up after five.

describe('isLocalServer', () => {
  it.each([
    'http://localhost:11434', 'http://127.0.0.1:11434', 'http://127.0.1.1', 'http://[::1]:1234/v1', 'http://my-mac.local:1234',
    'http://192.168.0.7:8080', 'http://10.1.2.3', 'http://172.20.1.1', 'http://100.101.102.103:11434', 'http://[fd12::1]', 'http://0.0.0.0:11434',
    'http://gpu-box:11434', 'http://gpu-box.lan', 'http://gpu-box.my-net.ts.net'
  ])('yes: %s', (url) => expect(isLocalServer(url)).toBe(true))

  it.each([undefined, '', 'nonsense', 'https://api.z.ai/api/anthropic', 'https://localhost.example.com', 'https://172.32.0.1', 'https://100.128.0.1', 'https://8.8.8.8', 'https://[2606:4700::1]', 'https://not-local.com'])(
    'no: %s',
    (url) => expect(isLocalServer(url)).toBe(false)
  )
})

describe('a silence of ten minutes', () => {
  let server: Server
  let url: string
  let speak: Array<() => void>
  let requests: number

  // One clock for all of them: undici keeps its timers from one request to the next.
  beforeAll(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] }))
  afterAll(() => void vi.useRealTimers())
  beforeEach(async () => {
    speak = []
    requests = 0
    server = createServer((req, res) => {
      if (req.url === '/api/show') return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"capabilities":["tools"]}')
      requests++
      const ollama = req.url === '/api/chat'
      const chunks = ollama
        ? ['{"message":{"role":"assistant","content":"Still "},"done":false}\n', '{"message":{"role":"assistant","content":"here."},"done":true,"done_reason":"stop"}\n']
        : ['data: {"choices":[{"index":0,"delta":{"content":"Still "}}]}\n\n', 'data: {"choices":[{"index":0,"delta":{"content":"here."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']
      // One silence before the headers, and one in the middle of the answer.
      speak.push(() => {
        res.writeHead(200, { 'content-type': ollama ? 'application/x-ndjson' : 'text/event-stream' }).write(chunks[0])
        speak.push(() => res.end(chunks[1]))
      })
    })
    server.requestTimeout = 0
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })

  /** Let the server answer, ten minutes late each time. */
  async function answer(profile: ModelProfile): Promise<string> {
    const provider = await createProvider(profile, {} as AppSettings, { request() {}, response() {} })
    let said = ''
    const sink = { text: (t: string) => void (said += t), thinking() {}, restart() {}, toolCallStart() {}, toolCallDelta() {} }
    const messages = [{ role: 'user' as const, blocks: [{ type: 'text' as const, text: 'Are you there?' }] }]
    const done = provider.stream({ system: '', messages, tools: [], maxTokens: 10, signal: new AbortController().signal }, sink).then(
      () => `answered request ${requests}: ${said}`,
      (error: Error) => `gave up: ${error.message}`
    )
    const turn = () => new Promise((resolve) => setImmediate(resolve))
    for (let silence = 0; silence < 2; silence++) {
      const over = await Promise.race([done, (async () => { while (speak.length <= silence) await turn() })()])
      if (over) return over
      for (let minute = 0; minute < 10; minute++) {
        await vi.advanceTimersByTimeAsync(60_000)
        await turn()
      }
      speak[silence]!()
    }
    return done
  }

  const local = DEFAULT_PROFILES.find((p) => p.id === 'local-ornith-1.5')!

  it('is no reason to hang up on Ollama', async () => {
    expect(await answer({ ...local, baseUrl: url })).toBe('answered request 1: Still here.')
  })

  it('is no reason to hang up on another server of your own', async () => {
    expect(await answer({ ...local, provider: 'openai', baseUrl: `${url}/v1` })).toBe('answered request 1: Still here.')
  })
})
