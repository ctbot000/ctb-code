import type {
  LaneStatus,
  LoopPhase,
  PendingGate,
  PermissionMode,
  PermissionPrompt,
  PermissionResponse,
  TraceEntry,
  TranscriptItem,
  TurnStats,
  Usage
} from '@shared/types'

// An engine is the agent harness behind a lane. CTB Code has two:
//
//   builtin            our own loop (src/main/agent/loop.ts), any model API
//   claude-agent-sdk   the real Claude Code, driven through its SDK
//
// Both report what happens through the same LaneHost, so the UI cannot tell
// them apart — which is the point: put them side by side and compare.

/** What an engine may do to its lane: the transcript, the inspector, the meters. */
export interface LaneHost {
  readonly laneId: string
  readonly permissionMode: PermissionMode
  readonly stepMode: boolean
  newId(): string
  addItem(item: TranscriptItem): void
  patchItem(id: string, patch: Partial<TranscriptItem>): void
  appendText(id: string, field: 'text' | 'inputPreview', text: string): void
  notice(level: 'info' | 'warn' | 'error', text: string): void
  setStatus(status: LaneStatus, detail?: string): void
  /** The server that the lane waits for, or null when it waits no more. Until then this goes before any status. */
  setAway(server: string | null): void
  setPhase(phase: LoopPhase): void
  trace(entry: Omit<TraceEntry, 'id' | 'seq' | 'at'>): void
  /** One model request finished: add its usage; contextUsed is how full the window was. */
  addUsage(usage: Usage, contextUsed: number, costUsd: number): void
  setContextWindow(tokens: number): void
  /** The engine measured how full the window is (Claude Code can tell us exactly). */
  setContextUsed(tokens: number): void
  /** Show a permission card (on a tool item, when given) and wait for your answer. */
  askPermission(itemId: string | null, prompt: Omit<PermissionPrompt, 'requestId'>, signal?: AbortSignal): Promise<PermissionResponse>
  /** In step mode, pause until you press Step; otherwise return at once. */
  gate(kind: PendingGate['kind'], title: string, data: unknown, signal?: AbortSignal): Promise<void>
}

export interface Engine {
  /** Run one user turn to the end. Returns the turn's numbers when it has them. */
  send(prompt: string, signal: AbortSignal): Promise<TurnStats | null>
  setPermissionMode(mode: PermissionMode): Promise<void>
  /** Summarize the conversation to free context (the /compact command). */
  compact(signal: AbortSignal): Promise<void>
  /** What to save so the conversation can continue after a restart. */
  saveState(): unknown
  dispose(): Promise<void>
}
