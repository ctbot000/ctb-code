// Types shared by the main process (Node.js) and the renderer (React).
//
// Everything that crosses the IPC bridge is described here, so this file is
// also the best map of what the app does: a *session* holds one or more
// *lanes*; each lane is an independent agent (an engine + a model) working
// on its own copy of the project; lanes report what they do as a stream of
// *events* the UI turns into a transcript and an inspector trace.

/** Which agent harness drives a lane. */
export type EngineKind =
  /** CTB Code's own agent loop (src/main/agent/loop.ts), any provider. */
  | 'builtin'
  /** The real Claude Code harness, via @anthropic-ai/claude-agent-sdk. */
  | 'claude-agent-sdk'

/** Which wire format a lane's model speaks. */
export type ProviderKind =
  /** Anthropic Messages API: POST /v1/messages (Claude, or a compatible server). */
  | 'anthropic'
  /** OpenAI Chat Completions: POST /chat/completions (GLM on Z.ai, LM Studio, vLLM…). */
  | 'openai'
  /** Ollama's native API: POST /api/chat (lets us set the context window). */
  | 'ollama'

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type Effort = (typeof EFFORTS)[number]

/** Prices in US dollars per million tokens. */
export interface Pricing {
  input: number
  output: number
  cacheRead?: number
  /** For a cache that lasts five minutes. */
  cacheWrite?: number
  /** For a cache that lasts an hour. Claude's costs twice as much as plain input. */
  cacheWrite1h?: number
  /** Where a long prompt costs more: with over `over` tokens in it, cached or not, every price of that request is `times` as high, and the answer's `timesOutput`, if that is another number. */
  longPrompt?: { over: number; times: number; timesOutput?: number }
  /** Where and when the numbers were taken from. */
  source?: string
}

/**
 * A model you can put in a lane: which engine runs it, which endpoint serves
 * it, and the numbers the UI needs (context window, prices).
 */
export interface ModelProfile {
  id: string
  label: string
  /** One-line description shown in the picker. */
  description: string
  engine: EngineKind
  provider: ProviderKind
  model: string
  /** API base URL. Empty means the SDK's default. */
  baseUrl?: string
  /** Name of the environment variable holding the API key (never the key). */
  apiKeyEnv?: string
  effort?: Effort
  /** Tokens the model can attend to. For Ollama this is also sent as num_ctx. */
  contextWindow: number
  maxOutputTokens: number
  /**
   * On a server of your own: what CTB Code filled in from the server's word. A
   * value that is still the same follows the server, and any other is your own
   * (followServers in servers.ts).
   */
  filledIn?: Pick<ModelProfile, 'contextWindow' | 'maxOutputTokens' | 'effort'>
  pricing?: Pricing
  /** Free-form badge: "local", "server" (one of your own), "cloud", "free" (a hosted one that costs nothing), "harness". */
  badge?: string
}

export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions'

export const PERMISSION_MODES: { id: PermissionMode; label: string; hint: string }[] = [
  { id: 'default', label: 'Ask permissions', hint: 'Reads run freely; edits and commands ask first.' },
  { id: 'acceptEdits', label: 'Auto-accept edits', hint: 'File edits inside the workspace run without asking, except to git’s own files.' },
  { id: 'plan', label: 'Plan mode', hint: 'Read-only: the agent may look, then must propose a plan.' },
  { id: 'bypassPermissions', label: 'Bypass permissions', hint: 'Everything runs without asking. Use with care.' }
]

/** How a lane's working directory relates to the project folder. */
export type Isolation =
  /** A git worktree on its own branch: lanes cannot see each other's edits. */
  | 'worktree'
  /** A plain copy of the folder (for projects that are not git repositories). */
  | 'copy'
  /** The project folder itself, shared by every lane. */
  | 'shared'

export type LaneStatus =
  | 'idle'
  | 'starting'
  /** Another lane is at work on the same model of your own (src/main/model-queue.ts). */
  | 'waiting'
  /** The server of its model is gone, and the lane waits for it (src/main/providers/server-watch.ts). */
  | 'away'
  | 'requesting'
  | 'streaming'
  | 'running_tool'
  | 'awaiting_permission'
  | 'paused'
  | 'compacting'
  | 'error'

/** The phases of one agent-loop iteration, highlighted in the loop diagram. */
export type LoopPhase =
  | 'idle'
  | 'compose'
  | 'request'
  | 'stream'
  | 'parse'
  | 'permission'
  | 'execute'
  | 'append'
  | 'done'

export type ToolStatus =
  | 'streaming'
  | 'pending'
  | 'awaiting_permission'
  | 'running'
  | 'done'
  | 'error'
  | 'denied'
  | 'interrupted'

export interface TodoItem {
  content: string
  status: 'pending' | 'in_progress' | 'completed'
  activeForm?: string
}

/** A page of the project that a window has shown: the files it asked for, itself included, and how many errors it had. */
export interface OpenedPage {
  path: string
  files: string[]
  errors: number
}

/** Extra rendering hints a tool attaches to its result. */
export type ToolDisplay =
  | { kind: 'diff'; path: string; patch: string; added: number; removed: number }
  | { kind: 'file'; path: string; lines: number; startLine: number }
  | { kind: 'command'; exitCode: number | null; durationMs: number }
  | { kind: 'todos'; todos: TodoItem[] }
  /** A page that was opened, whether the model's script failed (and whether the keys that it sent typed nothing), whether it left a clock running or had its time pass, whether anything was asked for outside the project, which it did not get, and the pages that the window went on to from there. */
  | ({ kind: 'page'; scriptFailed: boolean; typedNothing?: boolean; clock?: PageClock; wantsMore: boolean; then?: OpenedPage[] } & OpenedPage)

/** A clock that a page started while a script used it: it `runs` on, or the script had time pass and could see its end. */
export type PageClock = 'runs' | 'passed'

export interface TurnStats {
  /** Model requests made during the turn (the loop's iterations). */
  steps: number
  toolCalls: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  reasoningTokens: number
  costUsd: number
  durationMs: number
  /** How much of that the lane waited for a server of your own that was gone. */
  awayMs?: number
  stopReason: string
}

/** Which code an app runs: fixed when it is built, however long it stays open. */
export interface BuildInfo {
  /** The commit it was built from, shortened. */
  commit: string
  /** When that commit was made (ISO 8601). */
  date: string
  /** The source had changes of its own on top of the commit. */
  changed?: boolean
}

export type TranscriptItem =
  | {
      kind: 'user'
      id: string
      text: string
      at: number
      /** The build of CTB Code that took the message. */
      build?: BuildInfo
    }
  | { kind: 'assistant'; id: string; text: string; streaming?: boolean }
  | { kind: 'thinking'; id: string; text: string; streaming?: boolean }
  | {
      kind: 'tool'
      id: string
      callId: string
      name: string
      input: unknown
      /** Raw JSON fragments while the model is still writing the call. */
      inputPreview?: string
      status: ToolStatus
      result?: string
      isError?: boolean
      durationMs?: number
      display?: ToolDisplay
      /** Why the gate decided what it did ("rule", "mode", "you"). */
      decision?: string
      /** Set while the lane waits for you to approve this call. */
      permission?: PermissionPrompt
      /** True when the call was recovered from text, not a structured call. */
      recovered?: boolean
    }
  | {
      /** Where one model request, one step of the loop, begins. Its numbers arrive with the answer. */
      kind: 'step'
      id: string
      /** The request's number in its turn, as the trace counts it ("Request #3"). */
      step: number
      /**
       * Input tokens the provider counted for the request, cached ones included.
       * Ollama counts the whole prompt too (prompt_eval_count), the part it
       * reused from its cache among them.
       */
      promptTokens?: number
      outputTokens?: number
      /** From sending the request to the end of the answer. */
      durationMs?: number
    }
  | { kind: 'notice'; id: string; level: 'info' | 'warn' | 'error'; text: string }
  | { kind: 'turn'; id: string; stats: TurnStats }

export interface PermissionPrompt {
  requestId: string
  title: string
  detail?: string
  /** Text of the "always allow" choice, e.g. "Bash(npm test:*)". */
  alwaysLabel?: string
}

export interface PermissionResponse {
  requestId: string
  decision: 'allow' | 'allow_always' | 'deny'
  /** Optional words for the agent when you deny ("use pnpm instead"). */
  message?: string
}

/** One entry in the inspector: something that happened inside the agent. */
export interface TraceEntry {
  id: string
  seq: number
  at: number
  kind:
    | 'request'
    | 'response'
    | 'stream'
    | 'tool'
    | 'permission'
    | 'gate'
    | 'context'
    | 'sdk'
    | 'protocol'
    | 'error'
    | 'note'
  /** Loop iteration (model request number) this entry belongs to. */
  step?: number
  title: string
  summary?: string
  /** The payload: a wire request, a raw SDK message, a tool input… */
  data?: unknown
  durationMs?: number
}

export interface Usage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** The part of cacheWriteTokens that was written to last an hour, when there is any. */
  cacheWrite1hTokens?: number
  reasoningTokens: number
  /** What the server itself says that this one request cost, in dollars. OpenRouter and Kilo do. */
  costUsd?: number
}

export interface LaneMeters {
  /** Tokens in the most recent request's prompt: how full the window is. */
  contextUsed: number
  contextWindow: number
  totals: Usage
  costUsd: number
  requests: number
}

/** A pause in step mode: what the loop is about to do. */
export interface PendingGate {
  gateId: string
  kind: 'before_request' | 'before_tool'
  title: string
  data?: unknown
}

export interface LaneSnapshot {
  id: string
  profile: ModelProfile
  workdir: string
  isolation: Isolation
  branch?: string
  status: LaneStatus
  statusDetail?: string
  phase: LoopPhase
  permissionMode: PermissionMode
  stepMode: boolean
  items: TranscriptItem[]
  trace: TraceEntry[]
  meters: LaneMeters
  pending: PendingGate | null
  /** Sequence number of the last event folded into this snapshot. */
  seq: number
}

export interface SessionSnapshot {
  id: string
  title: string
  folder: string
  createdAt: number
  updatedAt: number
  lanes: LaneSnapshot[]
}

export interface SessionSummary {
  id: string
  title: string
  folder: string
  updatedAt: number
  lanes: { id: string; label: string; status: LaneStatus }[]
}

/** Incremental changes to a lane, pushed from main to the renderer. */
export type LaneEventBody =
  | { type: 'item_add'; item: TranscriptItem }
  | { type: 'item_patch'; id: string; patch: Partial<TranscriptItem> }
  | { type: 'item_append'; id: string; field: 'text' | 'inputPreview'; text: string }
  | { type: 'status'; status: LaneStatus; detail?: string }
  | { type: 'phase'; phase: LoopPhase }
  | { type: 'meters'; meters: LaneMeters }
  | { type: 'trace'; entry: TraceEntry }
  | { type: 'pending'; pending: PendingGate | null }
  | { type: 'settings'; permissionMode: PermissionMode; stepMode: boolean }

export interface LaneEvent {
  sessionId: string
  laneId: string
  seq: number
  /** When several events were merged into one, the first sequence number it covers. */
  from?: number
  body: LaneEventBody
}

export interface NewSessionRequest {
  folder: string
  title?: string
  profileIds: string[]
  isolation: Isolation
  permissionMode: PermissionMode
}

/** What the app knows about the endpoints it can reach right now. */
export interface ProviderStatus {
  id: string
  label: string
  ok: boolean
  detail: string
  /** It gave no answer now, but may give one later, when it is awake or started. */
  askAgain?: boolean
  /** Its key is missing, and without one it has only its free models. */
  onlyFree?: boolean
}

/** A server of your own, such as another computer in your network that runs models (src/shared/servers.ts). */
export interface ModelServer {
  id: string
  /** What you call it, e.g. "Mac mini". */
  name: string
  /** Its address, without the /v1 that some API clients want. */
  url: string
  /** Name of the environment variable holding its key (never the key). Empty when it asks for none. */
  apiKeyEnv: string
}

/** A model on such a server, with what the server says of it. */
export interface ServerModel {
  id: string
  /** The most it takes, prompt and answer together, in tokens. */
  contextWindow?: number
  /** The server has set the memory for all of that window aside, so a lane may as well use it. */
  reserved?: boolean
  maxOutputTokens?: number
  /** The levels of effort it knows. */
  efforts?: Effort[]
}

/** What one of your servers answers right now. */
export interface ServerStatus {
  /** ModelServer.id. */
  id: string
  ok: boolean
  detail: string
  /** As in ProviderStatus. */
  askAgain?: boolean
  models: ServerModel[]
  /** The API formats it speaks: the one for CTB Code's loop, and 'anthropic' if Claude Code can use it. */
  formats: ProviderKind[]
}

export interface AppSettings {
  profiles: ModelProfile[]
  ollamaUrl: string
  servers: ModelServer[]
  /** Load ~/.claude settings (CLAUDE.md, hooks…) into Claude Code lanes. */
  claudeCodeUserSettings: boolean
  /** Most model requests the built-in loop makes for one message before it stops and asks. */
  maxStepsPerTurn: number
  /** Lanes on the same model of your own work one after the other (src/main/model-queue.ts). */
  lanesTakeTurns: boolean
}

export interface FolderInfo {
  path: string
  isGitRepo: boolean
  branch?: string
  dirty?: boolean
}

export interface LaneDiff {
  laneId: string
  label: string
  workdir: string
  stat: string
  patch: string
}
