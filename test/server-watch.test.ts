import { once } from 'node:events'
import { createServer, type IncomingMessage, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { request } from 'undici'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { roughly } from '@shared/duration'
import type { TranscriptItem } from '@shared/types'
import type { WritingSpeed } from '@shared/writing-speed'
import { AgentLoop } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { OpenAIProvider } from '../src/main/providers/openai'
import { openRelay, type Relay } from '../src/main/providers/relay'
import { ServerWatch } from '../src/main/providers/server-watch'
import { ProviderError } from '../src/main/providers/types'
import { recordingHost } from './helpers/loop-host'
import { startMockOpenAI } from './helpers/mock-openai'

// A server of your own that goes away, and what a lane does until it is back.

// The lane asks every five seconds. Here, that is every twentieth of one.
vi.mock('node:timers/promises', async (original) => {
  const real = await original<typeof import('node:timers/promises')>()
  return { ...real, setTimeout: (ms: number, value: unknown, options: object) => real.setTimeout(ms / 100, value, options) }
})

const NEVER = new AbortController().signal
const LIST: RequestListener = (_req, res) => void res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[]}')

let server: Server | undefined
let port = 0
/** A server, at the address of the last one if there was one. */
async function start(answer: RequestListener = LIST): Promise<void> {
  server = createServer(answer).listen(port, '127.0.0.1')
  await once(server, 'listening')
  port = (server.address() as AddressInfo).port
}
/** Its computer is still on, so it refuses calls from now on. */
async function goAway(): Promise<void> {
  const closed = once(server!, 'close')
  server!.close()
  server!.closeAllConnections()
  await closed
}
afterEach(async () => {
  if (server?.listening) await goAway()
  port = 0
})

function watching() {
  const said: string[] = []
  const away: (string | null)[] = []
  const watch = new ServerWatch({ name: 'Mac mini', url: `http://127.0.0.1:${port}`, apiKeyEnv: '' }, { notice: (level, text) => said.push(`${level}: ${text}`), setAway: (name) => away.push(name) })
  return { watch, said, away }
}
const IS_OFF = () => `warn: Mac mini is on, but its server is off, or not open to the network (port ${port}). This lane waits for it, and then goes on by itself.`
const IS_BACK = expect.stringMatching(/^info: Mac mini is back after \d+ s\. The lane goes on\.$/)

it.each([
  [400, '1 s'],
  [12_300, '12 s'],
  [89_000, '1 min'],
  [300_000, '5 min'],
  [3_600_000, '1 h'],
  [7_500_000, '2 h 5 min']
])('%d ms are roughly %s', (ms, text) => expect(roughly(ms)).toBe(text))

describe('a lane whose server goes away', () => {
  it('waits, says for what, and has the work done again once it is back', async () => {
    await start()
    const { watch, said, away } = watching()
    let tries = 0
    const lost = vi.fn()
    const work = watch.patiently(
      async () => {
        if (++tries > 1) return 'the answer'
        await goAway()
        throw new TypeError('terminated')
      },
      NEVER,
      lost
    )
    await vi.waitFor(() => expect(said).toEqual([IS_OFF()]))
    expect(away).toEqual(['Mac mini'])
    expect(lost).toHaveBeenCalledTimes(1)
    expect(tries).toBe(1)
    await start()
    expect(await work).toBe('the answer')
    expect(said).toEqual([IS_OFF(), IS_BACK])
    expect(away).toEqual(['Mac mini', null])
    expect(watch.awayMs).toBeGreaterThan(20)
  })

  it('says so when the reason changes, and waits while the server loads its model', async () => {
    await start()
    await goAway()
    const { watch, said } = watching()
    const waited = watch.outlast(NEVER)
    await vi.waitFor(() => expect(said).toHaveLength(1))
    await start((_req, res) => void res.writeHead(503).end('{"error":{"message":"Loading model"}}'))
    await vi.waitFor(() => expect(said).toHaveLength(2))
    server!.removeAllListeners('request').on('request', LIST)
    expect(await waited).toBe(true)
    expect(said).toEqual([IS_OFF(), 'warn: Mac mini is on, but its server is not ready: Loading model (HTTP 503). This lane waits for it, and then goes on by itself.', IS_BACK])
  })

  it('does not wait for one that is there', async () => {
    await start()
    const { watch, said, away } = watching()
    // Such as a connection that broke for a moment: the caller knows best what to do.
    await expect(watch.patiently(() => Promise.reject(new TypeError('terminated')), NEVER)).rejects.toThrow('terminated')
    // And it does not even look when the server has refused the request.
    await goAway()
    await expect(watch.patiently(() => Promise.reject(new ProviderError('Too long.')), NEVER)).rejects.toThrow('Too long.')
    expect([said, away, watch.awayMs]).toEqual([[], [], 0])
  })

  it('stops waiting when you stop it', async () => {
    await start()
    await goAway()
    const { watch, said, away } = watching()
    const you = new AbortController()
    const waited = watch.outlast(you.signal)
    await vi.waitFor(() => expect(away).toEqual(['Mac mini']))
    you.abort(new Error('Stop'))
    await expect(waited).rejects.toThrow('Stop')
    expect(away).toEqual(['Mac mini', null])
    // Nothing goes on asking behind its back.
    await start()
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(said).toEqual([IS_OFF()])
  })

  it('waits once for all of its requests', async () => {
    await start()
    await goAway()
    const { watch, said } = watching()
    const [first, second] = [new AbortController(), new AbortController()]
    const waits = [watch.outlast(first.signal), watch.outlast(second.signal)]
    await vi.waitFor(() => expect(said).toHaveLength(1))
    // One of them is given up. The other still waits.
    first.abort(new Error('Stop'))
    await expect(waits[0]).rejects.toThrow('Stop')
    await start()
    expect(await waits[1]).toBe(true)
    expect(said).toEqual([IS_OFF(), IS_BACK])
  })

  it('does not send a request for ever that the server does not survive', async () => {
    await start()
    const { watch, said } = watching()
    let tries = 0
    const work = watch.patiently(async () => {
      tries++
      await goAway()
      setTimeout(() => void start(), 30)
      throw new TypeError('terminated')
    }, NEVER)
    await expect(work).rejects.toThrow('Mac mini lost this request 4 times in a row: each time its server was gone, or not ready, while the computer was on. So this lane does not send it again.')
    expect(tries).toBe(4)
    expect(said).toHaveLength(6)
    await vi.waitFor(() => expect(server!.listening).toBe(true))
  })
})

describe("CTB Code's own loop", () => {
  const COUNT = 'One two three four five six seven eight.'

  function looping(url: string, more: { speed?: WritingSpeed; prepare?: () => Promise<string[]> } = {}) {
    port = Number(new URL(url).port)
    const { watch, said, away } = watching()
    const { host, items } = recordingHost()
    const provider = new OpenAIProvider('mock-model', { baseURL: url, apiKey: '', flavor: 'generic' })
    const loop = new AgentLoop(
      {
        ...{ provider: Object.assign(provider, more.prepare && { prepare: more.prepare }), server: watch, speed: more.speed },
        ...{ tools: [], cwd: tmpdir(), system: () => 'You are a test agent.', gate: new PermissionGate('default'), env: {}, canTrimHistory: true },
        ...{ maxSteps: 5, maxTokens: 1000, contextWindow: 32768 }
      },
      host
    )
    const answers = () => [...items.values()].filter((item): item is Extract<TranscriptItem, { kind: 'assistant' }> => item.kind === 'assistant')
    return { loop, said, away, answers }
  }

  it('sends its request again when the server went away in the middle of the answer, and does not count that time', async () => {
    const before = await startMockOpenAI(() => ({ text: COUNT }), 30)
    const wrote: number[] = []
    const { loop, said, away, answers } = looping(before.url, { speed: { add: (_tokens: number, ms: number) => (wrote.push(ms), null) } as unknown as WritingSpeed })
    const turn = loop.runTurn('Count to eight.', NEVER)
    await vi.waitFor(() => expect(answers()[0]?.text).toContain('two'))
    await before.vanish()
    await vi.waitFor(() => expect(away).toEqual(['Mac mini']))
    // What had come so far stays as it is, and is not still being written.
    expect(answers()).toEqual([expect.objectContaining({ text: expect.stringMatching(/^One two/), streaming: false })])
    await new Promise((resolve) => setTimeout(resolve, 700))
    const after = await startMockOpenAI(() => ({ text: COUNT }), 1, port)
    const stats = await turn
    await after.close()
    expect(said).toEqual([IS_OFF(), IS_BACK])
    expect(answers().map(({ text }) => text).slice(1)).toEqual([COUNT])
    expect(after.requests).toEqual(before.requests)
    expect(stats).toMatchObject({ steps: 1, stopReason: 'stop' })
    expect(stats.awayMs).toBeGreaterThan(600)
    expect(stats.awayMs).toBeLessThan(stats.durationMs)
    expect(wrote).toEqual([expect.any(Number)])
    expect(wrote[0]).toBeLessThan(600)
  })

  it('keeps your message when you stop it before the server was there', async () => {
    const gone = await startMockOpenAI()
    await gone.close()
    const { loop, away } = looping(gone.url, { prepare: async () => (away.length > 1 ? [] : Promise.reject(new TypeError('fetch failed'))) })
    const you = new AbortController()
    const turn = loop.runTurn('Build a game.', you.signal)
    await vi.waitFor(() => expect(away).toEqual(['Mac mini']))
    you.abort()
    expect((await turn).stopReason).toBe('interrupted')
    const back = await startMockOpenAI(() => ({ text: 'Gladly.' }), 1, port)
    await loop.runTurn('continue', NEVER)
    await back.close()
    expect(JSON.stringify(back.requests[0]!['messages'])).toMatch(/Build a game\..*continue/)
  })
})

describe('the relay between Claude Code and such a server', () => {
  let relay: Relay
  afterEach(() => relay.close())
  const gaveUp = vi.fn()

  async function relayed(path = '') {
    const all = watching()
    relay = await openRelay(`http://127.0.0.1:${port}${path}/`, all.watch, gaveUp)
    return all
  }
  const ask = (init: RequestInit = {}) => fetch(`${relay.url}/v1/messages?beta=true`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'k' }, body: '{"stream":true}', ...init })
  const bodyOf = async (req: IncomingMessage) => {
    let raw = ''
    for await (const part of req) raw += part
    return raw
  }

  it('passes everything on as it is, piece by piece', async () => {
    const got: object[] = []
    let more = () => {}
    await start(async (req, res) => {
      got.push({ line: `${req.method} ${req.url}`, key: req.headers['x-api-key'], host: req.headers.host, body: await bodyOf(req) })
      res.writeHead(200, { 'content-type': 'text/event-stream', 'request-id': 'r1' }).write('one')
      more = () => res.end('two')
    })
    const { said } = await relayed('/api')
    const answer = await ask()
    expect([answer.status, answer.headers.get('content-type'), answer.headers.get('request-id')]).toEqual([200, 'text/event-stream', 'r1'])
    const reader = answer.body!.getReader()
    const read = async () => new TextDecoder().decode((await reader.read()).value)
    // The first piece is here while the server still writes the second.
    expect(await read()).toBe('one')
    more()
    expect(await read()).toBe('two')
    expect(got).toEqual([{ line: 'POST /api/v1/messages?beta=true', key: 'k', host: `127.0.0.1:${port}`, body: '{"stream":true}' }])
    expect(said).toEqual([])
  })

  it('takes out the key for a hosted server that wants none, and hears what that complains of', async () => {
    let got: IncomingMessage['headers'] = {}
    await start((req, res) => {
      got = req.headers
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '7' }).end('{"message":"Free limit reached."}')
    })
    relay = await openRelay(`http://127.0.0.1:${port}`, undefined, gaveUp)
    const answer = await ask({ headers: { authorization: 'Bearer yours', 'x-api-key': 'yours', 'accept-encoding': 'gzip', 'anthropic-version': '2023-06-01' } })
    expect([answer.status, answer.headers.get('retry-after'), await answer.json()]).toEqual([429, '7', { message: 'Free limit reached.' }])
    expect(got).toMatchObject({ host: `127.0.0.1:${port}`, 'anthropic-version': '2023-06-01' })
    expect(Object.keys(got).filter((name) => /key|authorization|encoding/.test(name))).toEqual([])
    expect(relay.complaint()).toBe('Free limit reached.')
  })

  it('is not there for a web page', async () => {
    const asked = vi.fn<RequestListener>((_req, res) => void res.end('ok'))
    await start(asked)
    await relayed()
    // One that calls this address, and one whose own name leads to it.
    const answers = await Promise.all([{}, { origin: 'http://page.example' }, { host: `page.example:${new URL(relay.url).port}` }].map((headers) => request(relay.url, { method: 'POST', body: '{}', headers })))
    expect(answers.map(({ statusCode }) => statusCode)).toEqual([200, 403, 403])
    expect(asked).toHaveBeenCalledOnce()
  })

  it('keeps a request until the server is back', async () => {
    await start()
    await goAway()
    const { said } = await relayed()
    const answer = ask()
    await vi.waitFor(() => expect(said).toEqual([IS_OFF()]))
    await start(async (req, res) => void res.end(`got ${await bodyOf(req)}`))
    expect(await (await answer).text()).toBe('got {"stream":true}')
    expect(said).toEqual([IS_OFF(), IS_BACK])
  })

  it('takes a server that loads its model for one that is away, and any other error for an answer', async () => {
    let status = 503
    let message = 'Loading model'
    await start((_req, res) => void res.writeHead(status, { 'content-type': 'application/json' }).end(status === 200 ? '{}' : JSON.stringify({ error: { message } })))
    const { said } = await relayed()
    const answer = ask()
    await vi.waitFor(() => expect(said).toHaveLength(1))
    status = 200
    expect((await answer).status).toBe(200)
    expect(relay.complaint()).toBeUndefined()
    // Claude Code knows what to do about it, but does not say what the server's words were.
    ;[status, message] = [507, 'No memory left']
    const refused = await ask()
    expect([refused.status, await refused.json()]).toEqual([507, { error: { message } }])
    expect(relay.complaint()).toBe('No memory left')
    expect(said).toHaveLength(2)
  })

  it('breaks off where the server does', async () => {
    await start((_req, res) => void res.writeHead(200).write('half an ans'))
    await relayed()
    const answer = await ask()
    const text = answer.text()
    await goAway()
    await expect(text).rejects.toThrow()
  })

  it('hangs up when Claude Code does', async () => {
    let hungUp = false
    await start((req) => void req.once('close', () => (hungUp = true)))
    await relayed()
    const you = new AbortController()
    const answer = ask({ signal: you.signal })
    await vi.waitFor(async () => expect(await new Promise((resolve) => server!.getConnections((_error, n) => resolve(n)))).toBe(1))
    you.abort()
    await expect(answer).rejects.toThrow()
    await vi.waitFor(() => expect(hungUp).toBe(true))
  })

  it('says when it gives up', async () => {
    const crash: RequestListener = (req, res) => {
      if (req.method === 'GET') return LIST(req, res)
      void goAway().then(() => setTimeout(() => void start(crash), 30))
    }
    await start(crash)
    await relayed()
    await expect(ask()).rejects.toThrow()
    expect(gaveUp).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: expect.stringContaining('lost this request 4 times in a row') }))
    await vi.waitFor(() => expect(server!.listening).toBe(true))
  })
})
