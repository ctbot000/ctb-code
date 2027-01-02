import clsx from 'clsx'
import { Check, Cloud, FolderGit2, FolderOpen, Laptop, Layers, Plus, Server, TriangleExclamationPoint } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Connections } from '@shared/api'
import { missingKey } from '@shared/host-models'
import { hostOf, HOSTS } from '@shared/hosts'
import { DEFAULT_SESSION_PROFILES, LANE_COLORS } from '@shared/models'
import { isModel, serverAt } from '@shared/servers'
import { PERMISSION_MODES, type FolderInfo, type Isolation, type ModelProfile, type PermissionMode, type ProviderStatus, type ServerStatus } from '@shared/types'
import { isBusy } from '../lib/format'
import { useStore } from '../state/store'
import { ModelPicker } from './ModelPicker'
import { Badge, Button, Notice, Spinner } from './ui'

// The start page: pick a folder, the models to compare, and how their
// workspaces are kept apart.

const MAX_LANES = 5

const HOST_NAMES = new Intl.ListFormat('en').format(HOSTS.map(({ name }) => name))

/** How often to ask again what gave no answer. */
const ASK_AGAIN_MS = 5000

const ISOLATIONS: { id: Isolation; label: string; hint: string }[] = [
  { id: 'worktree', label: 'Git worktree per lane', hint: 'Each lane gets its own checkout on its own branch. Lanes cannot see or break each other’s edits.' },
  { id: 'copy', label: 'Copy per lane', hint: 'For folders that are not git repositories: each lane works in a copy (node_modules and build folders are skipped).' },
  { id: 'shared', label: 'Shared folder', hint: 'All lanes work in the folder itself. Fine for questions; risky when several lanes edit.' }
]

export function NewSession() {
  const settings = useStore((s) => s.settings)
  const setError = useStore((s) => s.setError)
  const setSession = useStore((s) => s.setSession)
  const setView = useStore((s) => s.setView)
  const checkConnections = useStore((s) => s.checkConnections)
  const keepProfile = useStore((s) => s.keepProfile)
  const atWork = useStore((s) => s.sessions.some(({ lanes }) => lanes.some((lane) => isBusy(lane.status))))

  const [folder, setFolder] = useState<FolderInfo | null>(null)
  const [selected, setSelected] = useState<string[]>(DEFAULT_SESSION_PROFILES)
  const [isolation, setIsolation] = useState<Isolation>('worktree')
  const [mode, setMode] = useState<PermissionMode>('default')
  const [found, setFound] = useState<Connections | null>(null)
  const [creating, setCreating] = useState(false)
  const [newerCode, setNewerCode] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)

  // Everything is asked when this page opens and when you come back to it. What
  // gave no answer is asked again every few seconds, as long as somebody can
  // see the page: a computer wakes up, or its server starts.
  useEffect(() => {
    let latest = 0
    const watch = async () => {
      const mine = ++latest
      let now = await checkConnections()
      while (mine === latest) {
        setFound(now)
        if (![...now.statuses, ...now.servers].some((s) => s.askAgain)) return
        do await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MS))
        while (document.hidden && mine === latest)
        if (mine === latest) now = await checkConnections(now.servers.filter((s) => !s.askAgain))
      }
    }
    void watch()
    window.addEventListener('focus', watch)
    return () => {
      latest++
      window.removeEventListener('focus', watch)
    }
  }, [checkConnections])

  // The folder can move on while this page is open, so ask again when you come back to it.
  useEffect(() => {
    const ask = () => void window.ctb.newerCode().then(setNewerCode)
    ask()
    window.addEventListener('focus', ask)
    return () => window.removeEventListener('focus', ask)
  }, [])

  useEffect(() => {
    if (folder) setIsolation(folder.isGitRepo ? 'worktree' : 'copy')
  }, [folder])

  const profiles = settings?.profiles ?? []
  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((x) => x !== id) : current.length >= MAX_LANES ? current : [...current, id]))

  const pick = async () => {
    const info = await window.ctb.pickFolder()
    if (info) setFolder(info)
  }

  const create = async () => {
    if (!folder) return
    setCreating(true)
    try {
      const ordered = profiles.filter((p) => selected.includes(p.id)).map((p) => p.id)
      const session = await window.ctb.createSession({ folder: folder.path, profileIds: ordered, isolation, permissionMode: mode })
      setSession(session)
      useStore.setState({ targets: [], inspector: null })
      setView('session')
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setCreating(false)
    }
  }

  const problemWith = (status?: ProviderStatus | ServerStatus): string | null => {
    if (!status || status.ok) return null
    return status.askAgain ? `${status.detail} Still checking.` : status.detail
  }

  const warningFor = (profile: ModelProfile): string | null => {
    const server = serverAt(profile.baseUrl, settings?.servers ?? [])
    if (server) {
      const s = found?.servers?.find(({ id }) => id === server.id)
      return s?.ok && !s.models.some((model) => isModel(profile, model)) ? `${server.name} does not list this model now.` : problemWith(s)
    }
    const status = (id: string) => found?.statuses.find((s) => s.id === id)
    if (profile.provider === 'ollama' || (profile.engine === 'claude-agent-sdk' && profile.baseUrl?.includes('11434'))) return problemWith(status('ollama'))
    const host = hostOf(profile)
    if (host) return missingKey(status(host.id), profile.pricing) ?? (found?.troubled?.includes(profile.id) ? `${host.name} has trouble with this model now, so a lane may get no answer.` : null)
    if (profile.engine === 'builtin' && profile.provider === 'anthropic') return problemWith(status('anthropic'))
    return null
  }

  return (
    <div className="flex h-full flex-col">
      <div className="drag h-12 shrink-0" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-8 pt-6 pb-16">
          <h1 className="font-serif text-[30px] leading-tight font-medium tracking-tight">Run coding agents side by side</h1>
          <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
            Give the same task to GLM, Claude Code and models of your own at once, watch each one work, and open the inspector to see what really
            happens inside an agent: every request, every tool call, every permission check.
          </p>
          {newerCode && (
            <div role="status" className="mt-5">
              <Notice level="warn" text={newerCode + (atWork ? ' That stops the lanes that are at work.' : '')} />
            </div>
          )}

          <Section number={1} title="Project folder">
            <div className="flex items-center gap-3">
              <Button onClick={() => void pick()}>
                <FolderOpen size={15} /> {folder ? 'Change…' : 'Choose folder…'}
              </Button>
              {folder ? (
                <div className="min-w-0">
                  <div className="truncate font-mono text-[12.5px]">{folder.path}</div>
                  <div className="text-[12px] text-muted">
                    {folder.isGitRepo ? (
                      <>
                        git repository{folder.branch ? ` on ${folder.branch}` : ''}
                        {folder.dirty && <span className="text-warn"> · has uncommitted changes (worktrees start from the last commit)</span>}
                      </>
                    ) : (
                      'not a git repository'
                    )}
                  </div>
                </div>
              ) : (
                <span className="text-[13px] text-muted">The agents will work on this project.</span>
              )}
            </div>
          </Section>

          <Section number={2} title={`Lanes (${selected.length} of up to ${MAX_LANES})`}>
            <div className="grid grid-cols-2 gap-2">
              {profiles.map((profile) => {
                const index = selected.indexOf(profile.id)
                const on = index >= 0
                const warning = warningFor(profile)
                return (
                  <button
                    key={profile.id}
                    onClick={() => toggle(profile.id)}
                    className={clsx(
                      'relative flex flex-col rounded-xl border p-3 text-left transition-colors',
                      on ? 'border-accent/60 bg-accent-soft/40' : 'border-line bg-panel hover:border-line-strong'
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className={clsx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-transparent text-white' : 'border-line-strong')}
                        style={on ? { background: LANE_COLORS[index % LANE_COLORS.length] } : undefined}
                      >
                        {on && <Check size={11} strokeWidth={3} />}
                      </span>
                      <span className="text-[13.5px] leading-5 font-medium text-balance">{profile.label}</span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <EngineBadge profile={profile} />
                      {profile.badge === 'local' && (
                        <Badge>
                          <Laptop size={11} /> local
                        </Badge>
                      )}
                      {profile.badge === 'server' && (
                        <Badge>
                          <Server size={11} /> your server
                        </Badge>
                      )}
                      {profile.badge === 'cloud' && (
                        <Badge>
                          <Cloud size={11} /> cloud
                        </Badge>
                      )}
                      {profile.badge === 'free' && (
                        <Badge tone="ok">
                          <Cloud size={11} /> free
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1.5 text-[12px] leading-snug text-muted">{profile.description}</div>
                    {warning && (
                      <div className="mt-1.5 flex gap-1 text-[11.5px] leading-snug text-warn">
                        <TriangleExclamationPoint size={12} className="mt-px shrink-0" /> {warning}
                      </div>
                    )}
                  </button>
                )
              })}
              <button
                onClick={() => setPicking(true)}
                className="col-span-2 flex items-center gap-2.5 rounded-xl border border-dashed border-line-strong p-3 text-left hover:border-accent/60 hover:bg-accent-soft/30"
              >
                <Plus size={15} className="shrink-0 text-muted" />
                <span>
                  <span className="block text-[13.5px] font-medium">More models…</span>
                  <span className="block text-[12px] leading-snug text-muted">All that {HOST_NAMES} have for an agent, in either harness.</span>
                </span>
              </button>
            </div>
          </Section>

          <Section number={3} title="Workspaces">
            <div className="space-y-1.5">
              {ISOLATIONS.map((option) => {
                const disabled = option.id === 'worktree' && folder !== null && !folder.isGitRepo
                return (
                  <label
                    key={option.id}
                    className={clsx(
                      'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2',
                      isolation === option.id ? 'border-accent/60 bg-accent-soft/30' : 'border-line bg-panel',
                      disabled && 'cursor-not-allowed opacity-50'
                    )}
                  >
                    <input type="radio" className="mt-1 accent-[var(--c-accent)]" disabled={disabled} checked={isolation === option.id} onChange={() => setIsolation(option.id)} />
                    <span>
                      <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
                        {option.id === 'worktree' ? <FolderGit2 size={14} /> : <Layers size={14} />} {option.label}
                      </span>
                      <span className="block text-[12px] text-muted">{option.hint}</span>
                    </span>
                  </label>
                )
              })}
            </div>
          </Section>

          <Section number={4} title="Permissions">
            <select value={mode} onChange={(e) => setMode(e.target.value as PermissionMode)} className="h-9 rounded-lg border border-line bg-panel px-2.5 text-[13.5px]">
              {PERMISSION_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[12.5px] text-muted">{PERMISSION_MODES.find((m) => m.id === mode)?.hint} You can change it per lane later.</p>
          </Section>

          <div className="mt-8 flex items-center gap-3">
            <Button variant="primary" disabled={!folder || selected.length === 0 || creating} onClick={() => void create()}>
              {creating && <Spinner />} Start session
            </Button>
            {!folder && <span className="text-[13px] text-muted">Choose a folder first.</span>}
          </div>
        </div>
      </div>
      {picking && (
        <ModelPicker
          isPicked={(profile) => selected.includes(profile.id)}
          full={selected.length >= MAX_LANES ? `A session has up to ${MAX_LANES} lanes. Take one away to pick another model.` : undefined}
          onPick={(profile) => void keepProfile(profile).then(() => toggle(profile.id))}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}

function Section({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-2.5 flex items-center gap-2 text-[14px] font-semibold">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-subtle text-[11.5px] text-muted ring-1 ring-line">{number}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

export function EngineBadge({ profile }: { profile: ModelProfile }) {
  return profile.engine === 'claude-agent-sdk' ? (
    <Badge tone="accent" title="The real Claude Code agent, driven through the Claude Agent SDK">
      Claude Code harness
    </Badge>
  ) : (
    <Badge tone="info" title="CTB Code's own, fully visible agent loop">
      CTB loop · {profile.provider === 'openai' ? 'OpenAI API' : profile.provider === 'ollama' ? 'Ollama API' : 'Messages API'}
    </Badge>
  )
}
