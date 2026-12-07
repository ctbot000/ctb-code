import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { AppSettings, ModelProfile, ProviderStatus } from '@shared/types'
import { DEFAULT_OLLAMA_URL, DEFAULT_PROFILES } from '@shared/models'

// App settings, saved as JSON in the app's data folder. API keys are never
// stored here: profiles name the environment variable that holds the key.

export function defaultSettings(): AppSettings {
  return {
    profiles: structuredClone(DEFAULT_PROFILES),
    ollamaUrl: DEFAULT_OLLAMA_URL,
    claudeCodeUserSettings: false,
    maxStepsPerTurn: 40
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
      const profiles = Array.isArray(saved.profiles) ? saved.profiles : []
      // New built-in profiles from an app update are added; yours are kept.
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
    this.current = { ...next, profiles: next.profiles.map(sanitizeProfile) }
    mkdirSync(dirname(this.file), { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.current, null, 2))
    return this.current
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

/** What can be reached right now: shown in Settings and the new-session dialog. */
export async function providerStatus(settings: AppSettings): Promise<{ statuses: ProviderStatus[]; ollamaModels: string[] }> {
  const statuses: ProviderStatus[] = []
  let ollamaModels: string[] = []
  try {
    const res = await fetch(`${settings.ollamaUrl.replace(/\/$/, '')}/api/tags`, { signal: AbortSignal.timeout(3000) })
    const body = (await res.json()) as { models?: { name: string }[] }
    ollamaModels = (body.models ?? []).map((m) => m.name).sort()
    statuses.push({
      id: 'ollama',
      label: 'Ollama (local models)',
      ok: true,
      detail: ollamaModels.length ? `${ollamaModels.length} model(s): ${ollamaModels.join(', ')}` : 'Running, but no models are installed (try: ollama pull qwen2.5-coder:7b).'
    })
  } catch {
    statuses.push({ id: 'ollama', label: 'Ollama (local models)', ok: false, detail: `Not reachable at ${settings.ollamaUrl}. Install it from ollama.com and run "ollama serve".` })
  }

  const has = (name: string) => Boolean(process.env[name]?.trim())
  statuses.push({
    id: 'zai',
    label: 'Z.ai (GLM)',
    ok: has('ZAI_API_KEY'),
    detail: has('ZAI_API_KEY') ? 'ZAI_API_KEY is set.' : 'Set ZAI_API_KEY (a GLM Coding Plan key works) in the shell you start CTB Code from.'
  })
  statuses.push({
    id: 'anthropic',
    label: 'Claude API (built-in loop)',
    ok: has('ANTHROPIC_API_KEY') || has('ANTHROPIC_AUTH_TOKEN'),
    detail:
      has('ANTHROPIC_API_KEY') || has('ANTHROPIC_AUTH_TOKEN')
        ? 'An Anthropic API key is set.'
        : 'No ANTHROPIC_API_KEY. Run `ant auth login` (or set ANTHROPIC_API_KEY) for the "Claude … · API" profiles; if neither is found, those lanes say so when you send.'
  })
  statuses.push({
    id: 'claude-code',
    label: 'Claude Code (Agent SDK)',
    ok: true,
    detail: `Bundled Claude Code ${claudeCodeVersion()}. Uses your Claude Code login (run \`claude\` once and /login if it asks).`
  })
  return { statuses, ollamaModels }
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
