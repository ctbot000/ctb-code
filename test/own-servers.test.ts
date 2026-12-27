import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import { onServer } from '@shared/profiles'
import { isProfileOf, movedTo, serverAddress, serverAt, serverProfile, tidyServer } from '@shared/servers'
import type { AppSettings, ModelProfile, ModelServer } from '@shared/types'
import { isOwnServer, ownModel } from '../src/main/providers/local-server'
import { askServer } from '../src/main/providers/own-servers'
import { createProvider } from '../src/main/providers/registry'
import { SettingsStore } from '../src/main/settings'

// Servers of your own: a computer in your network that runs models. You type
// its address, and it says the rest.

const MAC: ModelServer = { id: 'server-1', name: 'Mac mini', url: 'http://192.168.0.10:8000', apiKeyEnv: 'TEST_SERVER_KEY' }
const QWEN = { id: 'qwen4-35b', contextWindow: 1_048_576, maxOutputTokens: 32_768 }

afterEach(() => vi.unstubAllEnvs())

describe('the address of a server', () => {
  it.each([
    ['http://192.168.0.10:8000', 'http://192.168.0.10:8000'],
    ['http://192.168.0.10:8000/admin/dashboard', 'http://192.168.0.10:8000'],
    [' 192.168.0.10:8000/v1/ ', 'http://192.168.0.10:8000'],
    ['http://localhost:1234/api/v0/models?x=1#top', 'http://localhost:1234'],
    ['mac-mini.local:8000', 'http://mac-mini.local:8000'],
    ['https://llm.example.com/box/v1/chat/completions', 'https://llm.example.com/box'],
    // What stands before the /v1 of an API belongs to the server.
    ['https://example.com/api/v1', 'https://example.com/api'],
    ['http://user:secret@10.0.0.2/v1', 'http://10.0.0.2'],
    ['', ''],
    ['not an address', ''],
    ['file:///etc/hosts', '']
  ])('%s', (typed, address) => expect(serverAddress(typed)).toBe(address))

  it('is found again in a profile, whichever format that speaks', () => {
    const servers = [MAC, { ...MAC, id: 'server-2', url: 'https://example.com/api' }]
    const at = (url?: string) => serverAt(url, servers)?.id
    expect(['http://192.168.0.10:8000', 'http://192.168.0.10:8000/v1/', 'https://example.com/api', 'https://example.com/api/v1'].map(at)).toEqual(['server-1', 'server-1', 'server-2', 'server-2'])
    expect([undefined, '', 'http://192.168.0.10', 'https://example.com', 'http://192.168.0.10:8000/v2'].map(at)).toEqual(Array(5).fill(undefined))
  })
})

describe('asking a server', () => {
  let server: Server | undefined
  afterEach(() => void server?.close())

  /** A server with these pages: a path's JSON, or its status. Every other path is `missing`. */
  async function serve(pages: Record<string, unknown>, { key = '', missing = 404 as unknown } = {}): Promise<ModelServer> {
    server = createServer((req, res) => {
      const page = key && req.headers.authorization !== `Bearer ${key}` ? 401 : (pages[`${req.method} ${req.url}`] ?? missing)
      res.writeHead(typeof page === 'number' ? page : 200, { 'content-type': 'application/json' }).end(JSON.stringify(typeof page === 'number' ? { error: { message: 'no' } } : page))
    })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    return { ...MAC, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, apiKeyEnv: key && MAC.apiKeyEnv }
  }

  it('says which models it runs, with their limits, and what can use them', async () => {
    // What oMLX 0.8.9 answers, as far as we read it.
    vi.stubEnv(MAC.apiKeyEnv, 'k')
    const mac = await serve(
      {
        'GET /v1/models': { data: [{ id: 'qwen4-35b', model_type: 'vlm', max_model_len: 1048576 }, { id: 'gemma4-12b', model_type: 'llm', max_model_len: 32768 }, { id: 'embed', model_type: 'embedding' }] },
        'GET /v1/models/status': { models: [{ id: 'qwen4-35b', loaded: true, max_tokens: 32768 }, { id: 'gemma4-12b', max_tokens: 4096 }] },
        'POST /v1/messages': 400
      },
      { key: 'k' }
    )
    expect(await askServer(mac)).toEqual({
      id: 'server-1',
      ok: true,
      detail: `${mac.url} · 2 model(s): qwen4-35b, gemma4-12b`,
      models: [QWEN, { id: 'gemma4-12b', contextWindow: 32768, maxOutputTokens: 4096 }],
      formats: ['openai', 'anthropic']
    })
  })

  it('knows an Ollama, whose own format is the one that sets the window, and a server that speaks only one', async () => {
    const list = { data: [{ id: 'ornith-1.5:9b' }, { id: 'ctb-code/ornith-1.5:9b-64k' }] }
    expect(await askServer(await serve({ 'GET /v1/models': list, 'GET /api/version': { version: '0.40.22' }, 'POST /v1/messages': 400 }))).toMatchObject({
      models: [{ id: 'ornith-1.5:9b' }],
      formats: ['ollama', 'anthropic']
    })
    server!.close()
    // Some answer a path they do not have with an error, but as if all were well.
    expect(await askServer(await serve({ 'GET /v1/models': list }, { missing: { error: 'Unexpected endpoint' } }))).toMatchObject({ ok: true, formats: ['openai'] })
    server!.close()
    expect(await askServer(await serve({ 'GET /v1/models': { data: [] }, 'POST /v1/messages': 405 }))).toMatchObject({ ok: true, detail: expect.stringContaining('lists no models'), formats: ['openai'] })
  })

  it('says what is wrong when it cannot be used', async () => {
    const problem = async (mac: ModelServer) => {
      const { ok, detail, models, formats } = await askServer(mac)
      expect([ok, models, formats]).toEqual([false, [], []])
      return detail
    }
    const mac = await serve({ 'GET /v1/models': { data: [QWEN] } }, { key: 'k' })
    expect(await problem(mac)).toBe('The environment variable TEST_SERVER_KEY, which holds its key, is not set. Export it in the shell you start CTB Code from, then restart the app.')
    vi.stubEnv(MAC.apiKeyEnv, 'another')
    expect(await problem(mac)).toBe(`${mac.url} rejects the key in TEST_SERVER_KEY.`)
    expect(await problem({ ...mac, apiKeyEnv: '' })).toContain('asks for a key.')
    server!.close()
    expect(await problem({ ...mac, url: 'http://127.0.0.1:1' })).toContain('Not reachable at http://127.0.0.1:1.')
    expect(await problem(await serve({ 'GET /v1/models': 'Welcome to my printer' }))).toContain('not with a list of models at /v1/models (HTTP 200)')
    server!.close()
    expect(await problem(await serve({}))).toContain('(HTTP 404)')
  })
})

describe('a profile for a model on a server', () => {
  const loop = serverProfile(MAC, QWEN, 'openai')
  const claudeCode = serverProfile(MAC, QWEN, 'anthropic')

  it('has all that a lane needs, for either harness', () => {
    expect(loop).toMatchObject({ label: 'Mac mini · qwen4-35b', engine: 'builtin', provider: 'openai', baseUrl: `${MAC.url}/v1`, apiKeyEnv: MAC.apiKeyEnv, contextWindow: 65536, maxOutputTokens: 16384, badge: 'server' })
    expect(claudeCode).toMatchObject({ label: 'Claude Code harness · qwen4-35b', engine: 'claude-agent-sdk', provider: 'anthropic', baseUrl: MAC.url, contextWindow: 65536, maxOutputTokens: 16384 })
    expect(loop.id).not.toBe(claudeCode.id)
    // Smaller, where the server says so, or says nothing.
    expect(serverProfile(MAC, { id: 'm', contextWindow: 20000, maxOutputTokens: 4096 }, 'openai')).toMatchObject({ contextWindow: 20000, maxOutputTokens: 4096 })
    expect(serverProfile(MAC, { id: 'm' }, 'ollama')).toMatchObject({ provider: 'ollama', baseUrl: MAC.url, contextWindow: 32768, maxOutputTokens: 8192 })
    expect(serverProfile(MAC, { id: 'm' }, 'anthropic')).toMatchObject({ contextWindow: 65536 })
  })

  it('stays on the server when you pick the other engine', () => {
    const other = onServer(loop, loop, 'claude-agent-sdk', 'openai', [MAC])
    expect(other).toMatchObject({ ...claudeCode, id: loop.id, label: loop.label, description: loop.description })
    expect(onServer(other, other, 'builtin', 'openai', [MAC])).toMatchObject({ ...loop, id: loop.id })
    // Any other address starts over, as before.
    expect(onServer(loop, loop, 'claude-agent-sdk', 'openai', [])).toMatchObject({ baseUrl: '', contextWindow: 1_000_000 })
  })

  it('is told apart from the others, and moves with its server', () => {
    const elsewhere = DEFAULT_PROFILES[0]!
    expect([loop, claudeCode, elsewhere].map((p) => isProfileOf(p, MAC, QWEN, 'openai'))).toEqual([true, false, false])
    const moved = { ...MAC, url: 'http://10.0.0.9:8000', apiKeyEnv: '' }
    expect(movedTo([loop, claudeCode, elsewhere], MAC, moved)).toEqual([{ ...loop, baseUrl: 'http://10.0.0.9:8000/v1', apiKeyEnv: '' }, { ...claudeCode, baseUrl: 'http://10.0.0.9:8000', apiKeyEnv: '' }, elsewhere])
  })
})

describe('a lane on a server of your own', () => {
  const settings = { ollamaUrl: 'http://127.0.0.1:11434', servers: [MAC, { ...MAC, id: 'server-2', url: 'https://llm.example.com' }] }
  const loop = serverProfile(MAC, QWEN, 'openai')

  it('waits for others on the same model, whatever they speak', () => {
    const key = ownModel(loop, settings)
    expect(key).not.toBeNull()
    expect(ownModel(serverProfile(MAC, QWEN, 'anthropic'), settings)).toBe(key)
    expect(ownModel(serverProfile(MAC, { id: 'gemma4-12b' }, 'openai'), settings)).not.toBe(key)
    // Your own, though its name is a public one: it is on your list.
    const hosted: ModelProfile = { ...loop, baseUrl: 'https://llm.example.com/v1' }
    expect(ownModel(hosted, settings)).not.toBeNull()
    expect(isOwnServer(hosted.baseUrl, { ...settings, servers: [] })).toBe(false)
    expect(ownModel(DEFAULT_PROFILES.find((p) => p.id === 'glm-5.4')!, settings)).toBeNull()
  })

  const provider = (profile: ModelProfile) => createProvider(profile, settings as unknown as AppSettings, { request() {}, response() {} })
  const body = { system: '', messages: [], tools: [], maxTokens: 10, effort: 'low' as const }

  it('says when its key is missing, before it sends anything', async () => {
    await expect(provider(loop)).rejects.toMatchObject({ message: 'No API key: the environment variable TEST_SERVER_KEY is not set.', hint: expect.stringContaining('Export it in the shell') })
    vi.stubEnv(MAC.apiKeyEnv, 'k')
    expect((await provider(loop)).endpoint()).toBe('POST http://192.168.0.10:8000/v1/chat/completions')
    await expect(provider({ ...loop, apiKeyEnv: '' })).resolves.toBeDefined()
  })

  it('gets the effort of its profile, and nothing that only Z.ai takes, also with a GLM of its own', async () => {
    vi.stubEnv(MAC.apiKeyEnv, 'k')
    const sent = async (profile: ModelProfile) => (await provider(profile)).buildBody(body) as Record<string, unknown>
    // Not that of the request: another level would cost the server's cache.
    expect(await sent(loop)).not.toHaveProperty('reasoning_effort')
    expect(await sent({ ...loop, model: 'glm-5.4-flash', effort: 'high' })).toMatchObject({ reasoning_effort: 'high' })
    expect(await sent({ ...loop, model: 'glm-5.4-flash' })).not.toHaveProperty('thinking')
    expect(await sent({ ...loop, model: 'glm-5.4', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' })).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'low' })
  })
})

describe('the list of servers', () => {
  let dir: string
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'ctb-servers-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('is empty in settings from before, and saved without what is no address', () => {
    const file = join(dir, 'settings.json')
    writeFileSync(file, JSON.stringify({ ollamaUrl: 'http://127.0.0.1:11434' }))
    const store = new SettingsStore(file)
    expect(store.get().servers).toEqual([])
    store.set({ ...store.get(), servers: [{ ...MAC, name: ' ', url: '192.168.0.10:8000/admin/dashboard' }, { ...MAC, url: '?' }] })
    expect(new SettingsStore(file).get().servers).toEqual([{ ...MAC, name: '192.168.0.10' }])
    expect(tidyServer({ ...MAC, url: '' })).toBeNull()
  })
})
