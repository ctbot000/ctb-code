import clsx from 'clsx'
import { CircleX, Pencil, Plus, RefreshCw, Settings, ShieldCheck, Trash } from 'lucide-react'
import { useEffect, useState } from 'react'
import { blankProfile, ollamaProfile, onServer, priceNote, withAddress, withModel, withPrice } from '@shared/profiles'
import type { AppSettings, Effort, ModelProfile, ProviderStatus } from '@shared/types'
import { buildLabel, formatTokens } from '../lib/format'
import { useStore } from '../state/store'
import { EngineBadge } from './NewSession'
import { Badge, Button, IconButton, Modal, Spinner } from './ui'

// Settings: what can be reached, a few options, and the model profiles —
// the list you pick lanes from. Keys never pass through here: a profile only
// names the environment variable that holds one.

export function SettingsView() {
  const settings = useStore((s) => s.settings)
  const setSettings = useStore((s) => s.setSettings)
  const setError = useStore((s) => s.setError)
  const info = useStore((s) => s.info)
  const [statuses, setStatuses] = useState<ProviderStatus[] | null>(null)
  const [ollamaModels, setOllamaModels] = useState<string[]>([])
  const [editing, setEditing] = useState<ModelProfile | null>(null)

  const refresh = () => {
    setStatuses(null)
    void window.ctb.providerStatus().then((r) => {
      setStatuses(r.statuses)
      setOllamaModels(r.ollamaModels)
    })
  }
  useEffect(refresh, [])

  if (!settings) return null

  const save = async (next: AppSettings) => {
    try {
      setSettings(await window.ctb.setSettings(next))
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  const saveProfile = (profile: ModelProfile) => {
    const exists = settings.profiles.some((p) => p.id === profile.id)
    void save({ ...settings, profiles: exists ? settings.profiles.map((p) => (p.id === profile.id ? profile : p)) : [...settings.profiles, profile] })
    setEditing(null)
  }

  const missingOllama = ollamaModels.filter((name) => !settings.profiles.some((p) => p.provider === 'ollama' && p.model === name))

  return (
    <div className="flex h-full flex-col">
      <div className="drag flex h-12 shrink-0 items-center gap-2 border-b border-line px-5">
        <Settings size={16} className="text-muted" />
        <span className="text-[14px] font-semibold">Settings</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl space-y-8 px-8 py-8">
          <section>
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-[15px] font-semibold">Connections</h2>
              <IconButton title="Check again" onClick={refresh}>
                <RefreshCw size={13} />
              </IconButton>
            </div>
            {!statuses ? (
              <div className="flex items-center gap-2 text-[13px] text-muted">
                <Spinner /> Checking…
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {statuses.map((s) => (
                  <div key={s.id} className="rounded-xl border border-line bg-panel p-3">
                    <div className="flex items-center gap-1.5 text-[13.5px] font-medium">
                      {s.ok ? <ShieldCheck size={14} className="text-ok" /> : <CircleX size={14} className="text-bad" />}
                      {s.label}
                    </div>
                    <div className="mt-1 text-[12px] leading-snug text-muted">{s.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-3 text-[15px] font-semibold">Options</h2>
            <div className="space-y-4 rounded-xl border border-line bg-panel p-4">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 accent-[var(--c-accent)]"
                  checked={settings.claudeCodeUserSettings}
                  onChange={(e) => void save({ ...settings, claudeCodeUserSettings: e.target.checked })}
                />
                <span>
                  <span className="block text-[13.5px] font-medium">Load your own Claude Code settings into Claude Code lanes</span>
                  <span className="block text-[12.5px] leading-snug text-muted">
                    Off (the default): Claude Code lanes read only the project’s CLAUDE.md and .claude/settings.json, so every lane gets the same
                    instructions. On: they also load ~/.claude (your CLAUDE.md, hooks, permissions), just like Claude Code on your machine. Applies to
                    lanes started after the change.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 accent-[var(--c-accent)]"
                  checked={settings.lanesTakeTurns}
                  onChange={(e) => void save({ ...settings, lanesTakeTurns: e.target.checked })}
                />
                <span>
                  <span className="block text-[13.5px] font-medium">Lanes on the same local model take turns</span>
                  <span className="block text-[12.5px] leading-snug text-muted">
                    On (the default): one starts when the one before it is done, or waits for you. Ollama answers one request at a time, so side by side
                    they would only wait for each other. Off: they share the model. That helps when your Ollama serves several requests at once
                    (OLLAMA_NUM_PARALLEL).
                  </span>
                </span>
              </label>
              <label className="flex items-center gap-3">
                <span className="w-56 text-[13.5px] font-medium">Ollama address</span>
                <input
                  defaultValue={settings.ollamaUrl}
                  onBlur={(e) => e.target.value !== settings.ollamaUrl && void save({ ...settings, ollamaUrl: e.target.value.trim() })}
                  className="h-8 flex-1 rounded-lg border border-line bg-canvas px-2.5 font-mono text-[12.5px]"
                />
              </label>
              <label className="flex items-center gap-3">
                <span className="w-56 text-[13.5px] font-medium">Max model requests per message</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  defaultValue={settings.maxStepsPerTurn}
                  onBlur={(e) => void save({ ...settings, maxStepsPerTurn: Math.max(1, Number(e.target.value) || 40) })}
                  className="h-8 w-24 rounded-lg border border-line bg-canvas px-2.5 text-[13px]"
                />
                <span className="text-[12px] text-muted">For the CTB loop: a safety stop against agents that never finish. Five requests before it, the model is asked to wrap up, or to begin if nothing is written yet.</span>
              </label>
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-[15px] font-semibold">Model profiles</h2>
              <div className="ml-auto flex gap-1.5">
                <Button size="sm" onClick={() => setEditing(blankProfile())}>
                  <Plus size={13} /> Add profile
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    if (window.confirm('Replace all profiles with the built-in defaults?')) void window.ctb.resetProfiles().then(setSettings)
                  }}
                >
                  Reset to defaults
                </Button>
              </div>
            </div>
            {missingOllama.length > 0 && (
              <div className="mb-3 rounded-xl border border-dashed border-line p-3 text-[12.5px]">
                <span className="text-muted">Installed in Ollama but not in a profile: </span>
                {missingOllama.map((name) => (
                  <button key={name} onClick={() => setEditing(ollamaProfile(name))} className="mr-1.5 mb-1 rounded-md bg-hover px-2 py-0.5 font-mono text-[12px] hover:bg-accent-soft">
                    + {name}
                  </button>
                ))}
              </div>
            )}
            <div className="overflow-hidden rounded-xl border border-line">
              {settings.profiles.map((profile, i) => (
                <div key={profile.id} className={clsx('flex items-center gap-3 bg-panel px-3.5 py-2.5', i > 0 && 'border-t border-line')}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-medium">{profile.label}</span>
                      <EngineBadge profile={profile} />
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11.5px] text-muted">
                      {profile.model} · {profile.baseUrl || (profile.engine === 'claude-agent-sdk' ? 'your Claude Code login' : 'default endpoint')} ·{' '}
                      {formatTokens(profile.contextWindow)} context{profile.apiKeyEnv ? ` · key from $${profile.apiKeyEnv}` : ''}
                    </div>
                  </div>
                  {profile.effort && <Badge>effort {profile.effort}</Badge>}
                  <IconButton title="Edit" onClick={() => setEditing(profile)}>
                    <Pencil size={13} />
                  </IconButton>
                  <IconButton
                    title="Delete"
                    onClick={() => window.confirm(`Delete the profile "${profile.label}"?`) && void save({ ...settings, profiles: settings.profiles.filter((p) => p.id !== profile.id) })}
                  >
                    <Trash size={13} />
                  </IconButton>
                </div>
              ))}
            </div>
          </section>

          {info && (
            <section className="text-[12px] text-faint">
              CTB Code {info.version}
              {info.build && `, built from ${buildLabel(info.build)}`} · Electron {info.electron} · Node {info.node} · Claude Code {info.claudeCodeVersion} (bundled with the Agent SDK) ·
              lane workspaces in {info.workspacesRoot}
            </section>
          )}
        </div>
      </div>
      {editing && <ProfileEditor profile={editing} onCancel={() => setEditing(null)} onSave={saveProfile} />}
    </div>
  )
}

function ProfileEditor({ profile, onCancel, onSave }: { profile: ModelProfile; onCancel: () => void; onSave: (p: ModelProfile) => void }) {
  const [draft, setDraft] = useState<ModelProfile>(profile)
  const set = <K extends keyof ModelProfile>(key: K, value: ModelProfile[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const field = 'h-8 w-full rounded-lg border border-line bg-canvas px-2.5 text-[13px]'
  return (
    <Modal title={`Model profile: ${profile.label}`} onClose={onCancel}>
      <div className="grid grid-cols-2 gap-3 p-5 text-[12.5px]">
        <label className="col-span-2">
          <span className="mb-1 block text-muted">Label</span>
          <input className={field} value={draft.label} onChange={(e) => set('label', e.target.value)} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Engine</span>
          <select className={field} value={draft.engine} onChange={(e) => setDraft(onServer(draft, profile, e.target.value as ModelProfile['engine'], draft.provider))}>
            <option value="builtin">CTB loop (our own agent)</option>
            <option value="claude-agent-sdk">Claude Code harness (Agent SDK)</option>
          </select>
        </label>
        <label>
          <span className="mb-1 block text-muted">API format</span>
          <select className={field} value={draft.provider} onChange={(e) => setDraft(onServer(draft, profile, draft.engine, e.target.value as ModelProfile['provider']))} disabled={draft.engine === 'claude-agent-sdk'}>
            <option value="anthropic">Anthropic Messages</option>
            <option value="openai">OpenAI Chat Completions</option>
            <option value="ollama">Ollama native</option>
          </select>
        </label>
        <label>
          <span className="mb-1 block text-muted">Model id</span>
          <input className={clsx(field, 'font-mono')} value={draft.model} onChange={(e) => setDraft(withModel(draft, e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Base URL (empty: {draft.engine === 'claude-agent-sdk' ? 'your Claude Code login' : 'the default'})</span>
          <input className={clsx(field, 'font-mono')} value={draft.baseUrl ?? ''} onChange={(e) => setDraft(withAddress(draft, e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">API key variable (name only)</span>
          <input className={clsx(field, 'font-mono')} value={draft.apiKeyEnv ?? ''} placeholder="e.g. ZAI_API_KEY" onChange={(e) => set('apiKeyEnv', e.target.value.trim())} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Effort / reasoning</span>
          <select className={field} value={draft.effort ?? ''} onChange={(e) => set('effort', (e.target.value || undefined) as Effort | undefined)}>
            <option value="">model default</option>
            {(['low', 'medium', 'high', 'xhigh', 'max'] as const).map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-muted">Context window (tokens)</span>
          <input className={field} type="number" value={draft.contextWindow} onChange={(e) => set('contextWindow', Number(e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Max output tokens</span>
          <input className={field} type="number" value={draft.maxOutputTokens} onChange={(e) => set('maxOutputTokens', Number(e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Price in, $ per million tokens</span>
          <input className={field} type="number" step="0.01" value={draft.pricing?.input ?? 0} onChange={(e) => setDraft(withPrice(draft, 'input', Number(e.target.value)))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Price out, $ per million tokens</span>
          <input className={field} type="number" step="0.01" value={draft.pricing?.output ?? 0} onChange={(e) => setDraft(withPrice(draft, 'output', Number(e.target.value)))} />
        </label>
        <p className="col-span-2 -mt-1.5 text-[12px] leading-snug text-muted">{priceNote(draft.pricing)}</p>
        <label className="col-span-2">
          <span className="mb-1 block text-muted">Description</span>
          <input className={field} value={draft.description} onChange={(e) => set('description', e.target.value)} />
        </label>
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" disabled={!draft.model.trim() || !draft.label.trim()} onClick={() => onSave(draft)}>
          Save profile
        </Button>
      </div>
    </Modal>
  )
}
