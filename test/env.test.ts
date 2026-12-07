import { describe, expect, it } from 'vitest'
import { harnessEnv, removedForTools, toolEnv } from '../src/main/env'

// What child processes inherit: no secrets for the model's commands, and no
// markers of a parent Claude Code session for the Claude Code harness.

const BASE: NodeJS.ProcessEnv = {
  PATH: '/usr/bin',
  HOME: '/home/me',
  ANTHROPIC_API_KEY: 'sk-ant-secret',
  ZAI_API_KEY: 'zai-secret',
  GITHUB_TOKEN: 'ghp-secret',
  DB_PASSWORD: 'hunter2',
  CLAUDECODE: '1',
  AI_AGENT: 'claude-code',
  CLAUDE_CODE_ENTRYPOINT: 'cli',
  CLAUDE_CODE_SESSION_ID: 'parent-session',
  CLAUDE_CONFIG_DIR: '/home/me/.claude-work',
  CLAUDE_CODE_OAUTH_TOKEN: 'oauth-secret'
}

describe('toolEnv', () => {
  it('drops secrets and parent-session variables, keeps the rest', () => {
    const env = toolEnv(BASE)
    expect(env['PATH']).toBe('/usr/bin')
    expect(env['HOME']).toBe('/home/me')
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/home/me/.claude-work')
    for (const name of ['ANTHROPIC_API_KEY', 'ZAI_API_KEY', 'GITHUB_TOKEN', 'DB_PASSWORD', 'CLAUDECODE', 'AI_AGENT', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_OAUTH_TOKEN']) {
      expect(env[name], name).toBeUndefined()
    }
    expect(env['GIT_TERMINAL_PROMPT']).toBe('0')
  })

  it('lists what it removed, for the inspector', () => {
    expect(removedForTools(BASE)).toContain('ZAI_API_KEY')
    expect(removedForTools(BASE)).not.toContain('PATH')
  })
})

describe('harnessEnv', () => {
  it('drops only parent-session variables and applies overrides', () => {
    const env = harnessEnv({ ANTHROPIC_BASE_URL: 'https://example.test', ANTHROPIC_API_KEY: undefined }, BASE)
    expect(env['CLAUDECODE']).toBeUndefined()
    expect(env['CLAUDE_CODE_SESSION_ID']).toBeUndefined()
    expect(env['CLAUDE_CODE_OAUTH_TOKEN']).toBe('oauth-secret')
    expect(env['CLAUDE_CONFIG_DIR']).toBe('/home/me/.claude-work')
    expect(env['ZAI_API_KEY']).toBe('zai-secret')
    expect(env['ANTHROPIC_BASE_URL']).toBe('https://example.test')
    expect('ANTHROPIC_API_KEY' in env).toBe(false)
    expect(env['CLAUDE_AGENT_SDK_CLIENT_APP']).toMatch(/^ctb-code\//)
  })
})
