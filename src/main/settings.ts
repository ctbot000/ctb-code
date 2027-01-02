import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { getCredentialsPath, loadConfigWithSource } from '@anthropic-ai/sdk/core/credentials'
import type { Connections } from '@shared/api'
import type { AppSettings, ModelProfile, ProviderStatus, ServerStatus } from '@shared/types'
import { HOSTS, type Host } from '@shared/hosts'
import { DEFAULT_OLLAMA_URL, DEFAULT_PROFILES, RETIRED_PROFILES } from '@shared/models'
import { repairProfile } from '@shared/profiles'
import { followServers, tidyServer } from '@shared/servers'
import { inTrouble } from './providers/gateway-trouble'
import { isWindowedCopy } from './providers/ollama-window'
import { askServer } from './providers/own-servers'
import { keyIn } from './providers/registry'

// App settings, saved as JSON in the app's data folder. API keys are never
// stored here: profiles name the environment variable that holds the key.

export function defaultSettings(): AppSettings {
  return {
    profiles: structuredClone(DEFAULT_PROFILES),
    ollamaUrl: DEFAULT_OLLAMA_URL,
    servers: [],
    claudeCodeUserSettings: false,
    maxStepsPerTurn: 40,
    lanesTakeTurns: true
  }
}

export class SettingsStore {
  private current: AppSettings

  constructor(private readonly file: string) {
    this.current = this.load()
  }

  private load(): AppSettings {
    const defaults = defaultSettings()
    if (!existsSync(this.file)) return defaults
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<AppSettings>
      const profiles = (Array.isArray(saved.profiles) ? saved.profiles : []).filter((p) => RETIRED_PROFILES[p.id] !== p.model).map(repairProfile)
      // An app update adds its new built-in profiles, and takes retired ones away. Yours are kept.
      for (const profile of DEFAULT_PROFILES) {
        if (!profiles.some((p) => p.id === profile.id)) profiles.push(structuredClone(profile))
      }
      return { ...defaults, ...saved, profiles }
    } catch {
      return defaults
    }
  }

  get(): AppSettings {
    return this.current
  }

  set(next: AppSettings): AppSettings {
    this.current = { ...next, profiles: next.profiles.map(sanitizeProfile), servers: next.servers.flatMap((server) => tidyServer(server) ?? []) }
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.current, null, 2))
    return this.current
  }

  /** Your servers have said what they run now: their profiles follow. */
  follow(said: ServerStatus[]): void {
    const profiles = followServers(this.current.profiles, this.current.servers, said)
    if (!isDeepStrictEqual(profiles, this.current.profiles)) this.set({ ...this.current, profiles })
  }

  resetProfiles(): AppSettings {
    return this.set({ ...this.current, profiles: structuredClone(DEFAULT_PROFILES) })
  }

  profile(id: string): ModelProfile | undefined {
    return this.current.profiles.find((p) => p.id === id)
  }
}

function sanitizeProfile(profile: ModelProfile): ModelProfile {
  return {
    ...profile,
    contextWindow: Math.max(1024, Math.round(Number(profile.contextWindow) || 8192)),
    maxOutputTokens: Math.max(256, Math.round(Number(profile.maxOutputTokens) || 4096))
  }
}

/** What can be reached right now: shown in Settings and on the start page, which asks again for what is not `known` yet. */
export async function providerStatus(settings: AppSettings, known: ServerStatus[] = []): Promise<Connections> {
  const servers = Promise.all(settings.servers.map((server) => known.find(({ id }) => id === server.id) ?? askServer(server)))
  const troubled = inTrouble(settings.profiles)
  const statuses: ProviderStatus[] = []
  let ollamaModels: string[] = []
  try {
    const res = await fetch(`${settings.ollamaUrl.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(3000) })
    const body = (await res.json()) as { models?: { name: string }[] }
    ollamaModels = (body.models ?? []).map((m) => m.name).filter((name) => !isWindowedCopy(name)).sort()
    statuses.push({
      id: 'ollama',
      label: 'Ollama (local models)',
      ok: true,
      detail: ollamaModels.length ? `${ollamaModels.length} model(s): ${ollamaModels.join(', ')}` : 'Running, but no models are installed. Get one that can call tools with `ollama pull`.'
    })
  } catch {
    statuses.push({ id: 'ollama', label: 'Ollama (local models)', ok: false, askAgain: true, detail: `Not reachable at ${settings.ollamaUrl}. Install it from ollama.com and run "ollama serve".` })
  }

  statuses.push(...HOSTS.map(hostStatus))
  statuses.push({ id: 'anthropic', label: 'Claude API (built-in loop)', ...(await anthropicStatus()) })
  statuses.push({
    id: 'claude-code',
    label: 'Claude Code (Agent SDK)',
    ok: true,
    detail: `Bundled Claude Code ${claudeCodeVersion()}. Uses your Claude Code login (run \`claude\` once and /login if it asks).`
  })
  return { statuses, ollamaModels, servers: await servers, troubled: await troubled }
}

/** Whether a hosted API has its key, or does without. Only a request would tell whether the key is good. */
export function hostStatus({ id, label, apiKeyEnv, keysAt, note, withoutKey }: Host): ProviderStatus {
  if (keyIn(apiKeyEnv)) return { id, label, ok: true, detail: `${apiKeyEnv} is set.` }
  const how = `Make a key at ${keysAt}${note ? ` (${note})` : ''}, and set ${apiKeyEnv} in the shell you start CTB Code from.`
  return withoutKey ? { id, label, ok: true, onlyFree: true, detail: `${how} ${withoutKey}` } : { id, label, ok: false, detail: how }
}

/**
 * Whether the Anthropic SDK will find credentials on its own, as it does for
 * the "Claude … · API" profiles: an API key in the environment, or a profile
 * saved by `ant auth login`. The SDK's own lookup reads the profile's config;
 * the file holding the token is only checked for, never opened.
 */
export async function anthropicStatus(): Promise<{ ok: boolean; detail: string }> {
  if (keyIn('ANTHROPIC_API_KEY') || keyIn('ANTHROPIC_AUTH_TOKEN')) return { ok: true, detail: 'An Anthropic API key is set.' }
  try {
    const loaded = await loadConfigWithSource()
    if (loaded?.config.authentication.type === 'oidc_federation') {
      return { ok: true, detail: 'Workload identity federation is set up.' }
    }
    if (loaded) {
      const tokenFile = await getCredentialsPath(loaded.config)
      return tokenFile && existsSync(tokenFile)
        ? { ok: true, detail: 'Signed in with `ant auth login`.' }
        : { ok: false, detail: 'An `ant` profile exists, but nobody is signed in. Run `ant auth login`.' }
    }
  } catch (error) {
    return { ok: false, detail: `Could not read the \`ant\` profile: ${error instanceof Error ? error.message : String(error)}` }
  }
  return {
    ok: false,
    detail: 'Not signed in. Run `ant auth login` (or set ANTHROPIC_API_KEY) for the "Claude … · API" profiles; until then those lanes say so when you send.'
  }
}

function claudeCodeVersion(): string {
  try {
    // The package does not export its package.json; find it next to the entry point.
    const entry = createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk')
    const pkg = JSON.parse(readFileSync(join(dirname(entry), 'package.json'), 'utf8')) as { claudeCodeVersion?: string; version: string }
    return pkg.claudeCodeVersion ?? `(SDK ${pkg.version})`
  } catch {
    return ''
  }
}
