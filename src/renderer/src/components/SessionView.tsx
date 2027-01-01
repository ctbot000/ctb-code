import clsx from 'clsx'
import { ArrowUp, FolderGit2, GitCompareArrows, Plus, RefreshCw, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { LANE_COLORS } from '@shared/models'
import { PERMISSION_MODES, type LaneDiff, type ModelProfile, type PermissionMode, type SessionSnapshot } from '@shared/types'
import { buildLabel, isBusy } from '../lib/format'
import { useStore } from '../state/store'
import { DiffView } from './DiffView'
import { Inspector } from './Inspector'
import { LaneColumn } from './LaneColumn'
import { ModelPicker } from './ModelPicker'
import { Button, IconButton, Menu, MenuItem, Modal, Spinner } from './ui'

// A session: its lanes side by side, one composer that can talk to all of
// them, and the inspector for the lane you are looking into.

export function SessionView() {
  const session = useStore((s) => s.session)
  const inspector = useStore((s) => s.inspector)
  const setError = useStore((s) => s.setError)
  const reloadSession = useStore((s) => s.reloadSession)
  const readOnly = useStore((s) => s.readOnly)
  const [comparing, setComparing] = useState(false)

  if (!session) return null

  const removeLane = async (laneId: string, label: string) => {
    if (!window.confirm(`Remove the lane "${label}"? Its workspace is deleted.`)) return
    try {
      const note = await window.ctb.removeLane(session.id, laneId)
      if (note) setError(note)
      if (inspector?.laneId === laneId) useStore.getState().closeInspector()
      await reloadSession()
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <Header session={session} onCompare={() => setComparing(true)} />
        <div className="flex min-h-0 flex-1 overflow-x-auto">
          {session.lanes.map((lane, i) => (
            <LaneColumn
              key={lane.id}
              sessionId={session.id}
              lane={lane}
              color={LANE_COLORS[i % LANE_COLORS.length]!}
              onRemove={() => void removeLane(lane.id, lane.profile.label)}
            />
          ))}
          {session.lanes.length === 0 && <div className="m-auto text-[13px] text-muted">No lanes. Add one with “Add lane”.</div>}
        </div>
        {readOnly ? <RecordingNote session={session} /> : <Composer session={session} />}
      </div>
      {inspector && <Inspector />}
      {comparing && <CompareDialog session={session} onClose={() => setComparing(false)} />}
    </div>
  )
}

function Header({ session, onCompare }: { session: SessionSnapshot; onCompare: () => void }) {
  const settings = useStore((s) => s.settings)
  const setError = useStore((s) => s.setError)
  const reloadSession = useStore((s) => s.reloadSession)
  const readOnly = useStore((s) => s.readOnly)
  const keepProfile = useStore((s) => s.keepProfile)
  const [adding, setAdding] = useState(false)
  const [picking, setPicking] = useState(false)
  const isolation = session.lanes[0]?.isolation

  const rename = async () => {
    if (readOnly) return
    const title = window.prompt('Session title', session.title)
    if (title === null) return
    await window.ctb.renameSession(session.id, title)
    useStore.setState((s) => (s.session ? { session: { ...s.session, title } } : {}))
  }

  const addLane = async (profile: ModelProfile) => {
    setPicking(false)
    setAdding(true)
    try {
      await keepProfile(profile)
      await window.ctb.addLane(session.id, profile.id)
      await reloadSession()
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setAdding(false)
    }
  }

  return (
    <>
      <div className="drag flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
        <button onDoubleClick={() => void rename()} title={readOnly ? undefined : 'Double-click to rename'} className="max-w-[45%] shrink-0 truncate text-[14px] font-semibold">
          {session.title}
        </button>
        <span className="flex min-w-0 items-center gap-1 truncate text-[12px] text-faint" title={session.folder}>
          <FolderGit2 size={13} className="shrink-0" />
          <span className="truncate">{session.folder}</span>
          {isolation && <span className="shrink-0">· {isolation === 'worktree' ? 'a worktree per lane' : isolation === 'copy' ? 'a copy per lane' : 'shared folder'}</span>}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={onCompare} disabled={session.lanes.length === 0}>
            <GitCompareArrows size={14} /> Compare changes
          </Button>
          {!readOnly && (
            <Menu
              trigger={(toggle) => (
                <Button size="sm" variant="ghost" onClick={toggle} disabled={adding || session.lanes.length >= 5}>
                  {adding ? <Spinner /> : <Plus size={14} />} Add lane
                </Button>
              )}
            >
              {(close) => (
                <>
                  <MenuItem
                    icon={<Plus size={13} />}
                    hint="All that the hosted APIs have"
                    onClick={() => {
                      close()
                      setPicking(true)
                    }}
                  >
                    More models…
                  </MenuItem>
                  {(settings?.profiles ?? []).map((profile) => (
                    <MenuItem
                      key={profile.id}
                      hint={profile.engine === 'claude-agent-sdk' ? 'Claude Code harness' : 'CTB loop'}
                      onClick={() => {
                        close()
                        void addLane(profile)
                      }}
                    >
                      {profile.label}
                    </MenuItem>
                  ))}
                </>
              )}
            </Menu>
          )}
        </div>
      </div>
      {picking && <ModelPicker isPicked={() => false} onPick={(profile) => void addLane(profile)} onClose={() => setPicking(false)} />}
    </>
  )
}

/** In place of the composer when the session is a recording. */
function RecordingNote({ session }: { session: SessionSnapshot }) {
  const when = new Date(session.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  const builds = new Set(session.lanes.flatMap((lane) => lane.items.flatMap((item) => (item.kind === 'user' && item.build ? [buildLabel(item.build)] : []))))
  return (
    <div className="shrink-0 border-t border-line px-6 py-3 text-[12.5px] leading-relaxed text-muted">
      Recorded {when}
      {builds.size > 0 && ` by CTB Code ${[...builds].join(' and ')},`} and shown here read-only. Open a tool call to see what went back to the model, and a lane’s inspector (the microscope) for its
      trace, context window and changes.
    </div>
  )
}

function Composer({ session }: { session: SessionSnapshot }) {
  const targets = useStore((s) => s.targets)
  const toggleTarget = useStore((s) => s.toggleTarget)
  const setError = useStore((s) => s.setError)
  const [text, setText] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)

  const chosen = session.lanes.filter((lane) => targets.length === 0 || targets.includes(lane.id))
  const idle = chosen.filter((lane) => !isBusy(lane.status))
  const busy = chosen.filter((lane) => isBusy(lane.status))
  const modes = new Set(chosen.map((lane) => lane.permissionMode))
  const mode = modes.size === 1 ? [...modes][0] : ''

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [text])

  const send = async () => {
    const message = text.trim()
    if (!message || idle.length === 0) return
    try {
      if (message === '/compact') {
        for (const lane of idle) await window.ctb.compact(session.id, lane.id)
      } else {
        await window.ctb.sendPrompt(
          session.id,
          idle.map((lane) => lane.id),
          message
        )
      }
      setText('')
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  const stop = () => busy.forEach((lane) => void window.ctb.interrupt(session.id, lane.id))

  const setMode = (next: PermissionMode) => chosen.forEach((lane) => void window.ctb.setPermissionMode(session.id, lane.id, next))

  return (
    <div className="shrink-0 px-4 pt-2 pb-4">
      <div className="rounded-2xl border border-line-strong bg-panel shadow-sm focus-within:border-accent/60">
        <textarea
          ref={area}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
          rows={1}
          placeholder={chosen.length > 1 ? `Ask ${chosen.length} agents at once…` : 'Ask the agent…'}
          className="block max-h-[220px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[14px] leading-relaxed outline-none placeholder:text-faint"
        />
        <div className="flex items-center gap-2 px-2.5 pb-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {session.lanes.map((lane, i) => {
              const on = targets.length === 0 || targets.includes(lane.id)
              return (
                <button
                  key={lane.id}
                  onClick={() => toggleTarget(lane.id)}
                  title={on ? 'This lane receives the message (click to leave it out)' : 'Left out (click to include)'}
                  className={clsx(
                    'flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11.5px] transition-colors',
                    on ? 'border-line-strong bg-subtle text-ink' : 'border-dashed border-line text-faint line-through'
                  )}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: on ? LANE_COLORS[i % LANE_COLORS.length] : 'var(--c-faint)' }} />
                  <span className="max-w-40 truncate">{lane.profile.label}</span>
                </button>
              )
            })}
          </div>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as PermissionMode)}
            title="Permission mode for the selected lanes"
            className="h-7 shrink-0 rounded-lg border border-line bg-panel px-1.5 text-[12px] text-muted"
          >
            {mode === '' && <option value="">Mixed modes</option>}
            {PERMISSION_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          {busy.length > 0 && (
            <IconButton title={`Stop ${busy.length} working lane(s)`} onClick={stop} className="h-8 w-8 rounded-full border border-line text-ink">
              <Square size={12} fill="currentColor" />
            </IconButton>
          )}
          <button
            onClick={() => void send()}
            disabled={!text.trim() || idle.length === 0}
            title={idle.length === 0 ? 'All selected lanes are working' : `Send to ${idle.length} lane(s)`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover disabled:opacity-35"
          >
            <ArrowUp size={16} strokeWidth={2.5} />
          </button>
        </div>
      </div>
      <div className="mt-1.5 px-2 text-[11.5px] text-faint">
        Enter sends to {idle.length} idle lane{idle.length === 1 ? '' : 's'}
        {busy.length ? ` (${busy.length} still working)` : ''} · Shift+Enter for a new line · /compact summarizes the conversation
      </div>
    </div>
  )
}

function CompareDialog({ session, onClose }: { session: SessionSnapshot; onClose: () => void }) {
  const [diffs, setDiffs] = useState<LaneDiff[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    setDiffs(null)
    Promise.all(session.lanes.map((lane) => window.ctb.diff(session.id, lane.id)))
      .then(setDiffs)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  useEffect(load, [session.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal
      width="max-w-[min(1400px,96vw)]"
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          What each lane changed
          <IconButton title="Refresh" onClick={load}>
            <RefreshCw size={13} />
          </IconButton>
        </span>
      }
    >
      {error && <div className="p-4 text-bad">{error}</div>}
      {!diffs && !error && (
        <div className="flex items-center gap-2 p-6 text-muted">
          <Spinner /> Collecting diffs…
        </div>
      )}
      {diffs && (
        <div className="grid gap-4 p-4" style={{ gridTemplateColumns: `repeat(${diffs.length}, minmax(320px, 1fr))` }}>
          {diffs.map((diff, i) => (
            <div key={diff.laneId} className="min-w-0">
              <div className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: LANE_COLORS[i % LANE_COLORS.length] }} />
                {diff.label}
              </div>
              <pre className="mb-2 overflow-x-auto rounded-lg bg-subtle p-2 font-mono text-[11.5px] text-muted">{diff.stat.trim() || 'No changes.'}</pre>
              <DiffView patch={diff.patch} className="max-h-[60vh] overflow-y-auto" />
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
