// Environment variables for the processes CTB Code starts.
//
// Two rules:
// - Commands the *model* runs (Bash) never see API keys or tokens. A model
//   that can run `env` could otherwise read and leak them.
// - The Claude Code harness must not think it is running inside another
//   Claude Code session. If CTB Code itself was started from one (say, from a
//   terminal inside Claude Code), variables such as CLAUDECODE=1 and the host's
//   session id would leak into the child and change how it behaves.

const SECRET = /(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i

/** Claude Code variables a person sets on purpose; everything else CLAUDE_* is a parent session's. */
const CLAUDE_USER_SETTINGS = new Set([
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_MAX_OUTPUT_TOKENS',
  'CLAUDE_CODE_GIT_BASH_PATH'
])

function isParentSessionVar(name: string): boolean {
  if (CLAUDE_USER_SETTINGS.has(name)) return false
  return name === 'CLAUDECODE' || name === 'AI_AGENT' || name.startsWith('CLAUDE_')
}

/** The environment for tool commands: no secrets, no parent-session markers. */
export function toolEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined || SECRET.test(name) || isParentSessionVar(name)) continue
    env[name] = value
  }
  env['CTB_CODE'] = '1'
  env['GIT_TERMINAL_PROMPT'] = '0' // never hang on a password prompt
  env['PAGER'] = 'cat'
  env['GIT_PAGER'] = 'cat'
  return env
}

/** The environment for a Claude Code subprocess, plus any backend overrides. */
export function harnessEnv(overrides: Record<string, string | undefined>, base: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined || isParentSessionVar(name)) continue
    env[name] = value
  }
  env['CLAUDE_AGENT_SDK_CLIENT_APP'] = 'ctb-code/0.1.0'
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[name]
    else env[name] = value
  }
  return env
}

/** Names of the variables that were removed, for the inspector. */
export function removedForTools(base: NodeJS.ProcessEnv = process.env): string[] {
  return Object.keys(base).filter((name) => SECRET.test(name) || isParentSessionVar(name)).sort()
}
