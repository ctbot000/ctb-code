import type { AppInfo, CtbApi } from '@shared/api'
import type { SessionSnapshot, SessionSummary } from '@shared/types'

// A recorded session: what the app shows for a session, plus each lane's
// diff, saved as one JSON file (scripts/export-session.mjs writes it, with
// personal details taken out). The session viewer (viewer.tsx) shows it with
// the app's own components, through a window.ctb that serves the recording
// instead of talking to the main process.

export const PROJECT_URL = 'https://github.com/ctbot000/ctb-code'

export interface Recording {
  version: 1
  session: SessionSnapshot
  /** Each lane's changes, by lane id, as the Changes tab shows them. */
  diffs: Record<string, { stat: string; patch: string }>
  /** The app that recorded it, and the setting that bounded each turn. */
  app?: { version?: string; maxStepsPerTurn?: number }
}

/** A window.ctb that serves `recording`; links go to `openLink` (a new browser tab, on the web). */
export function recordingApi(recording: Recording, openLink: (url: string) => void): CtbApi {
  const { session } = recording
  const readOnly = (): Promise<never> => Promise.reject(new Error('This is a recorded session: it can be read, not run.'))
  const summary: SessionSummary = {
    id: session.id,
    title: session.title,
    folder: session.folder,
    updatedAt: session.updatedAt,
    lanes: session.lanes.map((lane) => ({ id: lane.id, label: lane.profile.label, status: lane.status }))
  }
  const info: AppInfo = { version: recording.app?.version ?? '', build: null, platform: 'web', workspacesRoot: '', electron: '', node: '', claudeCodeVersion: '' }

  return {
    appInfo: async () => info,
    newerCode: async () => null,
    getSettings: async () => ({
      profiles: session.lanes.map((lane) => lane.profile),
      ollamaUrl: '',
      servers: [],
      claudeCodeUserSettings: false,
      maxStepsPerTurn: recording.app?.maxStepsPerTurn ?? 40,
      lanesTakeTurns: false
    }),
    setSettings: readOnly,
    resetProfiles: readOnly,
    providerStatus: async () => ({ statuses: [], ollamaModels: [], servers: [], troubled: [] }),
    hostModels: async () => [],
    pickFolder: async () => null,
    folderInfo: readOnly,
    listSessions: async () => [summary],
    createSession: readOnly,
    openSession: async (id) => {
      if (id !== session.id) throw new Error(`No session ${id} in this recording.`)
      return session
    },
    deleteSession: readOnly,
    renameSession: readOnly,
    addLane: readOnly,
    removeLane: readOnly,
    sendPrompt: readOnly,
    interrupt: readOnly,
    respond: readOnly,
    setPermissionMode: readOnly,
    setStepMode: readOnly,
    step: readOnly,
    compact: readOnly,
    diff: async (_sessionId, laneId) => {
      const lane = session.lanes.find((l) => l.id === laneId)
      const diff = recording.diffs[laneId] ?? { stat: '', patch: '' }
      return { laneId, label: lane?.profile.label ?? '', workdir: lane?.workdir ?? '', ...diff }
    },
    revealLane: readOnly,
    openExternal: async (url) => openLink(url),
    onLaneEvents: () => () => {},
    onSessionsChanged: () => () => {}
  }
}
