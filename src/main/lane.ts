import { randomUUID } from 'node:crypto'
import type {
  BuildInfo,
  LaneEventBody,
  LaneSnapshot,
  LaneStatus,
  LoopPhase,
  PendingGate,
  PermissionMode,
  PermissionPrompt,
  PermissionResponse,
  TraceEntry,
  TranscriptItem,
  Usage
} from '@shared/types'
import { addUsage } from '@shared/models'
import { applyLaneEvent } from '@shared/reduce'
import { restartNotice } from './build'
import type { Engine, LaneHost } from './engines/types'
import { ProviderError } from './providers/types'

// A lane is one agent in a session: a model, an engine, a working directory
// and everything it has done. The lane owns the state the UI shows; engines
// change it only through the LaneHost methods below, and every change becomes
// a numbered event that is applied here and sent to the renderer.

export interface LaneDeps {
  emit(laneId: string, seq: number, body: LaneEventBody): void
  /** Something worth saving changed. */
  changed(): void
  /** `signal`: the lane was interrupted, and need not wait for its server any longer. */
  createEngine(lane: Lane, signal: AbortSignal): Promise<Engine>
  /**
   * Waits until the local model this lane runs on is free, and resolves with
   * what gives it back. Null for a lane that has its model to itself.
   */
  takeTurn?(lane: Lane, signal: AbortSignal): Promise<() => void> | null
  /** Whether the engine was started with something that has changed since. It is then started anew, with what it has saved. */
  isOutdated?(lane: Lane): boolean
  /** The code this app runs, when known, and whether its folder has newer code. */
  build?: { info: BuildInfo; isBehind(): Promise<boolean> }
}

const abortError = () => new DOMException('Interrupted', 'AbortError')

export class Lane implements LaneHost {
  private engine: Engine | null = null
  private abort: AbortController | null = null
  private readonly permissions = new Map<string, { itemId: string | null; resolve(response: PermissionResponse): void }>()
  private gateWaiter: { gateId: string; resolve(): void; reject(error: Error): void } | null = null
  /** The pauses of step mode asked for so far, one after another. */
  private pauses: Promise<unknown> = Promise.resolve()
  private traceSeq: number
  private saidBehind = false
  /** What the engine is at, and the server that it waits for, if any. */
  private doing: { status: LaneStatus; detail?: string }
  private awayServer: string | null = null
  /** Gives the local model back, for the next lane in line; null when this lane does not have it. */
  private giveBack: (() => void) | null = null
  busy = false

  constructor(
    public snapshot: LaneSnapshot,
    /** What the engine saved last time, to continue the conversation. */
    public engineState: unknown,
    private readonly deps: LaneDeps
  ) {
    this.traceSeq = snapshot.trace.at(-1)?.seq ?? 0
    this.doing = { status: snapshot.status, detail: snapshot.statusDetail }
  }

  get laneId(): string {
    return this.snapshot.id
  }
  get permissionMode(): PermissionMode {
    return this.snapshot.permissionMode
  }
  get stepMode(): boolean {
    return this.snapshot.stepMode
  }

  private emit(body: LaneEventBody): void {
    const seq = this.snapshot.seq + 1
    this.snapshot = applyLaneEvent(this.snapshot, body, seq)
    this.deps.emit(this.snapshot.id, seq, body)
    this.deps.changed()
  }

  // ── LaneHost ───────────────────────────────────────────────────────────────

  newId(): string {
    return randomUUID()
  }
  addItem(item: TranscriptItem): void {
    this.emit({ type: 'item_add', item })
  }
  patchItem(id: string, patch: Partial<TranscriptItem>): void {
    this.emit({ type: 'item_patch', id, patch })
  }
  appendText(id: string, field: 'text' | 'inputPreview', text: string): void {
    if (text) this.emit({ type: 'item_append', id, field, text })
  }
  notice(level: 'info' | 'warn' | 'error', text: string): void {
    this.addItem({ kind: 'notice', id: this.newId(), level, text })
  }
  setStatus(status: LaneStatus, detail?: string): void {
    this.doing = { status, detail }
    this.showStatus()
  }
  setAway(server: string | null): void {
    this.awayServer = server
    this.showStatus()
  }
  private showStatus(): void {
    const { status, detail } = this.awayServer === null ? this.doing : { status: 'away' as const, detail: this.awayServer }
    if (status === this.snapshot.status && detail === this.snapshot.statusDetail) return
    this.emit({ type: 'status', status, detail })
  }
  setPhase(phase: LoopPhase): void {
    if (phase !== this.snapshot.phase) this.emit({ type: 'phase', phase })
  }
  trace(entry: Omit<TraceEntry, 'id' | 'seq' | 'at'>): void {
    this.emit({ type: 'trace', entry: { ...entry, id: this.newId(), seq: ++this.traceSeq, at: Date.now(), data: shrink(entry.data) } })
  }
  addUsage(usage: Usage, contextUsed: number, costUsd: number): void {
    const m = this.snapshot.meters
    this.emit({
      type: 'meters',
      meters: { ...m, contextUsed, totals: addUsage(m.totals, usage), costUsd: m.costUsd + costUsd, requests: m.requests + 1 }
    })
  }
  setContextWindow(tokens: number): void {
    if (tokens > 0 && tokens !== this.snapshot.meters.contextWindow) this.emit({ type: 'meters', meters: { ...this.snapshot.meters, contextWindow: tokens } })
  }
  setContextUsed(tokens: number): void {
    if (tokens !== this.snapshot.meters.contextUsed) this.emit({ type: 'meters', meters: { ...this.snapshot.meters, contextUsed: tokens } })
  }

  askPermission(itemId: string | null, prompt: Omit<PermissionPrompt, 'requestId'>, signal?: AbortSignal): Promise<PermissionResponse> {
    this.letNextLaneIn()
    const requestId = this.newId()
    const full: PermissionPrompt = { ...prompt, requestId }
    if (itemId) this.patchItem(itemId, { permission: full, status: 'awaiting_permission' })
    this.setStatus('awaiting_permission', prompt.title)
    return new Promise((resolve) => {
      const finish = (response: PermissionResponse) => {
        if (!this.permissions.delete(requestId)) return
        if (itemId) this.patchItem(itemId, { permission: undefined, status: response.decision === 'deny' ? 'denied' : 'pending' })
        if (this.permissions.size === 0) this.setStatus('running_tool')
        resolve(response)
      }
      this.permissions.set(requestId, { itemId, resolve: finish })
      signal?.addEventListener('abort', () => finish({ requestId, decision: 'deny', message: 'Interrupted.' }), { once: true })
    })
  }

  gate(kind: PendingGate['kind'], title: string, data: unknown, signal?: AbortSignal): Promise<void> {
    // Reads that run side by side ask for their pause at the same moment, and
    // there is one Step button. So they take it in turns.
    const paused = this.pauses.then(() => this.pause(kind, title, data, signal))
    this.pauses = paused.catch(() => undefined)
    return paused
  }

  private async pause(kind: PendingGate['kind'], title: string, data: unknown, signal?: AbortSignal): Promise<void> {
    if (!this.snapshot.stepMode) return
    if (signal?.aborted || this.abort?.signal.aborted) throw abortError()
    this.letNextLaneIn()
    const gateId = this.newId()
    const previous = this.doing.status
    this.emit({ type: 'pending', pending: { gateId, kind, title, data: shrink(data) } })
    this.setStatus('paused', title)
    try {
      await new Promise<void>((resolve, reject) => {
        this.gateWaiter = { gateId, resolve, reject }
        signal?.addEventListener('abort', () => reject(abortError()), { once: true })
      })
    } finally {
      this.gateWaiter = null
      this.emit({ type: 'pending', pending: null })
      this.setStatus(previous === 'paused' ? 'requesting' : previous)
    }
  }

  // ── commands from the UI ───────────────────────────────────────────────────

  private async ensureEngine(signal: AbortSignal): Promise<Engine> {
    if (this.engine && this.deps.isOutdated?.(this)) {
      this.saveState()
      await this.engine.dispose()
      this.engine = null
    }
    this.engine ??= await this.deps.createEngine(this, signal)
    return this.engine
  }

  /** Say once that the folder this app was built from has moved on. */
  private async lookForNewerCode(): Promise<void> {
    const { build } = this.deps
    if (!build || this.saidBehind || !(await build.isBehind())) return
    this.saidBehind = true
    this.notice('warn', restartNotice(build.info))
  }

  /** With other lanes on the same local model, wait for this one's turn. */
  private async takeTurn(signal: AbortSignal): Promise<void> {
    this.giveBack = (await this.deps.takeTurn?.(this, signal)) ?? null
  }

  /** The engine, once the model is free and its server is there. `lost` says what does not happen if that is interrupted. */
  private async ready(signal: AbortSignal, lost: string): Promise<Engine> {
    try {
      // The place in line comes first: lanes sent to together then begin in
      // that order, and not in the one in which git answers them.
      await Promise.all([this.takeTurn(signal), this.lookForNewerCode()])
      return await this.ensureEngine(signal)
    } catch (error) {
      if (signal.aborted) this.notice('warn', `Interrupted while it was waiting. ${lost}`)
      throw error
    }
  }

  /** The next lane can have the local model: this one is done, or waits for you. */
  private letNextLaneIn(): void {
    this.giveBack?.()
    this.giveBack = null
  }

  async send(text: string): Promise<void> {
    if (this.busy) {
      this.notice('warn', 'This lane is still working. Wait for it, or interrupt it first.')
      return
    }
    this.busy = true
    const abort = new AbortController()
    this.abort = abort
    const build = this.deps.build
    this.addItem({ kind: 'user', id: this.newId(), text, at: Date.now(), ...(build ? { build: build.info } : {}) })
    try {
      this.setStatus('starting')
      const engine = await this.ready(abort.signal, 'The message was not sent.')
      const stats = await engine.send(text, abort.signal)
      if (stats) this.addItem({ kind: 'turn', id: this.newId(), stats })
    } catch (error) {
      this.reportError(error)
    } finally {
      this.finishWork()
    }
  }

  async compact(): Promise<void> {
    if (this.busy) return
    this.busy = true
    const abort = new AbortController()
    this.abort = abort
    try {
      const engine = await this.ready(abort.signal, 'The conversation was not summed up.')
      await engine.compact(abort.signal)
    } catch (error) {
      this.reportError(error)
    } finally {
      this.finishWork()
    }
  }

  private reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    if (this.abort?.signal.aborted) return
    const hint = error instanceof ProviderError && error.hint ? `\n${error.hint}` : ''
    this.notice('error', message + hint)
    this.trace({ kind: 'error', title: 'Lane error', summary: message, data: { message, stack: error instanceof Error ? error.stack : undefined } })
  }

  private finishWork(): void {
    this.letNextLaneIn()
    this.busy = false
    this.abort = null
    if (this.engine) this.engineState = this.engine.saveState()
    this.setStatus('idle')
    this.setPhase('idle')
    this.deps.changed()
  }

  interrupt(): void {
    this.abort?.abort()
    for (const [requestId, waiter] of this.permissions) waiter.resolve({ requestId, decision: 'deny', message: 'Interrupted.' })
    this.gateWaiter?.reject(abortError())
  }

  respond(response: PermissionResponse): void {
    this.permissions.get(response.requestId)?.resolve(response)
  }

  step(gateId: string): void {
    if (this.gateWaiter?.gateId === gateId) this.gateWaiter.resolve()
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    this.emit({ type: 'settings', permissionMode: mode, stepMode: this.snapshot.stepMode })
    await this.engine?.setPermissionMode(mode)
  }

  setStepMode(on: boolean): void {
    this.emit({ type: 'settings', permissionMode: this.snapshot.permissionMode, stepMode: on })
    if (!on) this.gateWaiter?.resolve()
  }

  /** The latest engine state, for saving. */
  saveState(): unknown {
    if (this.engine) this.engineState = this.engine.saveState()
    return this.engineState
  }

  async dispose(): Promise<void> {
    this.interrupt()
    this.letNextLaneIn()
    await this.engine?.dispose()
    this.engine = null
  }
}

/**
 * Keep inspector payloads a reasonable size: very long strings (a whole file,
 * a long conversation) are cut in the middle, structure is kept.
 */
export function shrink(value: unknown, maxString = 12_000, depth = 0): unknown {
  if (typeof value === 'string') {
    if (value.length <= maxString) return value
    const head = value.slice(0, Math.floor(maxString * 0.7))
    const tail = value.slice(-Math.floor(maxString * 0.2))
    return `${head}\n… [${value.length - head.length - tail.length} characters not shown] …\n${tail}`
  }
  if (value === null || typeof value !== 'object' || depth > 40) return value
  if (Array.isArray(value)) return value.map((v) => shrink(v, maxString, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) out[k] = shrink(v, maxString, depth + 1)
  return out
}
