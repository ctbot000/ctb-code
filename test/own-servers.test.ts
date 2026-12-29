import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import { onServer } from '@shared/profiles'
import { CLAUDE_CODE_WINDOW, fileName, followServers, missingProfiles, movedTo, serverAddress, serverAt, serverProfile, tidyServer } from '@shared/servers'
import type { AppSettings, Effort, ModelProfile, ModelServer, ServerModel } from '@shared/types'
import { smallestWindow } from '../src/main/engines/claude-code-lane'
import { isOwnServer, ownModel } from '../src/main/providers/local-server'
import { askServer } from '../src/main/providers/own-servers'
import { createProvider } from '../src/main/providers/registry'
import { providerStatus, SettingsStore } from '../src/main/settings'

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
    const list = { data: [{ id: 'qwen4:8b' }, { id: 'ctb-code/qwen4:8b-64k' }] }
    expect(await askServer(await serve({ 'GET /v1/models': list, 'GET /api/version': { version: '0.40.22' }, 'POST /v1/messages': 400 }))).toMatchObject({
      models: [{ id: 'qwen4:8b' }],
      formats: ['ollama', 'anthropic']
    })
    server!.close()
    // Some answer a path they do not have with an error, but as if all were well.
    expect(await askServer(await serve({ 'GET /v1/models': list }, { missing: { error: 'Unexpected endpoint' } }))).toMatchObject({ ok: true, formats: ['openai'] })
    server!.close()
    expect(await askServer(await serve({ 'GET /v1/models': { data: [] }, 'POST /v1/messages': 405 }))).toMatchObject({ ok: true, detail: expect.stringContaining('lists no models'), formats: ['openai'] })
  })

  it('knows llama.cpp, which calls a model by its file, and says how hard that can think', async () => {
    // What build b13368 answers, as far as we read it: started with -m, and so for one model.
    const file = { id: '/srv/models/muse/Muse-Glimmer-1.5-30B-Q4_K.gguf', owned_by: 'llamacpp', meta: { n_ctx: 32768, n_ctx_train: 1048576 } }
    const pages = {
      'GET /v1/models': { data: [file] },
      'GET /props': { total_slots: 1, chat_template_caps: { supports_tools: true, reasoning_effort_levels: ['low', 'medium', 'high', 'xhigh'], reasoning_effort_rejected: ['minimal', 'max'] } },
      'POST /v1/messages': 500
    }
    const muse = { id: 'Muse-Glimmer-1.5-30B-Q4_K', contextWindow: 32768, reserved: true, efforts: ['low', 'medium', 'high', 'xhigh'] }
    const llama = await serve(pages)
    expect(await askServer(llama)).toEqual({ id: 'server-1', ok: true, detail: `${llama.url} · 1 model(s): ${muse.id}`, models: [muse], formats: ['openai', 'anthropic'] })
    server!.close()
    // As a router it runs several, says the window elsewhere, and needs its own names back. So does any other server.
    const several = [{ id: 'org/gemma4-GGUF:Q4_K_M', owned_by: 'llamacpp', context_length: 16384 }, { ...file, owned_by: 'vllm' }]
    expect((await askServer(await serve({ 'GET /v1/models': { data: several } }))).models).toEqual([{ id: 'org/gemma4-GGUF:Q4_K_M', contextWindow: 16384, reserved: true }, { id: file.id, contextWindow: 32768 }])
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
    expect(await problem(await serve({ 'GET /v1/models': 'Welcome to my printer' }))).toContain('not with a list of models at /v1/models (HTTP 200)')
    server!.close()
    expect(await problem(await serve({}))).toContain('(HTTP 404)')
  })

  it('tells a computer that is off from a server that is, and from one that is not ready', async () => {
    const problem = async (mac: ModelServer) => {
      const { ok, askAgain, detail } = await askServer(mac)
      // All of these may pass, unlike a wrong key.
      expect([ok, askAgain]).toEqual([false, true])
      return detail
    }
    expect(await problem({ ...MAC, url: 'http://nobody.invalid:8000', apiKeyEnv: '' })).toBe('Mac mini is off or asleep, or not in this network (nobody.invalid).')
    const mac = await serve({ 'GET /v1/models': 503 })
    expect(await problem(mac)).toBe('Mac mini is on, but its server is not ready: no (HTTP 503).')
    // Neither picks up nor is it refused: only the time runs out, as it does with a computer that is off.
    const patience = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('Too late', 'TimeoutError')))
    expect(await problem(mac)).toBe('Mac mini is on, but its server is busy or stuck: no answer within 5 seconds.')
    patience.mockRestore()
    server!.removeAllListeners('request').on('request', (req) => req.destroy())
    expect(await problem(mac)).toMatch(/^Something answers at \S+, but not as a server for models does \((UND_ERR_SOCKET|ECONNRESET)\)\.$/)
    await new Promise((resolve) => server!.close(resolve))
    expect(await problem(mac)).toBe(`Mac mini is on, but its server is off, or not open to the network (port ${new URL(mac.url).port}).`)
  })

  it('asks again only those whose answer is not known yet', async () => {
    const asked: string[] = []
    const mac = await serve({ 'GET /v1/models': { data: [QWEN] } })
    server!.on('request', (req) => void asked.push(req.url!))
    const settings: AppSettings = { profiles: [], ollamaUrl: 'http://127.0.0.1:1', servers: [mac, { ...mac, id: 'server-2' }], claudeCodeUserSettings: false, maxStepsPerTurn: 40, lanesTakeTurns: true }
    const first = await providerStatus(settings)
    expect(first.servers.map(({ id, ok }) => [id, ok])).toEqual([['server-1', true], ['server-2', true]])
    expect(first.statuses.find(({ id }) => id === 'ollama')).toMatchObject({ ok: false, askAgain: true })
    expect(asked.filter((url) => url === '/v1/models')).toHaveLength(2)
    expect(await providerStatus(settings, first.servers.slice(0, 1))).toEqual(first)
    expect(asked.filter((url) => url === '/v1/models')).toHaveLength(3)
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
    // All of it, where the memory is set aside anyway.
    for (const format of ['openai', 'anthropic'] as const) {
      expect(serverProfile(MAC, { id: 'm', contextWindow: 131072, reserved: true }, format)).toMatchObject({ contextWindow: 131072, maxOutputTokens: 16384 })
      expect(serverProfile(MAC, { id: 'm', contextWindow: 32768, reserved: true }, format)).toMatchObject({ contextWindow: 32768, maxOutputTokens: 8192 })
    }
  })

  it('thinks hard, where the server knows levels, and not as hard as it can', () => {
    const efforts = (...levels: Effort[]) => (['openai', 'anthropic'] as const).map((format) => serverProfile(MAC, { ...QWEN, efforts: levels }, format).effort)
    expect(efforts('low', 'medium', 'high', 'xhigh')).toEqual(['high', 'high'])
    expect(efforts('low', 'medium')).toEqual([undefined, undefined])
    expect(loop).not.toHaveProperty('effort')
  })

  it('is offered for what has none yet, and where the model could work', () => {
    const offered = (model: ServerModel, ...profiles: ModelProfile[]) => missingProfiles(MAC, { models: [model], formats: ['openai', 'anthropic'] }, profiles).map((p) => p.provider)
    expect(offered(QWEN)).toEqual(['openai', 'anthropic'])
    expect(offered(QWEN, claudeCode)).toEqual(['openai'])
    expect(offered(QWEN, loop, { ...claudeCode, baseUrl: 'http://10.0.0.9:8000' })).toEqual(['anthropic'])
    expect(offered({ ...QWEN, contextWindow: 32768 })).toEqual(['openai'])
    // By whatever name you had typed it.
    expect(offered({ id: 'Muse-Q4_K' }, { ...loop, model: '/srv/models/Muse-Q4_K.gguf' })).toEqual(['anthropic'])
    expect(offered({ id: 'gemma4:latest' }, { ...loop, model: 'gemma4' })).toEqual(['anthropic'])
    expect(['C:\\models\\Muse.Q4_K.gguf', 'org/muse:Q4_K', '/models/muse', 'muse.gguf'].map(fileName)).toEqual(['Muse.Q4_K', 'org/muse:Q4_K', '/models/muse', 'muse.gguf'])
    // The least that Claude Code can work in is what it says it is.
    const fits = (contextWindow: number) => smallestWindow(serverProfile(MAC, { id: 'm', contextWindow }, 'anthropic').maxOutputTokens) <= contextWindow
    expect([CLAUDE_CODE_WINDOW - 4096, CLAUDE_CODE_WINDOW].map(fits)).toEqual([false, true])
  })

  it('stays on the server when you pick the other engine', () => {
    const other = onServer(loop, loop, 'claude-agent-sdk', 'openai', [MAC])
    expect(other).toMatchObject({ ...claudeCode, id: loop.id, label: loop.label, description: loop.description })
    expect(onServer(other, other, 'builtin', 'openai', [MAC])).toMatchObject({ ...loop, id: loop.id })
    // Any other address starts over, as before.
    expect(onServer(loop, loop, 'claude-agent-sdk', 'openai', [])).toMatchObject({ baseUrl: '', contextWindow: 1_000_000 })
  })

  describe('follows what the server says', () => {
    const muse: ServerModel = { id: 'Muse-Q4_K', contextWindow: 131072, reserved: true, efforts: ['low', 'medium', 'high', 'xhigh'] }
    const after = (profile: ModelProfile, ...models: ServerModel[]) => followServers([profile], [MAC], [{ id: MAC.id, models }])[0]!
    const now = (['openai', 'anthropic'] as const).map((format) => serverProfile(MAC, muse, format))
    const typed = (contextWindow: number, more: Partial<ModelProfile> = {}): ModelProfile => ({ ...now[0]!, contextWindow, ...more })

    it('from what an older CTB Code had made of it', () => {
      // The two profiles of the sixth scored run: named by the file's path, with a part of the window, and no effort.
      const path = '/srv/models/Muse-Q4_K.gguf'
      const old = now.map(({ effort: _, filledIn: __, ...p }, i): ModelProfile => {
        const contextWindow = [32768, 65536][i]!
        return { ...p, id: `old-${i}`, model: path, label: p.label.replace(muse.id, path), description: p.description.replace(muse.id, path), contextWindow, maxOutputTokens: contextWindow / 4 }
      })
      expect(old.map((p) => after(p, muse))).toEqual(now.map((p, i) => ({ ...p, id: `old-${i}` })))
      // Another server wants the name back as it gave it.
      expect(after(old[0]!, { id: path, contextWindow: 32768 })).toMatchObject({ model: path, label: old[0]!.label })
      expect(ownModel(old[0]!, { ollamaUrl: '', servers: [] })).toBe(ownModel(now[1]!, { ollamaUrl: '', servers: [] }))
      expect(now.map((p) => [p.contextWindow, p.maxOutputTokens, p.effort])).toEqual([[131072, 16384, 'high'], [131072, 16384, 'high']])
    })

    it('when it is started again with another window', () => {
      const larger = after(now[0]!, { ...muse, contextWindow: 262144 })
      expect(larger).toMatchObject({ contextWindow: 262144, maxOutputTokens: 16384 })
      expect(after(larger, { ...muse, contextWindow: 32768 })).toMatchObject({ contextWindow: 32768, maxOutputTokens: 8192 })
      // Elsewhere the memory is not set aside, and a profile asks for a part.
      const loop = serverProfile(MAC, { id: 'm', contextWindow: 32768 }, 'openai')
      expect(after(loop, { id: 'm', contextWindow: 262144 })).toMatchObject({ contextWindow: 65536, maxOutputTokens: 16384 })
    })

    it('but what you typed stays, each time', () => {
      const own = typed(65536, { effort: 'low', label: 'My Muse' })
      expect(after(own, muse)).toEqual(own)
      expect(after(after(own, muse), { ...muse, contextWindow: 262144 })).toMatchObject({ contextWindow: 65536, maxOutputTokens: 16384, effort: 'low', label: 'My Muse' })
      expect(after(typed(131072, { maxOutputTokens: 4096 }), { ...muse, contextWindow: 262144 })).toMatchObject({ contextWindow: 262144, maxOutputTokens: 4096 })
      // One that you had set to 40,000 in an older version.
      const { filledIn: _, ...before } = typed(40000, { maxOutputTokens: 10000 })
      expect(after(before, muse)).toMatchObject({ contextWindow: 40000, maxOutputTokens: 10000 })
      const { effort: __, ...none } = now[0]!
      expect(after(none, muse)).not.toHaveProperty('effort')
    })

    it('and only then: not when it says nothing of a window, or does not run the model', () => {
      expect(after(now[0]!, { id: muse.id })).toMatchObject({ contextWindow: 131072 })
      const others = [now[0]!, { ...now[0]!, baseUrl: 'http://10.0.0.9:8000/v1' }]
      expect(followServers(others, [MAC], [{ id: MAC.id, models: [QWEN] }])).toEqual(others)
      expect(followServers(others, [MAC], [{ id: MAC.id, models: [] }])).toEqual(others)
    })
  })

  it('moves with its server, and the others stay', () => {
    const elsewhere = DEFAULT_PROFILES[0]!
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

  it('brings profiles along when it is asked, and saves them only when they change', () => {
    const file = join(dir, 'settings.json')
    const store = new SettingsStore(file)
    const model: ServerModel = { id: 'm', contextWindow: 32768, reserved: true }
    store.set({ ...store.get(), servers: [MAC], profiles: [...store.get().profiles, serverProfile(MAC, model, 'openai')] })
    const said = (contextWindow: number) => [{ id: MAC.id, ok: true, detail: '', models: [{ ...model, contextWindow }], formats: [] }]
    store.follow(said(131072))
    expect(new SettingsStore(file).get().profiles.at(-1)).toMatchObject({ contextWindow: 131072, maxOutputTokens: 16384 })
    rmSync(file)
    store.follow(said(131072))
    store.follow([{ id: MAC.id, ok: false, detail: 'Not reachable', models: [], formats: [] }])
    expect(existsSync(file)).toBe(false)
  })
})
