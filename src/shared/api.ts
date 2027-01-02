import type { HostOffer } from './host-models'
import type {
  AppSettings,
  BuildInfo,
  FolderInfo,
  LaneDiff,
  LaneEvent,
  LaneSnapshot,
  NewSessionRequest,
  PermissionMode,
  PermissionResponse,
  ProviderStatus,
  ServerStatus,
  SessionSnapshot,
  SessionSummary
} from './types'

// The bridge between the UI and the main process. The preload script exposes
// exactly these functions as `window.ctb`; the page can do nothing else with
// Node.js or the file system (context isolation and the sandbox see to that).

export interface AppInfo {
  version: string
  /** Null when it was built outside git. */
  build: BuildInfo | null
  platform: string
  workspacesRoot: string
  electron: string
  node: string
  claudeCodeVersion: string
}

/** What can be reached right now. */
export interface Connections {
  statuses: ProviderStatus[]
  ollamaModels: string[]
  /** One for each server in Settings. */
  servers: ServerStatus[]
  /** The profiles whose model OpenRouter or Kilo has trouble with now. */
  troubled: string[]
}

export interface CtbApi {
  appInfo(): Promise<AppInfo>
  /** What to tell the user when the app's folder has newer code than the app that runs. */
  newerCode(): Promise<string | null>
  getSettings(): Promise<AppSettings>
  setSettings(settings: AppSettings): Promise<AppSettings>
  resetProfiles(): Promise<AppSettings>
  /**
   * Asks everything that profiles run on, but none of your servers whose answer
   * is `known`. The profiles for your servers follow what they say, so the
   * settings may be others afterwards.
   */
  providerStatus(known?: ServerStatus[]): Promise<Connections>
  /** What models the hosted APIs have, as their lists said within the last hour, or `again` say now. */
  hostModels(again?: boolean): Promise<HostOffer[]>

  pickFolder(): Promise<FolderInfo | null>
  folderInfo(path: string): Promise<FolderInfo>

  listSessions(): Promise<SessionSummary[]>
  createSession(request: NewSessionRequest): Promise<SessionSnapshot>
  openSession(id: string): Promise<SessionSnapshot>
  deleteSession(id: string): Promise<string[]>
  renameSession(id: string, title: string): Promise<void>

  addLane(sessionId: string, profileId: string): Promise<LaneSnapshot>
  removeLane(sessionId: string, laneId: string): Promise<string | null>
  sendPrompt(sessionId: string, laneIds: string[], text: string): Promise<void>
  interrupt(sessionId: string, laneId: string): Promise<void>
  respond(sessionId: string, laneId: string, response: PermissionResponse): Promise<void>
  setPermissionMode(sessionId: string, laneId: string, mode: PermissionMode): Promise<void>
  setStepMode(sessionId: string, laneId: string, on: boolean): Promise<void>
  step(sessionId: string, laneId: string, gateId: string): Promise<void>
  compact(sessionId: string, laneId: string): Promise<void>
  diff(sessionId: string, laneId: string): Promise<LaneDiff>
  revealLane(sessionId: string, laneId: string): Promise<void>
  openExternal(url: string): Promise<void>

  onLaneEvents(listener: (events: LaneEvent[]) => void): () => void
  onSessionsChanged(listener: (sessions: SessionSummary[]) => void): () => void
}

/** Method name → IPC channel. Events are not in this map. */
export const CHANNELS = {
  appInfo: 'app:info',
  newerCode: 'app:newer-code',
  getSettings: 'settings:get',
  setSettings: 'settings:set',
  resetProfiles: 'settings:reset-profiles',
  providerStatus: 'settings:status',
  hostModels: 'models:hosted',
  pickFolder: 'folder:pick',
  folderInfo: 'folder:info',
  listSessions: 'sessions:list',
  createSession: 'session:create',
  openSession: 'session:open',
  deleteSession: 'session:delete',
  renameSession: 'session:rename',
  addLane: 'lane:add',
  removeLane: 'lane:remove',
  sendPrompt: 'prompt:send',
  interrupt: 'lane:interrupt',
  respond: 'lane:respond',
  setPermissionMode: 'lane:mode',
  setStepMode: 'lane:step-mode',
  step: 'lane:step',
  compact: 'lane:compact',
  diff: 'lane:diff',
  revealLane: 'lane:reveal',
  openExternal: 'shell:open-external'
} as const satisfies Record<Exclude<keyof CtbApi, 'onLaneEvents' | 'onSessionsChanged'>, string>
