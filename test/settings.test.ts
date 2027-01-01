import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOSTS } from '@shared/hosts'
import { anthropicStatus, hostStatus } from '../src/main/settings'

// Settings reports the "Claude … · API" profiles as ready when the Anthropic
// SDK will find credentials: a key in the environment, or a profile saved by
// `ant auth login`. Each test points the SDK at a throwaway config folder.

let configDir: string

function write(file: string, content: unknown): void {
  mkdirSync(dirname(join(configDir, file)), { recursive: true })
  writeFileSync(join(configDir, file), JSON.stringify(content))
}

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), 'ctb-ant-'))
  vi.stubEnv('ANTHROPIC_CONFIG_DIR', configDir)
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_PROFILE', 'ANTHROPIC_FEDERATION_RULE_ID']) vi.stubEnv(name, '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(configDir, { recursive: true, force: true })
})

describe('anthropicStatus', () => {
  it('is not ready with no key and no profile', async () => {
    const status = await anthropicStatus()
    expect(status.ok).toBe(false)
    expect(status.detail).toContain('ant auth login')
  })

  it('is ready when an API key is set', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test')
    expect(await anthropicStatus()).toEqual({ ok: true, detail: 'An Anthropic API key is set.' })
  })

  it('is not ready when the profile exists but nobody is signed in', async () => {
    write('configs/default.json', { authentication: { type: 'user_oauth' } })
    const status = await anthropicStatus()
    expect(status.ok).toBe(false)
    expect(status.detail).toContain('nobody is signed in')
  })

  it('is ready after `ant auth login` saved a profile and its token file', async () => {
    write('configs/default.json', { authentication: { type: 'user_oauth' } })
    write('credentials/default.json', {})
    expect(await anthropicStatus()).toEqual({ ok: true, detail: 'Signed in with `ant auth login`.' })
  })

  it('follows the profile that active_config names', async () => {
    writeFileSync(join(configDir, 'active_config'), 'work')
    write('configs/work.json', { authentication: { type: 'user_oauth' } })
    write('credentials/work.json', {})
    expect((await anthropicStatus()).ok).toBe(true)
  })
})

describe('hostStatus', () => {
  const statusOf = (id: string) => hostStatus(HOSTS.find((host) => host.id === id)!)

  it('says where to make the key that is missing', () => {
    vi.stubEnv('ZAI_API_KEY', '')
    vi.stubEnv('GEMINI_API_KEY', '')
    expect(statusOf('zai')).toMatchObject({ ok: false, detail: 'Make a key at z.ai/manage-apikey/apikey-list (a GLM Coding Plan key works), and set ZAI_API_KEY in the shell you start CTB Code from.' })
    expect(statusOf('gemini')).toMatchObject({ ok: false, detail: 'Make a key at aistudio.google.com/apikey, and set GEMINI_API_KEY in the shell you start CTB Code from.' })
    vi.stubEnv('GEMINI_API_KEY', 'a-key')
    expect(statusOf('gemini')).toEqual({ id: 'gemini', label: 'Google Gemini', ok: true, detail: 'GEMINI_API_KEY is set.' })
  })

  it('is ready without a key where none is needed', () => {
    vi.stubEnv('KILO_API_KEY', '')
    // Those that are not free need one.
    expect(statusOf('kilo')).toMatchObject({ ok: true, onlyFree: true, detail: expect.stringContaining('work without one too') })
    vi.stubEnv('KILO_API_KEY', 'a-key')
    expect(statusOf('kilo')).not.toHaveProperty('onlyFree')
  })
})
