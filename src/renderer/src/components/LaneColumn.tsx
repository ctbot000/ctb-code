import clsx from 'clsx'
import { Ellipsis, Eye, FolderOpen, Footprints, GitBranch, Layers, Microscope, Square, StepForward, Trash } from 'lucide-react'
import { PERMISSION_MODES, type LaneSnapshot, type PermissionMode } from '@shared/types'
import { formatCost, formatTokens, isBusy, STATUS_LABEL, statusDot } from '../lib/format'
import { useStore } from '../state/store'
import { EngineBadge } from './NewSession'
import { Transcript } from './Transcript'
import { Button, IconButton, Menu, MenuItem } from './ui'

// One lane: its model and engine, live meters, controls, and transcript.

export function LaneColumn({ sessionId, lane, color, onRemove }: { sessionId: string; lane: LaneSnapshot; color: string; onRemove: () => void }) {
  const inspector = useStore((s) => s.inspector)
  const openInspector = useStore((s) => s.openInspector)
  const closeInspector = useStore((s) => s.closeInspector)
  const setError = useStore((s) => s.setError)
  const readOnly = useStore((s) => s.readOnly)
  const busy = isBusy(lane.status)
  const inspecting = inspector?.laneId === lane.id
  const { meters } = lane
  const fill = meters.contextWindow ? Math.min(1, meters.contextUsed / meters.contextWindow) : 0

  const call = (promise: Promise<unknown>) => promise.catch((error: unknown) => setError(error instanceof Error ? error.message : String(error)))

  return (
    <div className={clsx('flex min-h-0 min-w-[360px] flex-1 flex-col border-r border-line last:border-r-0', inspecting && 'bg-subtle/40')}>
      <header className="shrink-0 border-b border-line px-3.5 pt-2.5 pb-2">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
          <span className="truncate text-[13.5px] font-semibold" title={lane.profile.description}>
            {lane.profile.label}
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {busy && !readOnly && (
              <IconButton title="Stop this lane" onClick={() => call(window.ctb.interrupt(sessionId, lane.id))} className="text-bad">
                <Square size={13} fill="currentColor" />
              </IconButton>
            )}
            {!readOnly && (
              <IconButton
                title={lane.stepMode ? 'Step mode on: the agent pauses before each request and tool call' : 'Step mode: pause before each request and tool call'}
                active={lane.stepMode}
                onClick={() => call(window.ctb.setStepMode(sessionId, lane.id, !lane.stepMode))}
              >
                <Footprints size={14} />
              </IconButton>
            )}
            <IconButton title="Inspector: see inside this agent" active={inspecting} onClick={() => (inspecting ? closeInspector() : openInspector(lane.id))}>
              <Microscope size={14} />
            </IconButton>
            <Menu
              trigger={(toggle) => (
                <IconButton title="More" onClick={toggle}>
                  <Ellipsis size={15} />
                </IconButton>
              )}
            >
              {(close) => (
                <>
                  {!readOnly && (
                    <MenuItem
                      icon={<Layers size={14} />}
                      hint="Replace the conversation with a summary to free context"
                      onClick={() => {
                        close()
                        void call(window.ctb.compact(sessionId, lane.id))
                      }}
                    >
                      Compact conversation
                    </MenuItem>
                  )}
                  <MenuItem
                    icon={<Eye size={14} />}
                    hint="What this lane changed in its workspace"
                    onClick={() => {
                      close()
                      openInspector(lane.id, 'changes')
                    }}
                  >
                    Show changes
                  </MenuItem>
                  {!readOnly && (
                    <>
                      <MenuItem
                        icon={<FolderOpen size={14} />}
                        hint={lane.workdir}
                        onClick={() => {
                          close()
                          void call(window.ctb.revealLane(sessionId, lane.id))
                        }}
                      >
                        Open workspace folder
                      </MenuItem>
                      <MenuItem
                        icon={<Trash size={14} />}
                        danger
                        onClick={() => {
                          close()
                          onRemove()
                        }}
                      >
                        Remove lane
                      </MenuItem>
                    </>
                  )}
                </>
              )}
            </Menu>
          </div>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <EngineBadge profile={lane.profile} />
          <span className="truncate font-mono text-[11px] text-faint">{lane.profile.model}</span>
          {lane.branch && lane.isolation !== 'shared' && (
            <span className="flex items-center gap-0.5 truncate text-[11px] text-faint" title={lane.workdir}>
              <GitBranch size={11} /> {lane.branch}
            </span>
          )}
        </div>

        <div className="mt-2 flex items-center gap-2 text-[11.5px] text-muted">
          <span className={clsx('h-2 w-2 shrink-0 rounded-full', statusDot(lane.status))} />
          <span className="truncate" title={lane.statusDetail}>
            {STATUS_LABEL[lane.status]}
            {lane.statusDetail && lane.status !== 'idle' ? ` · ${lane.statusDetail}` : ''}
          </span>
          <select
            value={lane.permissionMode}
            onChange={(e) => void call(window.ctb.setPermissionMode(sessionId, lane.id, e.target.value as PermissionMode))}
            disabled={readOnly}
            title="Permission mode for this lane"
            className="ml-auto h-6 shrink-0 rounded-md border border-line bg-panel px-1 text-[11.5px] text-ink"
          >
            {PERMISSION_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={() => openInspector(lane.id, 'context')}
          className="group mt-2 block w-full text-left"
          title="How full the model's context window is: everything it is sent with each request"
        >
          <div className="h-1.5 overflow-hidden rounded-full bg-hover">
            <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(fill * 100, fill > 0 ? 1.5 : 0)}%`, background: fill > 0.85 ? 'var(--c-bad)' : color }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-faint group-hover:text-muted">
            <span>
              context {formatTokens(meters.contextUsed)} / {formatTokens(meters.contextWindow)}
            </span>
            <span>
              {meters.requests} req · {formatTokens(meters.totals.inputTokens + meters.totals.cacheReadTokens + meters.totals.cacheWriteTokens)} in ·{' '}
              {formatTokens(meters.totals.outputTokens)} out · {formatCost(meters.costUsd)}
            </span>
          </div>
        </button>
      </header>

      <Transcript items={lane.items} sessionId={sessionId} laneId={lane.id} color={color} workdir={lane.workdir} />

      {lane.pending && (
        <div className="shrink-0 border-t border-warn/40 bg-warn-soft/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-[12.5px]">
            <Footprints size={14} className="shrink-0 text-warn" />
            <span className="min-w-0 flex-1">
              <span className="font-medium">Paused:</span> {lane.pending.title}
            </span>
          </div>
          <div className="mt-2 flex gap-1.5">
            <Button size="sm" variant="primary" onClick={() => void call(window.ctb.step(sessionId, lane.id, lane.pending!.gateId))}>
              <StepForward size={13} /> Step
            </Button>
            <Button size="sm" onClick={() => openInspector(lane.id, 'loop')}>
              <Microscope size={13} /> See what it will send
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void call(window.ctb.setStepMode(sessionId, lane.id, false))}>
              Run freely
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
