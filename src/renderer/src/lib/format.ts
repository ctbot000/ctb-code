import { roughly } from '@shared/duration'
import type { BuildInfo, LaneStatus } from '@shared/types'

export { formatCost, formatTokens } from '@shared/models'

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
  if (ms >= 3600_000) return roughly(ms)
  const minutes = Math.floor(ms / 60_000)
  return `${minutes} min ${Math.round((ms % 60_000) / 1000)} s`
}

export function timeAgo(at: number): string {
  const s = Math.round((Date.now() - at) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return new Date(at).toLocaleDateString()
}

export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** "6f8e8e3 of Dec 16, 2026, 1:39 AM": the code an app runs, by its commit. */
export function buildLabel(build: BuildInfo): string {
  const when = new Date(build.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  return `${build.commit} of ${when}${build.changed ? ', plus uncommitted changes' : ''}`
}

export function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

export const STATUS_LABEL: Record<LaneStatus, string> = {
  idle: 'Idle',
  starting: 'Starting',
  waiting: 'Waiting its turn',
  away: 'Waiting for its server',
  requesting: 'Waiting for the model',
  streaming: 'Writing',
  running_tool: 'Running a tool',
  awaiting_permission: 'Needs your approval',
  paused: 'Paused (step mode)',
  compacting: 'Compacting',
  error: 'Error'
}

export function isBusy(status: LaneStatus): boolean {
  return status !== 'idle' && status !== 'error'
}

/** Tailwind classes for a status dot. */
export function statusDot(status: LaneStatus): string {
  switch (status) {
    case 'idle':
    case 'waiting':
      return 'bg-faint/50'
    case 'error':
      return 'bg-bad'
    case 'away':
    case 'awaiting_permission':
    case 'paused':
      return 'bg-warn pulse'
    default:
      return 'bg-ok pulse'
  }
}
