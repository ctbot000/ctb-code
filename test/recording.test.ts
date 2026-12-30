import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { LaneSnapshot } from '@shared/types'
import { DEFAULT_PROFILES, emptyUsage } from '@shared/models'
import { recordingApi, type Recording } from '../src/renderer/src/lib/recording'

// Publishing a session: scripts/export-session.mjs turns a saved session into
// a recording with personal details taken out, and the session viewer serves
// it to the app's components through recordingApi.

const home = homedir()
const user = userInfo().username
let root: string
let repo: string
let laneDir: string

function lane(id: string, workdir: string, extra: Partial<LaneSnapshot> = {}): LaneSnapshot {
  return {
    id,
    profile: DEFAULT_PROFILES[0]!,
    workdir,
    isolation: 'worktree',
    branch: `ctb/${id}`,
    status: 'idle',
    phase: 'done',
    permissionMode: 'bypassPermissions',
    stepMode: false,
    items: [],
    trace: [],
    meters: { contextUsed: 0, contextWindow: 1000, totals: emptyUsage(), costUsd: 0, requests: 0 },
    pending: null,
    seq: 0,
    ...extra
  }
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ctb-export-test-'))
  repo = join(root, 'project')
  mkdirSync(repo)
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'init')
  laneDir = join(root, 'lane')
  git(repo, 'worktree', 'add', '-q', '-b', 'ctb/lane', laneDir)
  writeFileSync(join(laneDir, 'a.txt'), 'one\ntwo\n')
  writeFileSync(join(laneDir, 'new.txt'), 'new file\n')
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('export-session.mjs', () => {
  it('writes the session as the app shows it, with its diff, and nothing personal', () => {
    const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
    const said = `I looked in ${home}/project as ${user}.`
    const saved = {
      version: 1,
      id: 's1',
      title: 'A test session',
      folder: join(home, 'project'),
      createdAt: 1,
      updatedAt: 2,
      lanes: [
        {
          snapshot: lane('l1', laneDir, {
            items: [{ kind: 'assistant', id: 'i1', text: said }],
            trace: [
              {
                id: 't1',
                seq: 1,
                at: 1,
                kind: 'request',
                title: 'POST',
                data: { headers: { authorization: 'Bearer ••••••••abcd', 'content-type': 'application/json' }, body: { system: `cwd: ${home}/x` } }
              },
              { id: 't2', seq: 2, at: 2, kind: 'response', title: 'HTTP 200', data: { headers: { 'set-cookie': 'acw_tc=secret; path=/' } } },
              // What Claude Code reports of the login it runs under, and of your own commands.
              {
                id: 't3',
                seq: 3,
                at: 3,
                kind: 'protocol',
                title: 'initialize',
                data: {
                  account: { organization: 'A Company', subscriptionType: 'A Plan' },
                  stored_login_organization_uuid: '0f0f-org',
                  account_uuid: null,
                  commands: [
                    { name: 'ship', description: 'Ships it the way we do (project)', menuDescription: 'Ships it' },
                    { name: 'compact', description: 'Clear the history (keeps a summary)' }
                  ]
                }
              },
              { id: 't4', seq: 4, at: 4, kind: 'protocol', title: 'rate_limit_event', data: { rate_limit_info: { utilization: 0.36 } } },
              // Random letters, which spell the user name by chance: that is no reason to stop.
              { id: 't5', seq: 5, at: 5, kind: 'protocol', title: 'assistant', data: { content: [{ type: 'thinking', thinking: 'Hm.', signature: `Eq${user.toUpperCase()}x9` }] } }
            ]
          }),
          workdir: { path: laneDir, isolation: 'worktree', isGitRepo: true, branch: 'ctb/lane', baseCommit: base },
          engineState: { history: ['not published'] }
        },
        { snapshot: lane('l2', join(root, 'gone')), workdir: { path: join(root, 'gone'), isGitRepo: true, baseCommit: base }, engineState: null }
      ]
    }
    const source = join(root, 's1.json')
    writeFileSync(source, JSON.stringify(saved))
    // The second lane's trace is in the session's trace log, as the app saves it now.
    const logged = { id: 'u1', seq: 1, at: 3, kind: 'note', title: 'From the log', summary: `in ${home}/project` }
    writeFileSync(join(root, 's1.trace.jsonl'), JSON.stringify({ lane: 'l2', entry: logged }) + '\n')
    const out = join(root, 'out')
    execFileSync('node', ['scripts/export-session.mjs', source, 'test-run', '--out', out], { encoding: 'utf8', stdio: 'pipe' })

    const text = readFileSync(join(out, 'test-run.json'), 'utf8')
    expect(text).not.toContain(home)
    expect(text).not.toContain('abcd')
    expect(text).not.toContain('acw_tc')
    expect(text).not.toContain('not published')
    if (user.length > 2) expect(text).not.toMatch(new RegExp(`\\b${user}\\b`))
    for (const detail of ['A Company', 'A Plan', '0f0f-org', '0.36', 'Ships it']) expect(text).not.toContain(detail)

    const recording = JSON.parse(text) as Recording
    expect(recording.version).toBe(1)
    expect(recording.session.folder).toBe('~/project')
    expect(recording.session.lanes.map((l) => l.id)).toEqual(['l1', 'l2'])
    const item = recording.session.lanes[0]!.items[0] as { text: string }
    expect(item.text).toBe('I looked in ~/project as user.')
    expect(recording.session.lanes[1]!.trace).toEqual([{ ...logged, summary: 'in ~/project' }])
    const headers = (recording.session.lanes[0]!.trace[0]!.data as { headers: Record<string, string> }).headers
    expect(headers).toEqual({ authorization: 'Bearer [removed]', 'content-type': 'application/json' })
    expect(recording.session.lanes[0]!.trace[2]!.data).toEqual({
      account: '[removed]',
      stored_login_organization_uuid: '[removed]',
      account_uuid: null,
      commands: [
        { name: 'ship', description: '[removed]', menuDescription: '[removed]' },
        { name: 'compact', description: 'Clear the history (keeps a summary)' }
      ]
    })
    expect(recording.session.lanes[0]!.trace[4]!.data).toEqual({ content: [{ type: 'thinking', thinking: 'Hm.', signature: '[removed]' }] })
    expect(recording.diffs['l1']!.stat).toContain('2 files changed')
    expect(recording.diffs['l1']!.patch).toContain('+two')
    expect(recording.diffs['l1']!.patch).toContain('new.txt')
    expect(recording.diffs['l2']!.stat).toContain('workspace was gone')
  })

  it('names no server of your own: not its address, its name, or the variable of its key', () => {
    const settings = { servers: [{ id: 'a', name: 'Office Mac 2', url: 'http://192.168.7.7:8000', apiKeyEnv: 'OFFICE_KEY' }] }
    const own = { ...DEFAULT_PROFILES[0]!, label: 'Office Mac 2 · qwen', baseUrl: 'http://192.168.7.7:8000/v1', apiKeyEnv: 'OFFICE_KEY' }
    // Its llama.cpp names a model by the path of its file.
    const file = '/Users/Jane Doe/models/muse/Muse-Q4_K.gguf'
    const typed = { ...DEFAULT_PROFILES[0]!, id: 'a-openai-Users-Jane-Doe-models-muse-Muse-Q4-K-gguf', label: `Another · ${file}`, model: file, baseUrl: 'http://den.local:1234/v1', apiKeyEnv: 'DEN_KEY' }
    const chunks = { id: 't1', seq: 1, at: 1, kind: 'response' as const, title: '200', data: `data: {"id":"a/b","model":"${file}","object":"chat.completion.chunk"}\n\ndata: {"model":"${file}"}\n\ndata: {"model":"${file.slice(0, 20)}\n… [2657 characters not shown] …\n${file.slice(12)}"}\n\ndata: {"model":"${file.slice(0, -6)}` }
    // Here only its answers say where the file is, and some of them break off in the middle of that.
    const answers = [`data: {"model":"${file}"}`, `data: {"model":"${file.slice(0, 26)}`, `data: {"model":"${file.slice(0, 36)}\n… [9 characters not shown] …\n"}`]
    const known = { ...typed, id: 'b-openai-Users-Jane-Doe-models-muse-Muse-Q4-K-gguf', label: 'Another · Muse-Q4_K', model: 'Muse-Q4_K' }
    const here = { ...DEFAULT_PROFILES[0]!, label: 'Local', baseUrl: 'http://127.0.0.1:11434' }
    const trace = ['POST 192.168.7.7:8000/v1', 'POST den.local:1234/v1', 'POST 127.0.0.1:11434/api/chat'].map((title, i) => ({ id: `t${i}`, seq: i + 1, at: 1, kind: 'request' as const, title }))
    const saved = {
      ...{ version: 1, id: 's2', title: 'Servers', folder: '/p', createdAt: 1, updatedAt: 2 },
      lanes: [
        { snapshot: lane('l1', '/w/office-mac-2-qwen-l1', { profile: own, trace }), workdir: {}, engineState: null },
        { snapshot: lane('l2', '/w/another-users-jane-doe-m-l2', { profile: typed, trace: [chunks], items: [{ kind: 'notice', id: 'i1', level: 'info', text: `This lane takes its turn after Office Mac 2 · ${file}. Both run on ${file}, and/or not.` }] }), workdir: {}, engineState: null },
        { snapshot: lane('l3', '/w/local-l3', { profile: here }), workdir: {}, engineState: null },
        { snapshot: lane('l4', '/w/another-muse-q4-k-l4', { profile: known, trace: answers.map((data, i) => ({ ...chunks, id: `a${i}`, data })) }), workdir: {}, engineState: null }
      ]
    }
    const data = join(root, 'data')
    mkdirSync(data)
    writeFileSync(join(data, 'settings.json'), JSON.stringify(settings))
    writeFileSync(join(root, 's2.json'), JSON.stringify(saved))
    execFileSync('node', ['scripts/export-session.mjs', join(root, 's2.json'), 'servers', '--out', data], { env: { ...process.env, CTB_CODE_USER_DATA: data }, stdio: 'pipe' })

    const text = readFileSync(join(data, 'servers.json'), 'utf8')
    expect(text).not.toMatch(/office|192\.168|den\.local|DEN_KEY|Jane|models/i)
    const [first, second, third, fourth] = (JSON.parse(text) as Recording).session.lanes
    expect(first!.profile).toMatchObject({ label: 'Own server · qwen', baseUrl: 'http://own-server:8000/v1', apiKeyEnv: 'OWN_SERVER_KEY' })
    expect(first!.workdir).toBe('/w/own-server-qwen-l1')
    expect(first!.trace.map((e) => e.title)).toEqual(['POST own-server:8000/v1', 'POST own-server:1234/v1', 'POST 127.0.0.1:11434/api/chat'])
    expect(second!.items).toEqual([expect.objectContaining({ text: 'This lane takes its turn after Own server · Muse-Q4_K.gguf. Both run on Muse-Q4_K.gguf, and/or not.' })])
    expect(second!.profile).toMatchObject({ id: 'a-openai-Muse-Q4-K-gguf', label: 'Another · Muse-Q4_K.gguf', model: 'Muse-Q4_K.gguf' })
    expect(second!.workdir).toBe('/w/another-muse-q4-k-gguf-l2')
    expect(second!.trace[0]!.data).toBe('data: {"id":"a/b","model":"Muse-Q4_K.gguf","object":"chat.completion.chunk"}\n\ndata: {"model":"Muse-Q4_K.gguf"}\n\ndata: {"model":"\n… [2657 characters not shown] …\nMuse-Q4_K.gguf"}\n\ndata: {"model":"Muse-Q4_')
    expect(third!.profile.baseUrl).toBe('http://127.0.0.1:11434')
    expect(fourth!.profile.id).toBe('b-openai-Muse-Q4-K-gguf')
    expect(fourth!.trace.map((e) => e.data)).toEqual(['data: {"model":"Muse-Q4_K.gguf"}', 'data: {"model":"', 'data: {"model":"Muse-Q4_\n… [9 characters not shown] …\n"}'])
  })
})

describe('recordingApi', () => {
  const label = DEFAULT_PROFILES[0]!.label
  const recording: Recording = {
    version: 1,
    session: { id: 's1', title: 'Recorded', folder: '~/p', createdAt: 1, updatedAt: 2, lanes: [lane('l1', '~/w')] },
    diffs: { l1: { stat: ' a.txt | 1 +', patch: '+two' } },
    app: { version: '0.1.0', maxStepsPerTurn: 40 }
  }
  const opened: string[] = []
  const api = recordingApi(recording, (url) => opened.push(url))

  it('serves the session, its summary and its diffs', async () => {
    expect(await api.openSession('s1')).toBe(recording.session)
    expect(await api.listSessions()).toEqual([{ id: 's1', title: 'Recorded', folder: '~/p', updatedAt: 2, lanes: [{ id: 'l1', label, status: 'idle' }] }])
    expect(await api.diff('s1', 'l1')).toEqual({ laneId: 'l1', label, workdir: '~/w', stat: ' a.txt | 1 +', patch: '+two' })
    expect((await api.getSettings()).maxStepsPerTurn).toBe(40)
    await api.openExternal('https://example.com/')
    expect(opened).toEqual(['https://example.com/'])
  })

  it('runs nothing', async () => {
    await expect(api.sendPrompt('s1', ['l1'], 'hi')).rejects.toThrow('can be read, not run')
    await expect(api.removeLane('s1', 'l1')).rejects.toThrow('can be read, not run')
    await expect(api.openSession('other')).rejects.toThrow('No session other')
  })
})
