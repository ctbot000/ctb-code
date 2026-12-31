import type { AppSettings, ModelProfile, PermissionMode, TurnStats } from '@shared/types'
import { AgentLoop, type LoopHost } from '../agent/loop'
import type { Message } from '../agent/conversation'
import { PermissionGate } from '../agent/permissions'
import { buildSystemPrompt } from '../agent/system-prompt'
import { removedForTools, toolEnv } from '../env'
import { openPage } from '../open-page'
import { ownServer, writingSpeedOf } from '../providers/local-server'
import { createProvider, flavorOf } from '../providers/registry'
import { ServerWatch } from '../providers/server-watch'
import type { WireRequest, WireResponse, WireTap } from '../providers/wire'
import { TOOLS } from '../tools'
import { openPageTool } from '../tools/page'
import type { Engine, LaneHost } from './types'

// The built-in engine: CTB Code's own agent loop, for any model API.
//
// It wires the pieces together: a Provider for the lane's model (with a wire
// tap, so the inspector sees every HTTP request), the tools, the permission
// gate, and the system prompt. The loop itself lives in ../agent/loop.ts.

/** The tools of every lane. A page needs the app's own browser to open in, which the unit tests do without. */
const LANE_TOOLS = process.versions.electron ? [...TOOLS, openPageTool(openPage)] : TOOLS

interface BuiltinState {
  history: Message[]
  rules: string[]
  /** What the model has read, so that it may still edit it. */
  files: [path: string, mtimeMs: number][]
}

export interface WorkdirInfo {
  path: string
  isGitRepo: boolean
  branch?: string
}

export class BuiltinEngine implements Engine {
  private step = 0

  private constructor(
    private readonly host: LaneHost,
    private readonly loop: AgentLoop,
    private readonly gate: PermissionGate
  ) {}

  static async create(host: LaneHost, profile: ModelProfile, settings: AppSettings, workdir: WorkdirInfo, saved: unknown): Promise<BuiltinEngine> {
    let engine: BuiltinEngine | null = null
    const tap: WireTap = {
      request: (request) => engine?.traceRequest(request),
      response: (request, response) => engine?.traceResponse(request, response)
    }
    const provider = await createProvider(profile, settings, tap)
    const server = ownServer(profile, settings)
    const gate = new PermissionGate(host.permissionMode)
    const env = toolEnv()

    // Providers that sign (Claude, Gemini) or preserve (GLM) their reasoning need
    // the conversation replayed exactly, so nothing old in it may be shortened.
    const canTrimHistory = profile.provider !== 'anthropic' && flavorOf(profile) === 'generic'

    const loopHost: LoopHost = {
      newId: () => host.newId(),
      addItem: (item) => host.addItem(item),
      patchItem: (id, patch) => host.patchItem(id, patch),
      appendText: (id, field, text) => host.appendText(id, field, text),
      setStatus: (status, detail) => host.setStatus(status, detail),
      setPhase: (phase) => host.setPhase(phase),
      setStep: (step) => {
        if (engine) engine.step = step
      },
      trace: (entry) => host.trace(entry),
      usage: (usage, contextUsed, cost) => host.addUsage(usage, contextUsed, cost),
      askPermission: (itemId, prompt) => host.askPermission(itemId, prompt),
      gate: (kind, title, data) => host.gate(kind, title, data),
      setTodos: () => {},
      setContextWindow: (tokens) => host.setContextWindow(tokens)
    }

    const loop = new AgentLoop(
      {
        provider,
        tools: LANE_TOOLS,
        cwd: workdir.path,
        system: () =>
          buildSystemPrompt({
            cwd: workdir.path,
            platform: process.platform,
            date: new Date().toLocaleDateString('en-CA'),
            isGitRepo: workdir.isGitRepo,
            branch: workdir.branch,
            permissionMode: gate.mode,
            compact: profile.contextWindow < 32_768
          }),
        gate,
        maxSteps: settings.maxStepsPerTurn,
        maxTokens: profile.maxOutputTokens,
        contextWindow: profile.contextWindow,
        effort: profile.effort,
        pricing: profile.pricing,
        env,
        canTrimHistory,
        speed: writingSpeedOf(profile, settings),
        server: server && new ServerWatch(server, host)
      },
      loopHost
    )

    const state = saved as Partial<BuiltinState> | undefined
    if (state?.history?.length) loop.history = state.history
    for (const rule of state?.rules ?? []) gate.rules.add(rule)
    for (const [path, mtimeMs] of state?.files ?? []) loop.fileState.record(path, mtimeMs)

    engine = new BuiltinEngine(host, loop, gate)
    host.setContextWindow(profile.contextWindow)
    host.trace({
      kind: 'note',
      title: `Built-in agent loop ready: ${provider.endpoint()}`,
      summary: `${LANE_TOOLS.length} tools · window ${profile.contextWindow} tokens · ${canTrimHistory ? 'may shorten old tool results and file writes' : 'history replayed unchanged (reasoning is signed or preserved)'}`,
      data: {
        endpoint: provider.endpoint(),
        model: profile.model,
        tools: LANE_TOOLS.map((tool) => ({ name: tool.name, kind: tool.kind })),
        hiddenFromCommands: removedForTools()
      }
    })
    return engine
  }

  async send(prompt: string, signal: AbortSignal): Promise<TurnStats | null> {
    return this.loop.runTurn(prompt, signal)
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    this.gate.mode = mode
  }

  async compact(signal: AbortSignal): Promise<void> {
    await this.loop.compact(signal, 'manual')
  }

  saveState(): BuiltinState {
    return { history: this.loop.history, rules: [...this.gate.rules], files: this.loop.fileState.entries() }
  }

  async dispose(): Promise<void> {}

  private traceRequest(request: WireRequest): void {
    const body = request.body as { messages?: unknown[]; tools?: unknown[] } | null
    const parts = [
      formatBytes(request.bytes),
      Array.isArray(body?.messages) ? `${body.messages.length} messages` : null,
      Array.isArray(body?.tools) ? `${body.tools.length} tools` : null
    ].filter(Boolean)
    this.host.trace({
      kind: 'request',
      step: this.step || undefined,
      title: `${request.method} ${shortUrl(request.url)}`,
      summary: parts.join(' · '),
      data: request
    })
  }

  private traceResponse(request: WireRequest, response: WireResponse): void {
    const kind = response.headers['content-type']?.includes('event-stream')
      ? 'Server-Sent Events'
      : response.headers['content-type']?.includes('ndjson')
        ? 'JSON lines'
        : 'JSON'
    this.host.trace({
      kind: 'response',
      step: this.step || undefined,
      title: `HTTP ${response.status} from ${shortUrl(request.url)}`,
      summary: `${kind} · headers after ${Math.round(response.headersMs)} ms · done after ${Math.round(response.totalMs)} ms · ${formatBytes(response.bytes)}${response.truncated ? ' (capture truncated)' : ''}`,
      data: response,
      durationMs: response.totalMs
    })
  }
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url)
    return u.host + u.pathname
  } catch {
    return url
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
