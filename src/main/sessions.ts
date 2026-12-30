import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type {
  BuildInfo,
  LaneDiff,
  LaneEvent,
  LaneSnapshot,
  ModelProfile,
  NewSessionRequest,
  PermissionMode,
  PermissionResponse,
  SessionSnapshot,
  SessionSummary,
  TranscriptItem
} from '@shared/types'
import { emptyUsage } from '@shared/models'
import { coalesce } from '@shared/reduce'
import { withStepMarkers } from './agent/steps'
import { BuiltinEngine } from './engines/builtin'
import { ClaudeAgentEngine } from './engines/claude-agent-sdk'
import type { Engine } from './engines/types'
import { Lane } from './lane'
import { ModelQueue } from './model-queue'
import { ownModel } from './providers/local-server'
import { sharedWindow, wantedWindow } from './providers/ollama-window'
import type { SettingsStore } from './settings'
import { appendTraceLog, readTraceLog, savedTrace, traceLogPath, type TraceLine } from './trace-log'
import { createWorkdir, removeWorkdir, workdirDiff, type Workdir } from './workspace'

// Sessions: a folder, a few lanes side by side, and everything they did.
// Each session is saved as a JSON file, with its trace in a log beside it
// (trace-log.ts). Live changes reach the renderer as batched lane events
// (about 30 batches a second at most).

interface SavedLane {
  /** Its trace is empty: the entries are in the trace log. (Files saved before the log kept the newest 200 here.) */
  snapshot: LaneSnapshot
  workdir: Workdir
  engineState: unknown
}

interface SavedSession {
  version: 1
  id: string
  title: string
  folder: string
  createdAt: number
  updatedAt: number
  lanes: SavedLane[]
}

interface LiveSession {
  meta: Omit<SavedSession, 'lanes' | 'version'>
  /**
   * `logged`: how many of the lane's trace entries are in the trace log already.
   * `window`, `maxSteps`: the context window and the limit of requests per message its engine was started with, once it has been.
   */
  lanes: Map<string, { lane: Lane; workdir: Workdir; logged: number; window?: number; maxSteps?: number }>
  order: string[]
}

export class SessionManager {
  private readonly live = new Map<string, LiveSession>()
  private readonly index = new Map<string, SessionSummary>()
  private outbox: LaneEvent[] = []
  private flushTimer: NodeJS.Timeout | null = null
  private readonly dirty = new Set<string>()
  /** Lanes on one local model take turns, whichever session they are in. */
  private readonly turns = new ModelQueue()
  private saveTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly dir: string,
    private readonly settings: SettingsStore,
    private readonly send: (channel: string, payload: unknown) => void,
    private readonly build?: { info: BuildInfo; isBehind(): Promise<boolean> }
  ) {
    mkdirSync(dir, { recursive: true })
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue
      try {
        const saved = JSON.parse(readFileSync(join(dir, file), 'utf8')) as SavedSession
        this.index.set(saved.id, summaryOf(saved.id, saved.title, saved.folder, saved.updatedAt, saved.lanes.map((l) => l.snapshot)))
      } catch {
        /* unreadable file: skip */
      }
    }
  }

  list(): SessionSummary[] {
    return [...this.index.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }

  // ── lifecycle ──────────────────────────────────────────────────────────────

  async create(request: NewSessionRequest): Promise<SessionSnapshot> {
    const id = randomUUID()
    const now = Date.now()
    const session: LiveSession = {
      meta: { id, title: request.title?.trim() || basename(request.folder), folder: request.folder, createdAt: now, updatedAt: now },
      lanes: new Map(),
      order: []
    }
    this.live.set(id, session)
    try {
      for (const profileId of request.profileIds) await this.addLaneTo(session, profileId, request.isolation, request.permissionMode)
    } catch (error) {
      await this.delete(id)
      throw error
    }
    this.markDirty(id)
    this.refreshIndex(session)
    return this.snapshotOf(session)
  }

  open(id: string): SessionSnapshot {
    return this.snapshotOf(this.load(id))
  }

  private load(id: string): LiveSession {
    const existing = this.live.get(id)
    if (existing) return existing
    const file = join(this.dir, `${id}.json`)
    if (!existsSync(file)) throw new Error(`No session ${id}`)
    const saved = JSON.parse(readFileSync(file, 'utf8')) as SavedSession
    const log = readTraceLog(traceLogPath(file))
    const session: LiveSession = {
      meta: { id: saved.id, title: saved.title, folder: saved.folder, createdAt: saved.createdAt, updatedAt: saved.updatedAt },
      lanes: new Map(),
      order: []
    }
    for (const savedLane of saved.lanes) {
      const trace = savedTrace(log, savedLane.snapshot)
      const snapshot = restore(withStepMarkers({ ...savedLane.snapshot, trace }, savedLane.engineState))
      const lane = this.makeLane(session, snapshot, savedLane.engineState, savedLane.workdir)
      // Entries an older file kept itself go into the log at the next save.
      session.lanes.set(lane.laneId, { lane, workdir: savedLane.workdir, logged: log.has(lane.laneId) ? trace.length : 0 })
      session.order.push(lane.laneId)
    }
    this.live.set(id, session)
    return session
  }

  async delete(id: string): Promise<string[]> {
    const notes: string[] = []
    let session = this.live.get(id)
    if (!session && existsSync(join(this.dir, `${id}.json`))) session = this.load(id)
    if (session) {
      for (const { lane, workdir } of session.lanes.values()) {
        await lane.dispose()
        const note = await removeWorkdir(workdir).catch((error: Error) => `Could not remove ${workdir.path}: ${error.message}`)
        if (note) notes.push(note)
      }
    }
    this.live.delete(id)
    this.index.delete(id)
    this.dirty.delete(id)
    rmSync(join(this.dir, `${id}.json`), { force: true })
    rmSync(traceLogPath(join(this.dir, `${id}.json`)), { force: true })
    this.send('sessions:changed', this.list())
    return notes
  }

  rename(id: string, title: string): void {
    const session = this.load(id)
    session.meta.title = title.trim() || session.meta.title
    this.markDirty(id)
    this.refreshIndex(session)
  }

  async addLane(sessionId: string, profileId: string): Promise<LaneSnapshot> {
    const session = this.load(sessionId)
    const first = session.lanes.values().next().value
    const isolation = first?.workdir.isolation ?? 'worktree'
    const mode = first?.lane.permissionMode ?? 'default'
    const lane = await this.addLaneTo(session, profileId, isolation, mode)
    this.markDirty(sessionId)
    this.refreshIndex(session)
    return lane.snapshot
  }

  async removeLane(sessionId: string, laneId: string): Promise<string | null> {
    const session = this.load(sessionId)
    const entry = session.lanes.get(laneId)
    if (!entry) return null
    await entry.lane.dispose()
    session.lanes.delete(laneId)
    session.order = session.order.filter((id) => id !== laneId)
    const note = await removeWorkdir(entry.workdir).catch(() => null)
    this.markDirty(sessionId)
    this.refreshIndex(session)
    return note
  }

  private async addLaneTo(session: LiveSession, profileId: string, isolation: Workdir['isolation'], mode: PermissionMode): Promise<Lane> {
    const profile = this.settings.profile(profileId)
    if (!profile) throw new Error(`Unknown model profile ${profileId}`)
    const laneId = randomUUID()
    const workdir = await createWorkdir({ folder: session.meta.folder, isolation, sessionId: session.meta.id, laneId, label: profile.label })
    const snapshot: LaneSnapshot = {
      id: laneId,
      profile: structuredClone(profile),
      workdir: workdir.path,
      isolation: workdir.isolation,
      branch: workdir.branch,
      status: 'idle',
      phase: 'idle',
      permissionMode: mode,
      stepMode: false,
      items: [],
      trace: [],
      meters: { contextUsed: 0, contextWindow: profile.contextWindow, totals: emptyUsage(), costUsd: 0, requests: 0 },
      pending: null,
      seq: 0
    }
    const lane = this.makeLane(session, snapshot, undefined, workdir)
    session.lanes.set(laneId, { lane, workdir, logged: 0 })
    session.order.push(laneId)
    lane.trace({
      kind: 'note',
      title: `Lane created: ${profile.label}`,
      summary: `${workdir.isolation === 'worktree' ? `git worktree on branch ${workdir.branch}` : workdir.isolation === 'copy' ? 'a copy of the folder (git baseline commit)' : 'the shared project folder'} · ${workdir.path}`,
      data: { profile, workdir }
    })
    return lane
  }

  private makeLane(session: LiveSession, snapshot: LaneSnapshot, engineState: unknown, workdir: Workdir): Lane {
    const sessionId = session.meta.id
    return new Lane(snapshot, engineState, {
      emit: (laneId, seq, body) => this.queue({ sessionId, laneId, seq, body }),
      changed: () => this.markDirty(sessionId),
      createEngine: (lane, signal) => this.createEngine(session, lane, workdir, signal),
      takeTurn: (lane, signal) => this.takeTurn(lane, signal),
      isOutdated: (lane) => this.isOutdated(session, lane),
      build: this.build
    })
  }

  /** Wait until no other lane is at work on the model this one uses, when that is one of your own. */
  private takeTurn(lane: Lane, signal: AbortSignal): Promise<() => void> | null {
    const { profile } = lane.snapshot
    const settings = this.settings.get()
    const model = settings.lanesTakeTurns ? ownModel(profile, settings) : null
    if (!model) return null
    let told = false
    return this.turns.enter(
      model,
      profile.label,
      (who) => {
        lane.setStatus('waiting', `after ${who}`)
        if (told) return
        told = true
        lane.notice(
          'info',
          `This lane takes its turn after ${who}. Both run on ${profile.model}, and side by side they would only slow each other down. ` +
            'It begins when that lane is done, or waits for you. To let them share the model instead, change that in Settings.'
        )
      },
      signal
    )
  }

  private async createEngine(session: LiveSession, lane: Lane, workdir: Workdir, signal: AbortSignal): Promise<Engine> {
    const settings = this.settings.get()
    const { profile } = lane.snapshot
    const contextWindow = this.windowFor(session, lane)
    const entry = session.lanes.get(lane.laneId)
    if (entry) {
      entry.window = contextWindow
      entry.maxSteps = settings.maxStepsPerTurn
    }
    if (contextWindow > wantedWindow(profile, settings) && contextWindow !== lane.snapshot.meters.contextWindow) {
      lane.notice('info', `This lane gets a window of ${contextWindow.toLocaleString('en-US')} tokens, as much as another lane on ${profile.model} needs. With two sizes, Ollama would load the model anew every time the lanes take turns.`)
    }
    if (profile.engine === 'claude-agent-sdk') return ClaudeAgentEngine.create(lane, profile, contextWindow, settings, workdir, lane.engineState, signal)
    return BuiltinEngine.create(lane, { ...profile, contextWindow }, settings, { path: workdir.path, isGitRepo: workdir.isGitRepo, branch: workdir.branch }, lane.engineState)
  }

  /**
   * The context window for a lane, now. Lanes on the same local model all get
   * the largest one that any of them asks for or already has. A lane that runs
   * with a smaller one finds out at its next message, and starts its engine anew.
   */
  private windowFor(session: LiveSession, lane: Lane): number {
    const others = [...session.lanes.values()].filter((entry) => entry.lane !== lane)
    return sharedWindow(
      lane.snapshot.profile,
      others.map(({ lane: { snapshot }, window = 0 }) => ({ ...snapshot.profile, contextWindow: Math.max(snapshot.profile.contextWindow, window) })),
      this.settings.get()
    )
  }

  /** Whether a lane would now get a larger window than its engine has, or another limit of requests. */
  private isOutdated(session: LiveSession, lane: Lane): boolean {
    const started = session.lanes.get(lane.laneId)
    return this.windowFor(session, lane) > (started?.window ?? Infinity) || started?.maxSteps !== this.settings.get().maxStepsPerTurn
  }

  // ── commands ───────────────────────────────────────────────────────────────

  private lane(sessionId: string, laneId: string): Lane {
    const lane = this.load(sessionId).lanes.get(laneId)?.lane
    if (!lane) throw new Error(`No lane ${laneId}`)
    return lane
  }

  /** Send one message to several lanes at once. They work side by side, or in this order where they share a local model. */
  sendPrompt(sessionId: string, laneIds: string[], text: string): void {
    const session = this.load(sessionId)
    session.meta.updatedAt = Date.now()
    if (session.meta.title === basename(session.meta.folder) && !session.lanes.values().next().value?.lane.snapshot.items.length) {
      session.meta.title = text.split('\n')[0]!.slice(0, 60)
    }
    for (const laneId of laneIds) void this.lane(sessionId, laneId).send(text)
    this.refreshIndex(session)
  }

  interrupt(sessionId: string, laneId: string): void {
    this.lane(sessionId, laneId).interrupt()
  }

  respond(sessionId: string, laneId: string, response: PermissionResponse): void {
    this.lane(sessionId, laneId).respond(response)
  }

  async setPermissionMode(sessionId: string, laneId: string, mode: PermissionMode): Promise<void> {
    await this.lane(sessionId, laneId).setPermissionMode(mode)
  }

  setStepMode(sessionId: string, laneId: string, on: boolean): void {
    this.lane(sessionId, laneId).setStepMode(on)
  }

  step(sessionId: string, laneId: string, gateId: string): void {
    this.lane(sessionId, laneId).step(gateId)
  }

  compact(sessionId: string, laneId: string): void {
    void this.lane(sessionId, laneId).compact()
  }

  async diff(sessionId: string, laneId: string): Promise<LaneDiff> {
    const session = this.load(sessionId)
    const entry = session.lanes.get(laneId)
    if (!entry) throw new Error(`No lane ${laneId}`)
    const { stat, patch } = await workdirDiff(entry.workdir)
    return { laneId, label: entry.lane.snapshot.profile.label, workdir: entry.workdir.path, stat, patch }
  }

  workdirOf(sessionId: string, laneId: string): string {
    const entry = this.load(sessionId).lanes.get(laneId)
    if (!entry) throw new Error(`No lane ${laneId}`)
    return entry.workdir.path
  }

  // ── events and saving ──────────────────────────────────────────────────────

  private queue(event: LaneEvent): void {
    this.outbox.push(event)
    if (event.body.type === 'status') {
      const session = this.live.get(event.sessionId)
      if (session) this.refreshIndex(session, false)
    }
    this.flushTimer ??= setTimeout(() => this.flush(), 33)
  }

  private flush(): void {
    this.flushTimer = null
    if (!this.outbox.length) return
    const batch = coalesce(this.outbox)
    this.outbox = []
    this.send('lane:events', batch)
  }

  private markDirty(sessionId: string): void {
    this.dirty.add(sessionId)
    this.saveTimer ??= setTimeout(() => this.saveDirty(), 1500)
  }

  private saveDirty(): void {
    this.saveTimer = null
    for (const id of this.dirty) {
      const session = this.live.get(id)
      if (session) this.save(session)
    }
    this.dirty.clear()
  }

  private save(session: LiveSession): void {
    const file = join(this.dir, `${session.meta.id}.json`)
    // The trace only grows: append the entries the log lacks.
    const lines: TraceLine[] = []
    const lanes = session.order.map((laneId) => session.lanes.get(laneId)!)
    for (const entry of lanes) {
      const trace = entry.lane.snapshot.trace
      for (let i = entry.logged; i < trace.length; i++) lines.push({ lane: entry.lane.laneId, entry: trace[i]! })
    }
    appendTraceLog(traceLogPath(file), lines)
    for (const entry of lanes) entry.logged = entry.lane.snapshot.trace.length

    const saved: SavedSession = {
      version: 1,
      ...session.meta,
      lanes: lanes.map(({ lane, workdir }) => ({ snapshot: { ...lane.snapshot, trace: [] }, workdir, engineState: lane.saveState() }))
    }
    // Write to a temporary file, then rename: a crash mid-write cannot leave half a file.
    writeFileSync(file + '.tmp', JSON.stringify(saved))
    renameSync(file + '.tmp', file)
  }

  /** Save everything now (on quit). */
  flushAll(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveDirty()
  }

  async disposeAll(): Promise<void> {
    for (const session of this.live.values()) {
      for (const { lane } of session.lanes.values()) await lane.dispose().catch(() => undefined)
    }
  }

  private refreshIndex(session: LiveSession, notify = true): void {
    const lanes = session.order.map((id) => session.lanes.get(id)!.lane.snapshot)
    const before = JSON.stringify(this.index.get(session.meta.id)?.lanes)
    const summary = summaryOf(session.meta.id, session.meta.title, session.meta.folder, session.meta.updatedAt, lanes)
    this.index.set(session.meta.id, summary)
    if (notify || JSON.stringify(summary.lanes) !== before) this.send('sessions:changed', this.list())
  }

  private snapshotOf(session: LiveSession): SessionSnapshot {
    return { ...session.meta, lanes: session.order.map((id) => session.lanes.get(id)!.lane.snapshot) }
  }
}

function summaryOf(id: string, title: string, folder: string, updatedAt: number, lanes: LaneSnapshot[]): SessionSummary {
  return { id, title, folder, updatedAt, lanes: lanes.map((l) => ({ id: l.id, label: l.profile.label, status: l.status })) }
}

/** A lane saved mid-turn (the app quit or crashed) comes back idle, its open calls interrupted. */
function restore(snapshot: LaneSnapshot): LaneSnapshot {
  const items = snapshot.items.map((item): TranscriptItem => {
    if (item.kind === 'tool' && ['streaming', 'pending', 'running', 'awaiting_permission'].includes(item.status)) {
      return { ...item, status: 'interrupted', permission: undefined, inputPreview: undefined }
    }
    if ((item.kind === 'assistant' || item.kind === 'thinking') && item.streaming) return { ...item, streaming: false }
    return item
  })
  return { ...snapshot, items, status: 'idle', statusDetail: undefined, phase: 'idle', pending: null, stepMode: false }
}

