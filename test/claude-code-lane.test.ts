import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, matchesGlob } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mergeUsage, toUsage } from '../src/main/engines/claude-agent-sdk'
import { otherModelEnv, projectOnlySettings, smallestWindow, summarizesAt } from '../src/main/engines/claude-code-lane'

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
  const local = { baseUrl: 'http://127.0.0.1:11434', model: 'ctb-code/ornith-1.5:9b-64k', local: true, contextWindow: 65536, maxOutputTokens: 16384 }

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

  it('turns off what Claude Code has remembered from your own sessions', () => {
    expect(projectOnlySettings(project).autoMemoryEnabled).toBe(false)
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
