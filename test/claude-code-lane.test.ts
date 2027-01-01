import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, matchesGlob } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mergeUsage, toUsage } from '../src/main/engines/claude-agent-sdk'
import { BEYOND_THE_LANE, otherModelEnv, projectOnlySettings, readLimit, smallestWindow, summarizesAt, withWhereItStops } from '../src/main/engines/claude-code-lane'

// What a Claude Code lane is started with. In the third scored run one ran on
// a local model with a window too small for its first prompt, and all of them
// carried 5,000 tokens of the reader's own notes.

describe('the window Claude Code needs', () => {
  it('is what its first prompt, some work, the longest answer and its reserve come to', () => {
    // Measured on 2.1.358: where it summarizes, for a window and an output limit.
    expect(summarizesAt(65536, 16384)).toBe(36152)
    expect(summarizesAt(40960, 4096)).toBe(23864)
    expect(summarizesAt(131072, 32000)).toBe(98072)
    expect(summarizesAt(131072, 64000)).toBe(98072)
    expect([4096, 16384, 32000, 64000].map(smallestWindow)).toEqual([40960, 53248, 57344, 57344])
  })
})

describe('Claude Code on another model', () => {
  const local = { baseUrl: 'http://127.0.0.1:11434', model: 'ctb-code/qwen4:8b-64k', local: true, contextWindow: 65536, maxOutputTokens: 16384 }

  it('is told the model’s limits, and sends everything to that model', () => {
    const env = otherModelEnv(local)
    expect(env).toMatchObject({ ANTHROPIC_BASE_URL: local.baseUrl, CLAUDE_CODE_MAX_CONTEXT_TOKENS: '65536', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '16384' })
    expect(Object.entries(env).filter(([, value]) => value === local.model).map(([name]) => name)).toHaveLength(5)
    // Never your Claude login or key.
    expect(env).toMatchObject({ ANTHROPIC_AUTH_TOKEN: 'ollama', ANTHROPIC_API_KEY: '' })
  })

  it('waits as long as it takes for a server of your own, and ten minutes for one that is not', () => {
    expect(otherModelEnv(local)).toMatchObject({ API_TIMEOUT_MS: '0', API_FORCE_IDLE_TIMEOUT: '0', CLAUDE_ASYNC_AGENT_STALL_TIMEOUT_MS: '86400000' })
    const hosted = otherModelEnv({ ...local, baseUrl: 'https://api.z.ai/api/anthropic', key: 'k', local: false })
    expect(hosted).toMatchObject({ API_TIMEOUT_MS: '600000', ANTHROPIC_AUTH_TOKEN: 'k' })
    expect(hosted).not.toHaveProperty('API_FORCE_IDLE_TIMEOUT')
  })

  describe('on a server that it reaches through this computer', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('keeps away from a proxy, and leaves alone what you have said of proxies', () => {
      for (const name of ['NO_PROXY', 'no_proxy']) vi.stubEnv(name, undefined)
      expect(otherModelEnv(local)).toMatchObject({ NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' })
      vi.stubEnv('no_proxy', 'intranet,.local')
      expect(otherModelEnv(local)).toMatchObject({ NO_PROXY: 'intranet,.local,127.0.0.1', no_proxy: 'intranet,.local,127.0.0.1' })
      // So does the way to a hosted one that leads through this computer.
      expect(otherModelEnv({ ...local, local: false })).toHaveProperty('NO_PROXY')
      expect(otherModelEnv({ ...local, baseUrl: 'https://api.z.ai/api/anthropic', local: false })).not.toHaveProperty('NO_PROXY')
    })
  })

  it('starts every conversation the same way there, whatever its first message, so that what the server has read of one serves the next', () => {
    for (const other of [local, { ...local, baseUrl: 'https://api.z.ai/api/anthropic', local: false }]) expect(otherModelEnv(other)).toMatchObject({ CLAUDE_CODE_ATTRIBUTION_HEADER: '0' })
  })
})

describe('a file that is longer than a small window can take', () => {
  it('comes back in parts of a tenth of what fits before a summary', () => {
    expect(readLimit(65536, 16384)).toBe(3615)
    expect(otherModelEnv({ baseUrl: 'http://127.0.0.1:11434', model: 'm', local: true, contextWindow: 65536, maxOutputTokens: 16384 })).toMatchObject({ CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS: '3615' })
    // Never more than Claude Code returns by itself, and never next to nothing.
    expect(readLimit(1_000_000, 32768)).toBe(25_000)
    expect(readLimit(32768, 16384)).toBe(1000)
  })

  // What a PostToolUse hook gets from Claude Code 2.1.358 for the first Read of js/speed.js in the fourth scored run, with this limit.
  const cut = { type: 'text', file: { filePath: '/app/js/speed.js', content: 'one\ntwo', numLines: 223, startLine: 1, totalLines: 1127, truncatedByTokenCap: true } }

  it('says at its end that it goes on, and how to read on', () => {
    expect(withWhereItStops(cut)).toEqual({
      type: 'text',
      file: { ...cut.file, content: 'one\ntwo\n[CTB Code: the file goes on. These were lines 1-223 of 1127. For the next part, call Read with offset 224 and limit 223. To find one thing in it, use Grep.]' }
    })
  })

  it('is left as it is when nothing was cut off', () => {
    const { truncatedByTokenCap: _, ...file } = cut.file
    for (const other of [{ type: 'text', file }, { type: 'image', file: { base64: '' } }, 'an error', null, undefined]) expect(withWhereItStops(other)).toBeNull()
  })
})

describe('only the project’s instructions', () => {
  let above: string
  let project: string
  beforeAll(() => {
    above = join(realpathSync(mkdtempSync(join(tmpdir(), 'ctb-notes-'))), 'Work (old) [x]', '{a,b}+!')
    project = join(above, 'app')
    mkdirSync(join(project, '.git'), { recursive: true })
    mkdirSync(join(project, 'sub', 'deep'), { recursive: true })
    symlinkSync(join(project, 'sub'), join(above, 'link'))
  })
  afterAll(() => rmSync(join(above, '..', '..'), { recursive: true, force: true }))

  const NAMES = ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', '.claude/CLAUDE.md', '.claude/rules/style.md', '.claude/rules/web/css.md']
  /** Which of the files with notes in a folder a lane there would not read. */
  const kept = (cwd: string, folder: string) => {
    const { claudeMdExcludes } = projectOnlySettings(cwd)
    return NAMES.filter((name) => !claudeMdExcludes.some((pattern) => matchesGlob(join(folder, name), pattern)))
  }

  it('leaves out the notes in your home folder and in every folder above the project', () => {
    for (const cwd of [project, join(project, 'sub', 'deep')]) {
      for (const folder of [homedir(), above, join(above, '..'), join(above, '..', '..'), '/']) expect(kept(cwd, folder), folder).toEqual([])
    }
  })

  it('keeps those of the project, from its root down', () => {
    const cwd = join(project, 'sub', 'deep')
    for (const folder of [project, join(project, 'sub'), cwd]) expect(kept(cwd, folder), folder).toEqual(NAMES)
  })

  it('finds the project’s root through a link', () => {
    const cwd = join(above, 'link', 'deep')
    expect(kept(cwd, above)).toEqual([])
    for (const folder of [project, join(project, 'sub')]) expect(kept(cwd, folder), folder).toEqual(NAMES)
  })

  it('takes a folder that is no git checkout for the project itself', () => {
    expect(kept(above, above)).toEqual(NAMES)
    expect(kept(above, join(above, '..'))).toEqual([])
  })

  it('turns off what Claude Code has remembered from your own sessions, and what it can do with your account', () => {
    expect(projectOnlySettings(project)).toMatchObject({ autoMemoryEnabled: false, disableClaudeAiConnectors: true, skillOverrides: { schedule: 'off' } })
    expect(BEYOND_THE_LANE).toContain('RemoteTrigger')
    // Its own subagents are reached with this one.
    expect(BEYOND_THE_LANE).not.toContain('SendMessage')
  })
})

describe('token counts from Claude Code', () => {
  it('tell the cache writes that last an hour from the others', () => {
    // The first request of the Sonnet lane in the third scored run, and its last event, which has no split.
    const start = toUsage({ input_tokens: 2, output_tokens: 1, cache_read_input_tokens: 14_000, cache_creation_input_tokens: 20_000, cache_creation: { ephemeral_1h_input_tokens: 20_000 } })
    expect(start).toMatchObject({ cacheWriteTokens: 20_000, cacheWrite1hTokens: 20_000 })
    expect(mergeUsage(start, toUsage({ output_tokens: 438 }))).toMatchObject({ outputTokens: 438, cacheWriteTokens: 20_000, cacheWrite1hTokens: 20_000 })
    expect(toUsage({ cache_creation_input_tokens: 5, cache_creation: { ephemeral_1h_input_tokens: 0 } })).not.toHaveProperty('cacheWrite1hTokens')
  })

  it('are the last ones, where the first were an estimate', () => {
    // Ollama 0.40.22, a prompt of 941 tokens: 919 of them from the cache, which it says only at the end.
    const start = toUsage({ input_tokens: 1062, output_tokens: 0 })
    expect(mergeUsage(start, toUsage({ input_tokens: 22, cache_read_input_tokens: 919, output_tokens: 60 }))).toMatchObject({ inputTokens: 22, cacheReadTokens: 919, outputTokens: 60 })
  })
})
