import clsx from 'clsx'
import { CircleX, Pencil, Plus, RefreshCw, Settings, ShieldCheck, Trash } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Connections } from '@shared/api'
import { blankProfile, ollamaProfile, onServer, priceNote, withAddress, withModel, withPrice } from '@shared/profiles'
import { CLAUDE_CODE_WINDOW, isModel, missingProfiles, movedTo, serverAt, tidyServer, tooSmallForClaudeCode } from '@shared/servers'
import { EFFORTS, type AppSettings, type Effort, type ModelProfile, type ModelServer, type ServerModel } from '@shared/types'
import { buildLabel, formatTokens } from '../lib/format'
import { useStore } from '../state/store'
import { ModelPicker } from './ModelPicker'
import { EngineBadge } from './NewSession'
import { Badge, Button, IconButton, Modal, Spinner } from './ui'

// Settings: what can be reached, a few options, and the model profiles —
// the list you pick lanes from. Keys never pass through here: a profile only
// names the environment variable that holds one.

export function SettingsView() {
  const settings = useStore((s) => s.settings)
  const setSettings = useStore((s) => s.setSettings)
  const setError = useStore((s) => s.setError)
  const checkConnections = useStore((s) => s.checkConnections)
  const info = useStore((s) => s.info)
  const [found, setFound] = useState<Connections | null>(null)
  const [editing, setEditing] = useState<ModelProfile | null>(null)
  const [picking, setPicking] = useState(false)
  const [editingServer, setEditingServer] = useState<ModelServer | null>(null)

  const refresh = () => {
    setFound(null)
    void checkConnections().then(setFound)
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

  // An app that was started before this page changed knows no servers yet.
  const servers = settings.servers ?? []
  const statusOf = (server: ModelServer) => found?.servers?.find((s) => s.id === server.id)

  const saveServer = async (server: ModelServer) => {
    const before = servers.find((s) => s.id === server.id)
    setEditingServer(null)
    await save({
      ...settings,
      servers: before ? servers.map((s) => (s === before ? server : s)) : [...servers, server],
      profiles: before ? movedTo(settings.profiles, before, server) : settings.profiles
    })
    refresh()
  }

  const missingOllama = (found?.ollamaModels ?? []).filter((name) => !settings.profiles.some((p) => p.provider === 'ollama' && p.model === name))
  const asked = servers.flatMap((server) => {
    const status = statusOf(server)
    return status ? [{ server, ...status }] : []
  })
  const missingOnServers = asked.flatMap((status) => missingProfiles(status.server, status, settings.profiles))
  const tooSmall = asked.flatMap(({ models, formats }) => (formats.includes('anthropic') ? models.filter(tooSmallForClaudeCode) : []))
  const runsOn = (profile: ModelProfile): ServerModel | undefined => {
    const server = serverAt(profile.baseUrl, servers)
    return server && statusOf(server)?.models.find((model) => isModel(profile, model))
  }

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
              <div className="ml-auto">
                <Button size="sm" onClick={() => setEditingServer({ id: `server-${Date.now().toString(36)}`, name: '', url: '', apiKeyEnv: '' })}>
                  <Plus size={13} /> Add server
                </Button>
              </div>
            </div>
            {!found ? (
              <div className="flex items-center gap-2 text-[13px] text-muted">
                <Spinner /> Checking…
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {found.statuses.map((s) => (
                  <Connection key={s.id} {...s} />
                ))}
                {servers.map((server) => (
                  <Connection key={server.id} label={server.name} ok={statusOf(server)?.ok ?? false} detail={statusOf(server)?.detail ?? 'Not asked yet.'}>
                    <IconButton title={`Edit ${server.name}`} onClick={() => setEditingServer(server)}>
                      <Pencil size={13} />
                    </IconButton>
                    <IconButton
                      title={`Remove ${server.name}`}
                      onClick={() => window.confirm(`Remove "${server.name}" from the list? Its profiles stay.`) && void save({ ...settings, servers: servers.filter((s) => s !== server) })}
                    >
                      <Trash size={13} />
                    </IconButton>
                  </Connection>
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
                  <span className="block text-[13.5px] font-medium">Lanes on the same model of your own take turns</span>
                  <span className="block text-[12.5px] leading-snug text-muted">
                    On (the default): one starts when the one before it is done, or waits for you. Side by side they would only slow each other down:
                    Ollama answers one request at a time, and other servers divide their speed. Off: they share the model. That helps when your server
                    gains from several requests at once, as vLLM does, or Ollama with OLLAMA_NUM_PARALLEL.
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
                <span className="text-[12px] text-muted">A safety stop against agents that never finish. A subagent in Claude Code may make as many of its own. On the CTB loop, the model is asked to wrap up five requests before it, or to begin if nothing is written yet.</span>
              </label>
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-[15px] font-semibold">Model profiles</h2>
              <div className="ml-auto flex gap-1.5">
                <Button size="sm" onClick={() => setPicking(true)}>
                  <Plus size={13} /> Choose a model
                </Button>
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
            {missingOnServers.length > 0 && (
              <div className="mb-3 rounded-xl border border-dashed border-line p-3 text-[12.5px]">
                <span className="text-muted">On your servers but not in a profile: </span>
                {missingOnServers.slice(0, OFFERS).map((profile) => (
                  <button key={profile.id} onClick={() => setEditing(profile)} className="mr-1.5 mb-1 rounded-md bg-hover px-2 py-0.5 font-mono text-[12px] hover:bg-accent-soft">
                    + {profile.label}
                  </button>
                ))}
                {missingOnServers.length > OFFERS && <span className="text-muted">and {missingOnServers.length - OFFERS} more: use Add profile.</span>}
              </div>
            )}
            {tooSmall.length > 0 && (
              <p className="mb-3 text-[12.5px] leading-snug text-muted">
                Claude Code’s harness needs a window of {CLAUDE_CODE_WINDOW.toLocaleString('en-US')} tokens. Your server gives{' '}
                {tooSmall.map((model) => `${model.id} ${model.contextWindow!.toLocaleString('en-US')}`).join(', ')}: start it with a larger one to run that model there, too.
              </p>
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
      {picking && (
        <ModelPicker
          isPicked={(profile) => settings.profiles.some((p) => p.id === profile.id)}
          onPick={(profile) => {
            setPicking(false)
            setEditing(profile)
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {editing && <ProfileEditor profile={editing} servers={servers} runsOn={runsOn} onCancel={() => setEditing(null)} onSave={saveProfile} />}
      {editingServer && <ServerEditor server={editingServer} onCancel={() => setEditingServer(null)} onSave={(server) => void saveServer(server)} />}
    </div>
  )
}

/** How many models of your servers to offer as profiles. */
const OFFERS = 20
const FIELD = 'h-8 w-full rounded-lg border border-line bg-canvas px-2.5 text-[13px]'

function Connection({ label, ok, detail, children }: { label: string; ok: boolean; detail: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <div className="flex items-center gap-1.5 text-[13.5px] font-medium">
        {ok ? <ShieldCheck size={14} className="shrink-0 text-ok" /> : <CircleX size={14} className="shrink-0 text-bad" />}
        <span className="truncate">{label}</span>
        {children && <span className="-my-1 ml-auto flex">{children}</span>}
      </div>
      <div className="mt-1 text-[12px] leading-snug text-muted">{detail}</div>
    </div>
  )
}

function ServerEditor({ server, onCancel, onSave }: { server: ModelServer; onCancel: () => void; onSave: (server: ModelServer) => void }) {
  const [draft, setDraft] = useState(server)
  const tidy = tidyServer(draft)
  const isName = /^([a-z_]\w*)?$/i.test(draft.apiKeyEnv.trim())
  return (
    <Modal title={server.url ? `Server: ${server.name}` : 'Add a server of your own'} onClose={onCancel}>
      <div className="space-y-3 p-5 text-[12.5px]">
        <p className="leading-snug text-muted">A computer of yours that runs models, with oMLX, LM Studio, vLLM, llama.cpp or Ollama on it. CTB Code asks it for its models.</p>
        <label className="block">
          <span className="mb-1 block text-muted">Name</span>
          <input className={FIELD} value={draft.name} placeholder="e.g. Mac mini" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-muted">Address</span>
          <input className={clsx(FIELD, 'font-mono')} value={draft.url} placeholder="e.g. http://192.168.0.10:8000" onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
          <span className="mt-1 block text-muted">{tidy && tidy.url !== draft.url.trim() ? `Taken as ${tidy.url}` : 'Any page of it will do, such as its dashboard.'}</span>
        </label>
        <label className="block">
          <span className="mb-1 block text-muted">API key variable (name only; empty: it asks for no key)</span>
          <input className={clsx(FIELD, 'font-mono')} value={draft.apiKeyEnv} placeholder="e.g. MY_SERVER_API_KEY" onChange={(e) => setDraft({ ...draft, apiKeyEnv: e.target.value })} />
          <span className={clsx('mt-1 block', isName ? 'text-muted' : 'text-bad')}>
            {isName ? 'The key itself stays in your shell: export it there under this name, and start CTB Code from it.' : 'This is no name of a variable. Do not type the key itself here.'}
          </span>
        </label>
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" disabled={!tidy || !isName} onClick={() => tidy && onSave(tidy)}>
          Save server
        </Button>
      </div>
    </Modal>
  )
}

interface ProfileEditorProps {
  profile: ModelProfile
  servers: ModelServer[]
  /** What a server of yours says of a profile's model. */
  runsOn(profile: ModelProfile): ServerModel | undefined
  onCancel(): void
  onSave(profile: ModelProfile): void
}

function ProfileEditor({ profile, servers, runsOn, onCancel, onSave }: ProfileEditorProps) {
  const [draft, setDraft] = useState<ModelProfile>(profile)
  const takes = runsOn(draft)?.efforts ?? EFFORTS
  const set = <K extends keyof ModelProfile>(key: K, value: ModelProfile[K]) => setDraft((d) => ({ ...d, [key]: value }))
  return (
    <Modal title={`Model profile: ${profile.label}`} onClose={onCancel}>
      <div className="grid grid-cols-2 gap-3 p-5 text-[12.5px]">
        <label className="col-span-2">
          <span className="mb-1 block text-muted">Label</span>
          <input className={FIELD} value={draft.label} onChange={(e) => set('label', e.target.value)} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Engine</span>
          <select className={FIELD} value={draft.engine} onChange={(e) => setDraft(onServer(draft, profile, e.target.value as ModelProfile['engine'], draft.provider, servers))}>
            <option value="builtin">CTB loop (our own agent)</option>
            <option value="claude-agent-sdk">Claude Code harness (Agent SDK)</option>
          </select>
        </label>
        <label>
          <span className="mb-1 block text-muted">API format</span>
          <select className={FIELD} value={draft.provider} onChange={(e) => setDraft(onServer(draft, profile, draft.engine, e.target.value as ModelProfile['provider'], servers))} disabled={draft.engine === 'claude-agent-sdk'}>
            <option value="anthropic">Anthropic Messages</option>
            <option value="openai">OpenAI Chat Completions</option>
            <option value="ollama">Ollama native</option>
          </select>
        </label>
        <label>
          <span className="mb-1 block text-muted">Model id</span>
          <input className={clsx(FIELD, 'font-mono')} value={draft.model} onChange={(e) => setDraft(withModel(draft, e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Base URL (empty: {draft.engine === 'claude-agent-sdk' ? 'your Claude Code login' : 'the default'})</span>
          <input className={clsx(FIELD, 'font-mono')} value={draft.baseUrl ?? ''} onChange={(e) => setDraft(withAddress(draft, e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">API key variable (name only)</span>
          <input className={clsx(FIELD, 'font-mono')} value={draft.apiKeyEnv ?? ''} placeholder="e.g. ZAI_API_KEY" onChange={(e) => set('apiKeyEnv', e.target.value.trim())} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Effort / reasoning</span>
          <select className={FIELD} value={draft.effort ?? ''} onChange={(e) => set('effort', (e.target.value || undefined) as Effort | undefined)}>
            <option value="">{draft.engine === 'claude-agent-sdk' ? 'Claude Code’s default' : 'model default'}</option>
            {EFFORTS.filter((e) => takes.includes(e) || e === draft.effort).map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block text-muted">Context window (tokens)</span>
          <input className={FIELD} type="number" value={draft.contextWindow} onChange={(e) => set('contextWindow', Number(e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Max output tokens</span>
          <input className={FIELD} type="number" value={draft.maxOutputTokens} onChange={(e) => set('maxOutputTokens', Number(e.target.value))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Price in, $ per million tokens</span>
          <input className={FIELD} type="number" step="0.01" value={draft.pricing?.input ?? 0} onChange={(e) => setDraft(withPrice(draft, 'input', Number(e.target.value)))} />
        </label>
        <label>
          <span className="mb-1 block text-muted">Price out, $ per million tokens</span>
          <input className={FIELD} type="number" step="0.01" value={draft.pricing?.output ?? 0} onChange={(e) => setDraft(withPrice(draft, 'output', Number(e.target.value)))} />
        </label>
        <p className="col-span-2 -mt-1.5 text-[12px] leading-snug text-muted">{priceNote(draft.pricing)}</p>
        {draft.filledIn && serverAt(draft.baseUrl, servers) && (
          <p className="col-span-2 -mt-1.5 text-[12px] leading-snug text-muted">
            The window, the longest answer and the effort come from your server, and change when it says something else. One that you change here stays as you set it.
          </p>
        )}
        <label className="col-span-2">
          <span className="mb-1 block text-muted">Description</span>
          <input className={FIELD} value={draft.description} onChange={(e) => set('description', e.target.value)} />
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
