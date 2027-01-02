import { spawn } from 'node:child_process'
import { basename } from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  query,
  type CanUseTool,
  type HookCallback,
  type Options,
  type PermissionMode as SdkPermissionMode,
  type PermissionUpdate,
  type Query,
  type SDKAssistantMessageError,
  type SDKMessage,
  type SDKUserMessage,
  type SpawnedProcess,
  type SpawnOptions
} from '@anthropic-ai/claude-agent-sdk'
import { hostOf, isGateway, troubleAt } from '@shared/hosts'
import { WRAP_UP_LEFT } from '@shared/loop-limits'
import type { AppSettings, ModelProfile, PermissionMode, ToolDisplay, TurnStats, Usage } from '@shared/types'
import { addUsage, costOf, emptyUsage } from '@shared/models'
import type { WritingSpeed } from '@shared/writing-speed'
import { Checks, type Means } from '../agent/checks'
import { stoppedAfter } from '../agent/loop'
import { ALL_AT_ONCE, endIsNear } from '../agent/reminders'
import { inProject } from '../agent/waiting'
import { harnessEnv } from '../env'
import { openPage } from '../open-page'
import { ownServer, writingSpeedOf } from '../providers/local-server'
import { withWindow, type WindowedModel } from '../providers/ollama-window'
import { costIn } from '../providers/openai'
import { apiKeyFor, createProvider, goesWithoutKey, keyIn } from '../providers/registry'
import { openRelay, type Relay } from '../providers/relay'
import { ServerWatch } from '../providers/server-watch'
import { openTranslator } from '../providers/translator'
import { abortIn, ProviderError, rejectedKey } from '../providers/types'
import { workdirDiff, type Workdir } from '../workspace'
import { BEYOND_THE_LANE, FULL_IN_VAIN, goesInCircles, otherModelEnv, projectOnlySettings, SEARCHES_AT_THE_SERVER, smallestWindow, summarizesAt, withWhereItStops } from './claude-code-lane'
import { displayIn, laneTools, plainName } from './claude-code-tools'
import type { Engine, LaneHost } from './types'
import { traceWire } from './wire-trace'

// ─────────────────────────────────────────────────────────────────────────────
// THE CLAUDE CODE ENGINE
//
// This lane runs the real Claude Code. The Claude Agent SDK starts the
// Claude Code program as a child process and talks to it over stdin/stdout
// in JSON lines:
//
//   SDK ──▶ CLI   user messages, control requests (initialize, interrupt,
//                 set_permission_mode) and answers to the CLI's questions
//   CLI ──▶ SDK   system/init, stream events (tokens as they arrive),
//                 assistant and user messages, control requests such as
//                 can_use_tool ("may I run this?"), and a result per turn
//
// Claude Code runs its own agent loop inside that process — the same loop
// the Code tab of Claude Desktop runs. We only see its outside: the messages
// above. We start the process ourselves (spawnClaudeCodeProcess) so the
// inspector can show every line of that conversation.
// ─────────────────────────────────────────────────────────────────────────────

interface SdkState {
  sessionId?: string
}

/** Minimal shapes of the Anthropic stream events we read. */
interface StreamEvent {
  type: string
  index?: number
  message?: { id: string; model?: string; usage?: RawUsage }
  content_block?: { type: string; id?: string; name?: string; text?: string; thinking?: string }
  delta?: { type?: string; text?: string; thinking?: string; partial_json?: string; stop_reason?: string | null }
  usage?: RawUsage
}

interface RawUsage {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
  /** How long the written part is kept. */
  cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null
}

interface ContentBlock {
  type: string
  id?: string
  name?: string
  input?: unknown
  text?: string
  thinking?: string
  tool_use_id?: string
  content?: unknown
  is_error?: boolean
}

/** A queue the SDK reads user messages from (streaming input mode). */
class MessageQueue<T> implements AsyncIterable<T> {
  private readonly items: T[] = []
  private waiter: ((result: IteratorResult<T>) => void) | null = null
  private closed = false

  push(item: T): void {
    if (this.waiter) {
      const waiter = this.waiter
      this.waiter = null
      waiter({ value: item, done: false })
    } else this.items.push(item)
  }

  close(): void {
    this.closed = true
    this.waiter?.({ value: undefined, done: true })
    this.waiter = null
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        if (this.items.length) return Promise.resolve({ value: this.items.shift()!, done: false })
        if (this.closed) return Promise.resolve({ value: undefined, done: true })
        return new Promise((resolve) => (this.waiter = resolve))
      }
    }
  }
}

/** The lane's way to a server that is not Anthropic's. */
interface Way {
  /** What stands between, on this computer. Without it, Claude Code asks the server itself. */
  relay?: Relay & { key?: string }
  /** For a server of your own: what to do while it is gone. */
  watch?: ServerWatch
}

interface Turn {
  resolve(stats: TurnStats | null): void
  started: number
  /** How long the lane had waited for its server when it began. */
  awayBefore: number
  usage: Usage
  /** What its requests cost, each at its own price. */
  costUsd: number
  requests: number
  toolCalls: number
  /** How many changes Claude Code's own tools had made when it began. */
  editsBefore: number
  interrupted: boolean
  /** The lane itself ended the turn, and has said why. This is the turn's stop reason. */
  ended?: 'error' | 'no_progress'
  /** What the lane had changed when the turn began, or when the window was last full. */
  changes?: Promise<string>
  /** How many times in a row the window was full with nothing changed since the time before. */
  fullInVain: number
  /** The last error that the lane has shown. The turn's result says it once more. */
  error?: string
}

/** Claude Code's own permission modes that CTB Code also has. */
const KNOWN_MODES: PermissionMode[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions']

export class ClaudeAgentEngine implements Engine {
  private q: Query | null = null
  private input: MessageQueue<SDKUserMessage> | null = null
  private sessionId: string | undefined
  private turn: Turn | null = null
  private mode: PermissionMode

  /** tool_use id → transcript item id */
  private readonly toolItems = new Map<string, string>()
  private readonly denied = new Set<string>()
  /** Calls without a result yet. */
  private readonly openTools = new Set<string>()
  /** The calls without a result yet, those of subagents, too. */
  private readonly calls = new Map<string, { name: string; input: Record<string, unknown> }>()
  /** What the model has changed and not checked, once every result so far has been looked at. */
  private readonly checks: Checks
  private checked: Promise<unknown> = Promise.resolve()
  /** When the latest answer began, or the latest result came: the next command had not begun before that. */
  private quietSince = 0
  /** Stream content index → item, for what is still being written. */
  private readonly blocks = new Map<number, { id: string; kind: 'text' | 'thinking' | 'tool' }>()
  private readonly streamedMessages = new Set<string>()
  /** Subagents by the call that started each: its task, and the requests it has made. */
  private readonly subagents = new Map<string, { task: string; requests: number; answer?: string }>()
  /** The model request being streamed, and its divider in the transcript. */
  private request: { usage: Usage; marker?: string; started: number; firstToken?: number } | null = null
  /** Lines that only said how an answer was coming along, by their type, since the last one that is shown. */
  private readonly skippedLines = new Map<string, number>()
  private stderrTail = ''
  /** Claude Code is summing up the conversation. */
  private summing = false
  /** How many times its own tools changed a file. */
  private edits = 0
  private readonly speed: WritingSpeed | null

  private constructor(
    private readonly host: LaneHost,
    private readonly profile: ModelProfile,
    private readonly settings: AppSettings,
    private readonly workdir: Workdir,
    /** Points Claude Code at another Anthropic-compatible server (Z.ai, Ollama); empty for your login. */
    private readonly backend: Record<string, string>,
    /** The model's name on that server, and the window it has there. */
    private readonly served: WindowedModel,
    private readonly way: Way,
    saved: SdkState | undefined
  ) {
    this.sessionId = saved?.sessionId
    this.mode = host.permissionMode
    this.speed = writingSpeedOf(profile, settings)
    this.checks = new Checks(workdir.path)
  }

  /**
   * `contextWindow`: what the lane should have, when the model runs on an
   * Ollama of your own (providers/ollama-window.ts). `signal` ends the wait
   * for a server that is gone.
   */
  static async create(host: LaneHost, profile: ModelProfile, contextWindow: number, settings: AppSettings, workdir: Workdir, saved: unknown, signal: AbortSignal): Promise<ClaudeAgentEngine> {
    const { baseUrl, maxOutputTokens } = profile
    if (!baseUrl) return new ClaudeAgentEngine(host, profile, settings, workdir, {}, profile, {}, saved as SdkState | undefined)

    const keyless = goesWithoutKey(profile)
    const key = keyless ? undefined : apiKeyFor(profile)
    const translated = profile.provider === 'openai'
    const server = translated ? null : ownServer(profile, settings)
    if (!key && !server && !keyless) throw new ProviderError(`${baseUrl} needs an API key, and this profile names no environment variable for one.`, 'Type its name in the profile, in Settings.')
    const atLeast = smallestWindow(maxOutputTokens)
    const watch = server ? new ServerWatch(server, host) : undefined
    const copy = watch && (await watch.patiently(() => withWindow({ host: baseUrl, model: profile.model, contextWindow, atLeast }), signal))
    const served: WindowedModel = copy ?? { model: profile.model, contextWindow: profile.contextWindow }
    const tokens = (n: number) => n.toLocaleString('en-US')
    if (copy) {
      host.notice(
        'info',
        (profile.contextWindow < atLeast ? `This profile asks for a window of ${tokens(profile.contextWindow)} tokens, too small for Claude Code. ` : '') +
          (copy.model === profile.model
            ? `${copy.model} has a window of ${tokens(copy.contextWindow)} tokens written in. `
            : `Claude Code cannot tell Ollama which window it needs. So this lane runs ${copy.model}, a copy of ${profile.model} with a window of ` +
              `${tokens(copy.contextWindow)} tokens written in. It shares the model’s files, and takes no extra room. `) +
          `Claude Code will summarize the conversation when it passes ${tokens(summarizesAt(copy.contextWindow, maxOutputTokens))} tokens.`
      )
    } else if (served.contextWindow < atLeast) {
      host.notice(
        'warn',
        `This profile gives ${profile.model} a window of ${tokens(served.contextWindow)} tokens, and Claude Code needs ${tokens(atLeast)} with this output limit. ` +
          'It will keep summarizing instead of working. Load the model with a larger window, then set that in Settings.'
      )
    }
    host.setContextWindow(served.contextWindow)
    let engine: ClaudeAgentEngine | null = null
    const gaveUp = (error: ProviderError) => engine?.giveUp(error)
    const way: Way = { watch }
    if (translated) {
      way.relay = await openTranslator(await createProvider(profile, settings, traceWire(host)), { gaveUp, note: (text) => host.notice('warn', text) })
    } else if (watch || keyless) way.relay = await openRelay(baseUrl, watch, gaveUp)
    const backend = otherModelEnv({ baseUrl: way.relay?.url ?? baseUrl, key: way.relay?.key ?? key, local: watch !== undefined, maxOutputTokens, ...served })
    engine = new ClaudeAgentEngine(host, profile, settings, workdir, backend, served, way, saved as SdkState | undefined)
    return engine
  }

  private get isClaudeModel(): boolean {
    return !this.profile.baseUrl && this.profile.model.startsWith('claude-')
  }

  private start(): void {
    const input = new MessageQueue<SDKUserMessage>()
    const yours = this.settings.claudeCodeUserSettings
    const sources: ('user' | 'project' | 'local')[] = yours ? ['user', 'project', 'local'] : ['project', 'local']
    // Step mode for this lane: a PreToolUse hook that waits for your Step.
    // (Claude Code makes its model requests itself, so we can only pause
    // before tools, not before requests.)
    const stepHook: HookCallback = async (hookInput, _toolUseId, { signal }) => {
      if (hookInput.hook_event_name !== 'PreToolUse' || !this.host.stepMode) return {}
      try {
        await this.host.gate('before_tool', `Run ${plainName(hookInput.tool_name)}`, { tool: hookInput.tool_name, input: hookInput.tool_input }, signal)
        return {}
      } catch {
        return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Interrupted by the user.' } }
      }
    }
    // Tell a model that is not Claude where a long file was cut off.
    const readHook: HookCallback = async (hookInput) => {
      const updatedToolOutput = hookInput.hook_event_name === 'PostToolUse' ? withWhereItStops(hookInput.tool_response) : null
      return updatedToolOutput ? { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput } } : {}
    }
    // Tell the model that the turn's end is near, as CTB Code's own loop does.
    // Claude Code stops at the limit without a word before.
    const endHook: HookCallback = async (hookInput) => {
      if (hookInput.hook_event_name !== 'PostToolBatch' || hookInput.agent_id) return {}
      const additionalContext = await this.nearTheEnd(hookInput.tool_calls.map((call) => call.tool_use_id))
      return additionalContext ? { hookSpecificOutput: { hookEventName: 'PostToolBatch', additionalContext } } : {}
    }
    const options: Options = {
      cwd: this.workdir.path,
      model: this.served.model,
      permissionMode: this.mode,
      allowDangerouslySkipPermissions: true,
      canUseTool: this.canUseTool,
      includePartialMessages: true,
      // Without 'user', your own settings, skills and agents stay out. Your
      // notes and your account need more than that, so that every lane gets
      // the same, project-only instructions, and works in its own folder only.
      settingSources: sources,
      ...(yours ? {} : { settings: projectOnlySettings(this.workdir.path) }),
      disallowedTools: [...(yours ? [] : BEYOND_THE_LANE), ...(this.profile.provider === 'openai' ? [SEARCHES_AT_THE_SERVER] : [])],
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      // It counts anew with each message of yours. A subagent's requests are not in it (onSubagent).
      maxTurns: this.settings.maxStepsPerTurn,
      env: harnessEnv(this.backend),
      ...(process.versions.electron ? laneTools(openPage, this.workdir.path, this.served.contextWindow) : {}),
      hooks: {
        PreToolUse: [{ hooks: [stepHook], timeout: 24 * 3600 }],
        PostToolBatch: [{ hooks: [endHook] }],
        ...(this.profile.baseUrl ? { PostToolUse: [{ matcher: 'Read', hooks: [readHook] }] } : {})
      },
      spawnClaudeCodeProcess: (spawnOptions) => this.spawnHarness(spawnOptions),
      // Of a model it does not know, Claude Code asks for "high" when the profile names no level.
      effort: this.profile.effort,
      ...(this.isClaudeModel ? { thinking: { type: 'adaptive', display: 'summarized' } as const } : {}),
      ...(this.sessionId ? { resume: this.sessionId } : {})
    }
    this.host.trace({
      kind: 'sdk',
      title: this.sessionId ? `query() — resuming session ${this.sessionId.slice(0, 8)}` : 'query() — starting Claude Code',
      summary: `model ${this.served.model} · settings from ${sources.join(', ')} · ${this.profile.baseUrl ? `backend ${this.profile.baseUrl}` : 'your Claude Code login'}`,
      data: {
        ...options,
        env: {
          '(inherited)': 'every variable but a parent session’s; API keys not shown',
          ...this.backend,
          ...(this.way.relay ? { ANTHROPIC_BASE_URL: `${this.way.relay.url} (${this.way.relay.what})` } : {}),
          ...(this.backend['ANTHROPIC_AUTH_TOKEN'] ? { ANTHROPIC_AUTH_TOKEN: '(not shown)' } : {})
        },
        canUseTool: '[function]',
        mcpServers: options.mcpServers && Object.keys(options.mcpServers).map((name) => `${name}: runs in CTB Code itself`),
        hooks: `[PreToolUse step-mode hook, PostToolBatch hook for the end of a turn${this.profile.baseUrl ? ', PostToolUse hook for long files' : ''}]`,
        spawnClaudeCodeProcess: '[function]'
      }
    })
    const q = query({ prompt: input, options })
    this.q = q
    this.input = input
    void this.consume(q)
  }

  /** Read every message Claude Code sends, for as long as the process lives. */
  private async consume(q: Query): Promise<void> {
    try {
      for await (const message of q) this.handle(message)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const stderr = this.stderrTail.trim()
      this.host.trace({ kind: 'error', title: 'Claude Code stopped', summary: message, data: { message, stderr } })
      if (!this.turn?.interrupted) {
        this.host.notice('error', `Claude Code stopped: ${message}${stderr ? `\n${stderr.slice(-800)}` : ''}`)
      }
      if (/no conversation found|session.*not found/i.test(message + stderr)) {
        this.host.notice('warn', 'The saved Claude Code session could not be resumed; the next message starts a new one.')
        this.sessionId = undefined
      }
    } finally {
      if (this.q === q) {
        this.q = null
        this.input = null
      }
      this.finishTurn(null)
    }
  }

  async send(prompt: string, signal: AbortSignal): Promise<TurnStats | null> {
    if (!this.q) this.start()
    const done = new Promise<TurnStats | null>((resolve) => {
      this.turn = { resolve, started: Date.now(), awayBefore: this.awayMs, usage: emptyUsage(), costUsd: 0, requests: 0, toolCalls: 0, editsBefore: this.edits, interrupted: false, fullInVain: 0 }
      if (this.profile.baseUrl) this.turn.changes = this.changes()
    })
    const { turn } = this
    const onAbort = () => {
      if (this.turn) this.turn.interrupted = true
      void this.q?.interrupt().catch(() => {})
    }
    signal.addEventListener('abort', onAbort, { once: true })
    this.checks.startTurn()
    this.host.setPhase('compose')
    this.host.setStatus('requesting', 'Claude Code is working')
    this.input!.push({
      type: 'user',
      message: { role: 'user', content: prompt },
      parent_tool_use_id: null,
      origin: { kind: 'human' }
    })
    try {
      const stats = await done
      await this.checked
      // Without a request there is nothing new to say: /compact is a turn, too.
      if (turn?.requests) for (const warning of this.checks.warnings(this.means)) this.host.notice('warn', warning)
      return stats
    } finally {
      signal.removeEventListener('abort', onAbort)
      this.host.setPhase('done')
    }
  }

  async setPermissionMode(mode: PermissionMode): Promise<void> {
    this.mode = mode
    if (this.q) await this.q.setPermissionMode(mode as SdkPermissionMode)
  }

  async compact(signal: AbortSignal): Promise<void> {
    // Claude Code's own /compact command, sent like a message.
    await this.send('/compact', signal)
  }

  saveState(): SdkState {
    return { sessionId: this.sessionId }
  }

  async dispose(): Promise<void> {
    this.input?.close()
    this.q?.close()
    this.q = null
    this.way.relay?.close()
  }

  /** How long this lane has waited for its server so far. */
  private get awayMs(): number {
    return this.way.watch?.awayMs ?? 0
  }

  // ── permissions ────────────────────────────────────────────────────────────

  /** Claude Code asks this when its own rules say "ask the user". */
  private canUseTool: CanUseTool = async (toolName, input, options) => {
    const itemId = this.toolItems.get(options.toolUseID) ?? this.addToolItem(options.toolUseID, toolName, input, 'awaiting_permission')
    this.host.setPhase('permission')
    const rules = (options.suggestions ?? []).flatMap((s) => (s.type === 'addRules' ? s.rules.map((r) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)) : []))
    this.host.trace({
      kind: 'permission',
      title: `Claude Code asks: may ${toolName} run?`,
      summary: options.decisionReason,
      data: { toolName, input, suggestions: options.suggestions, decisionReason: options.decisionReason, blockedPath: options.blockedPath }
    })
    const answer = await this.host.askPermission(
      itemId,
      {
        title: options.title ?? `Allow ${options.displayName ?? toolName}?`,
        detail: describeInput(toolName, input) ?? options.description,
        alwaysLabel: rules.length && !options.suppressAlwaysAllowRule ? rules.join(', ') : undefined
      },
      options.signal
    )
    if (answer.decision === 'deny') {
      this.denied.add(options.toolUseID)
      return {
        behavior: 'deny',
        message: answer.message ? `The user denied this and said: ${answer.message}` : 'The user denied this tool call.',
        toolUseID: options.toolUseID
      }
    }
    // "Always" rules are kept for this session only, so nothing is written
    // into the lane's .claude/settings.local.json (it would show in the diff).
    const updatedPermissions: PermissionUpdate[] | undefined =
      answer.decision === 'allow_always' ? options.suggestions?.map((s) => ({ ...s, destination: 'session' }) as PermissionUpdate) : undefined
    this.host.setPhase('execute')
    return { behavior: 'allow', updatedInput: input, toolUseID: options.toolUseID, ...(updatedPermissions ? { updatedPermissions } : {}) }
  }

  // ── messages from Claude Code ──────────────────────────────────────────────

  private handle(m: SDKMessage): void {
    switch (m.type) {
      case 'stream_event':
        if (m.parent_tool_use_id === null) this.onStreamEvent(m.event as unknown as StreamEvent)
        return
      case 'assistant':
        // Claude Code's own words, and not the model's.
        if (m.error) return this.onError(m.error, resultText(m.message.content))
        this.noteCalls(m.message.content as unknown as ContentBlock[])
        if (m.parent_tool_use_id === null) this.onAssistant(m.message.id, m.message.content as unknown as ContentBlock[])
        else this.onSubagent(m.parent_tool_use_id, m.message.id, m.message.content as unknown as ContentBlock[])
        return
      case 'user':
        this.noteResults(m.message.content as unknown, (m as { tool_use_result?: unknown }).tool_use_result)
        if (m.parent_tool_use_id === null) this.onToolResults(m.message.content as unknown, (m as { tool_use_result?: unknown }).tool_use_result)
        return
      case 'result':
        return this.onResult(m)
      case 'tool_progress':
        this.host.setStatus('running_tool', `${plainName(m.tool_name)} · ${Math.round(m.elapsed_time_seconds)} s`)
        return
      case 'system':
        return this.onSystem(m)
      default:
        return
    }
  }

  private onSystem(m: Extract<SDKMessage, { type: 'system' }>): void {
    switch (m.subtype) {
      case 'init':
        this.sessionId = m.session_id
        this.host.notice(
          'info',
          `Claude Code ${m.claude_code_version} started: model ${m.model}, ${m.tools.length} tools, permission mode ${m.permissionMode}` +
            (m.mcp_servers.length ? `, MCP servers: ${m.mcp_servers.map((s) => s.name).join(', ')}` : '') +
            '.'
        )
        return
      case 'status':
        if (m.status === 'compacting') {
          this.host.setStatus('compacting')
          // It says so again every half minute, for as long as it takes.
          if (!this.summing) void this.onWindowFull()
        }
        this.summing = m.status === 'compacting'
        if (m.permissionMode && KNOWN_MODES.includes(m.permissionMode as PermissionMode) && m.permissionMode !== this.mode) {
          this.mode = m.permissionMode as PermissionMode
          this.host.notice('info', `Claude Code switched its permission mode to ${m.permissionMode}.`)
        }
        return
      case 'task_started':
        if (m.tool_use_id) this.subagents.set(m.tool_use_id, { task: m.task_id, requests: 0 })
        return
      case 'compact_boundary':
        this.host.notice(
          'info',
          `Claude Code compacted the conversation (${m.compact_metadata.trigger}${m.compact_metadata.duration_ms ? `, in ${Math.round(m.compact_metadata.duration_ms / 1000)} s` : ''}): ${m.compact_metadata.pre_tokens} tokens before` +
            (m.compact_metadata.post_tokens ? `, ${m.compact_metadata.post_tokens} after.` : '.')
        )
        return
      case 'api_retry': {
        // Ten times, longer apart each time. The key does not get better by that.
        if (m.error_status === 401 && this.profile.baseUrl) return this.giveUp(rejectedKey(this.profile.baseUrl, keyIn(this.profile.apiKeyEnv)))
        this.closeBlocks()
        const { relay, watch } = this.way
        const status = m.error_status ?? 'no response'
        const complaint = m.error_status && relay?.complaint()
        let what = `API request failed (${complaint ? `${status}: ${complaint}` : status})`
        if (m.error_status === null && watch) what = `The connection to ${watch.name} broke`
        // What the translator says is a sentence of its own.
        if (complaint && this.profile.provider === 'openai') what = complaint.replace(/\.$/, '')
        this.host.notice('warn', `${what}; Claude Code retries (${m.attempt}/${m.max_retries}) in ${Math.round(m.retry_delay_ms / 1000)} s.`)
        return
      }
      case 'model_refusal_fallback':
        this.host.notice('warn', `${m.original_model} declined; Claude Code ${m.direction === 'retry' ? 'retried with' : 'switched to'} ${m.fallback_model}.`)
        return
      default:
        return
    }
  }

  /** What the lane has changed so far. Where git cannot say, as in a folder without it, Claude Code's own edits count. */
  private changes(): Promise<string> {
    const { edits } = this
    return workdirDiff(this.workdir).then(
      ({ patch }) => `${edits} ${patch}`,
      () => `${edits}`
    )
  }

  /** The window is full, and a summary begins. Another model than Claude may only read, until it is full again (FULL_IN_VAIN). */
  private async onWindowFull(): Promise<void> {
    const { turn } = this
    if (!turn?.changes) return
    const before = turn.changes
    turn.changes = this.changes()
    const changed = (await before) !== (await turn.changes)
    turn.fullInVain = changed ? 0 : turn.fullInVain + 1
    if (turn.fullInVain < FULL_IN_VAIN || turn !== this.turn || turn.interrupted || turn.ended) return
    turn.ended = 'no_progress'
    this.host.notice('warn', goesInCircles(this.served.contextWindow, this.profile.maxOutputTokens))
    void this.q?.interrupt().catch(() => {})
  }

  /** Ends the turn, for a reason that Claude Code's next tries would not change. */
  private giveUp({ message, hint }: ProviderError): void {
    if (!this.turn || this.turn.ended) return
    this.turn.ended = 'error'
    this.host.notice('error', hint ? `${message.replace(/[^.!?]$/, '$&.')} ${hint}` : message)
    void this.q?.interrupt().catch(() => {})
  }

  private onError(error: SDKAssistantMessageError, words: string): void {
    if (error !== 'authentication_failed' || this.profile.baseUrl) return this.sayError(words || `Claude Code reported an error: ${error}`)
    if (this.turn) this.turn.error = words
    this.host.notice(
      'error',
      'Claude Code is not logged in on this computer (Claude Desktop keeps its own, separate login). ' +
        'Run `claude auth login` in a terminal (or start `claude` and type /login), then send again. ' +
        'The "Claude Code harness · GLM-5.4" profile runs the same harness without an Anthropic login.'
    )
  }

  /** What went wrong, in the words of Claude Code or of the server behind it. They come twice when the turn ends with it. */
  private sayError(words: string): void {
    if (this.turn?.error === words) return
    if (this.turn) this.turn.error = words
    const host = /^API Error: (Repeated )?5\d\d\b/.test(words) ? hostOf(this.profile) : undefined
    // oMLX's, when it runs out of memory. Claude Code cannot shorten the prompt, as CTB Code's own loop does.
    const hint = /memory (guard|limit)/.test(words)
      ? '\nSend “continue” to try once more. If that fails too, give this model’s profile a smaller context window (in Settings) and start a new session: Claude Code then summarizes the conversation sooner.'
      : host
        ? `\n${troubleAt(host)}`
        : ''
    // It knows the server only by the address of what stands between.
    const { relay } = this.way
    this.host.notice('error', (relay ? words.replaceAll(new URL(relay.url).host, new URL(this.profile.baseUrl!).host) : words) + hint)
  }

  /** The answer has ended, or broke off: what was still being written stays as it is. */
  private closeBlocks(): void {
    for (const { id, kind } of this.blocks.values()) this.host.patchItem(id, kind === 'tool' ? { status: 'interrupted', inputPreview: undefined } : { streaming: false })
    this.blocks.clear()
  }

  private onStreamEvent(event: StreamEvent): void {
    switch (event.type) {
      case 'message_start': {
        let marker: string | undefined
        if (this.turn) {
          this.turn.requests++
          marker = this.host.newId()
          this.host.addItem({ kind: 'step', id: marker, step: this.turn.requests })
        }
        this.closeBlocks()
        if (this.turn) this.turn.error = undefined
        if (event.message?.id) this.streamedMessages.add(event.message.id)
        this.quietSince = Date.now()
        this.request = { usage: toUsage(event.message?.usage), marker, started: this.quietSince }
        this.host.setPhase('stream')
        this.host.setStatus('streaming')
        return
      }
      case 'content_block_start': {
        const block = event.content_block
        if (!block || event.index === undefined) return
        if (block.type === 'text') {
          const id = this.host.newId()
          this.host.addItem({ kind: 'assistant', id, text: block.text ?? '', streaming: true })
          this.blocks.set(event.index, { id, kind: 'text' })
        } else if (block.type === 'thinking' || block.type === 'redacted_thinking') {
          const id = this.host.newId()
          this.host.addItem({ kind: 'thinking', id, text: block.thinking ?? (block.type === 'redacted_thinking' ? '[redacted]' : ''), streaming: true })
          this.blocks.set(event.index, { id, kind: 'thinking' })
        } else if ((block.type === 'tool_use' || block.type === 'server_tool_use') && block.id) {
          const id = this.addToolItem(block.id, block.name ?? '?', {}, 'streaming')
          this.host.patchItem(id, { inputPreview: '' })
          this.blocks.set(event.index, { id, kind: 'tool' })
          this.host.setPhase('parse')
        }
        return
      }
      case 'content_block_delta': {
        if (this.request) this.request.firstToken ??= Date.now()
        const target = event.index !== undefined ? this.blocks.get(event.index) : undefined
        const delta = event.delta
        if (!target || !delta) return
        if (delta.type === 'text_delta' && delta.text) this.host.appendText(target.id, 'text', delta.text)
        else if (delta.type === 'thinking_delta' && delta.thinking) this.host.appendText(target.id, 'text', delta.thinking)
        else if (delta.type === 'input_json_delta' && delta.partial_json) this.host.appendText(target.id, 'inputPreview', delta.partial_json)
        return
      }
      case 'content_block_stop': {
        const target = event.index !== undefined ? this.blocks.get(event.index) : undefined
        if (!target) return
        this.blocks.delete(event.index!)
        if (target.kind !== 'tool') this.host.patchItem(target.id, { streaming: false })
        return
      }
      case 'message_delta': {
        if (!this.request || !event.usage) return
        const costUsd = isGateway(this.profile.baseUrl) ? costIn(event.usage) : undefined
        this.request.usage = { ...mergeUsage(this.request.usage, toUsage(event.usage)), ...(costUsd === undefined ? {} : { costUsd }) }
        return
      }
      case 'message_stop': {
        if (!this.request) return
        const usage = this.request.usage
        const promptTokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
        const contextUsed = promptTokens + usage.outputTokens
        const costUsd = costOf(this.profile.pricing, usage)
        this.host.addUsage(usage, contextUsed, costUsd)
        // Claude Code streams once the answer starts, so this is the answer's own time.
        if (this.request.marker) this.host.patchItem(this.request.marker, { promptTokens, outputTokens: usage.outputTokens, durationMs: Date.now() - this.request.started })
        if (this.turn) {
          this.turn.usage = addUsage(this.turn.usage, usage)
          this.turn.costUsd += costUsd
        }
        const slower = this.speed?.add(usage.outputTokens, Date.now() - (this.request.firstToken ?? Date.now()))
        if (slower) this.host.notice('warn', slower)
        this.request = null
        return
      }
    }
  }

  /** A complete answer. Usually already streamed; fill in what was not. */
  private onAssistant(messageId: string, content: ContentBlock[]): void {
    const streamed = this.streamedMessages.has(messageId)
    for (const block of content) {
      if (block.type === 'tool_use' && block.id) {
        if (this.turn) this.turn.toolCalls++
        const itemId = this.toolItems.get(block.id) ?? this.addToolItem(block.id, block.name ?? '?', block.input, 'pending')
        this.host.patchItem(itemId, { input: block.input, inputPreview: undefined, status: 'running' })
        this.host.setPhase('execute')
        this.host.setStatus('running_tool', plainName(block.name ?? '?'))
      } else if (!streamed && block.type === 'text' && block.text) {
        this.host.addItem({ kind: 'assistant', id: this.host.newId(), text: block.text })
      } else if (!streamed && block.type === 'thinking' && block.thinking) {
        this.host.addItem({ kind: 'thinking', id: this.host.newId(), text: block.thinking })
      }
    }
  }

  /**
   * A subagent (the Agent tool) is working: show its progress on the parent
   * call. Claude Code gives it no limit, and one that never finishes would
   * keep the lane at work for good. So it may make as many requests as the
   * lane itself, and then the lane goes on without it.
   */
  private onSubagent(parentId: string, answer: string, content: ContentBlock[]): void {
    const calls = content.filter((b) => b.type === 'tool_use').map((b) => plainName(b.name ?? '?'))
    if (this.toolItems.has(parentId) && calls.length) this.host.setStatus('running_tool', `subagent: ${calls.join(', ')}`)
    const subagent = this.subagents.get(parentId)
    if (!subagent) return
    // An answer comes in parts, one for each block.
    if (answer !== subagent.answer) subagent.requests++
    subagent.answer = answer
    if (subagent.requests < this.settings.maxStepsPerTurn || !calls.length) return
    this.subagents.delete(parentId)
    this.host.notice('warn', `Stopped a subagent after ${subagent.requests} model requests, as many as a lane may make in one turn.`)
    void this.q?.stopTask(subagent.task).catch(() => {})
  }

  private onToolResults(content: unknown, structured: unknown): void {
    if (!Array.isArray(content)) return
    const results = (content as ContentBlock[]).filter((block) => block.type === 'tool_result' && block.tool_use_id)
    for (const block of results) {
      const itemId = this.toolItems.get(block.tool_use_id!)
      if (!itemId) continue
      this.openTools.delete(block.tool_use_id!)
      const denied = this.denied.has(block.tool_use_id!)
      // The structured result (a diff for edits) belongs to a lone result.
      const display = results.length === 1 ? (displayIn(structured) ?? displayFor(structured)) : undefined
      this.host.patchItem(itemId, {
        status: denied ? 'denied' : block.is_error ? 'error' : 'done',
        result: resultText(block.content),
        isError: Boolean(block.is_error),
        permission: undefined,
        display
      })
    }
    if (results.length === 0) return
    this.host.setPhase('append')
    this.host.setStatus('requesting')
  }

  /** What the model does, or a subagent of its own. */
  private noteCalls(content: ContentBlock[]): void {
    for (const { type, id, name = '', input } of content) {
      if (type === 'tool_use' && id) this.calls.set(id, { name: plainName(name), input: (input ?? {}) as Record<string, unknown> })
    }
  }

  /** What came of it: which files it changed, which pages it opened, and how the tests came out. */
  private noteResults(content: unknown, structured: unknown): void {
    if (!Array.isArray(content)) return
    const started = this.quietSince
    for (const { type, tool_use_id: id = '', is_error: isError, content: said } of content as ContentBlock[]) {
      const call = this.calls.get(id)
      if (type !== 'tool_result' || !call) continue
      this.calls.delete(id)
      const { name, input } = call
      const output = resultText(said)
      const display = isError && name !== 'Bash' ? undefined : (displayIn(structured) ?? this.displayOf(name, input, output, isError))
      if (display?.kind === 'diff') this.edits++
      if (display) this.checked = this.checked.then(() => this.checks.after(input, { content: output, display }, started))
      else if (name === 'Bash' && this.denied.has(id)) this.checked = this.checked.then(() => this.checks.tests.settle(String(input['command'])))
    }
    this.quietSince = Date.now()
  }

  /** A change to a file, or a command that ran. Claude Code gives a failed one its exit code, and one that did not run none. */
  private displayOf(name: string, input: Record<string, unknown>, output: string, failed?: boolean): ToolDisplay | undefined {
    if (name === 'Bash') {
      const exitCode = failed ? /^Exit code (\d+)/.exec(output)?.[1] : 0
      return exitCode === undefined ? undefined : { kind: 'command', exitCode: Number(exitCode), durationMs: 0 }
    }
    const path = /^(Write|(Multi|Notebook)?Edit)$/.test(name) && inProject(this.workdir.path, String(input['file_path'] ?? input['notebook_path']))
    return path ? { kind: 'diff', path, patch: '', added: 0, removed: 0 } : undefined
  }

  /** What the model has to check its work with. */
  private get means(): Means {
    return { open: process.versions.electron !== undefined, run: this.mode !== 'plan' }
  }

  /** The tools of an answer are done. What to tell the model before its next request, if the turn's end is near. */
  private async nearTheEnd(calls: string[]): Promise<string | undefined> {
    const { turn } = this
    if (!turn) return
    const step = turn.requests + 1
    const left = this.settings.maxStepsPerTurn - turn.requests
    if (left !== WRAP_UP_LEFT && left !== 1) return
    // The results come before the hook, but not by the same way. One that got lost is not worth more than a second.
    for (let i = 0; i < 100 && calls.some((id) => this.calls.has(id)); i++) await sleep(10)
    await this.checked
    if (turn !== this.turn || turn.interrupted || turn.ended) return
    const begun = this.edits > turn.editsBefore || this.checks.tests.changes
    const done = this.mode === 'plan' ? 'plan' : begun ? 'begun' : 'nothing'
    const [text, notice] = endIsNear(left, done, this.checks.unchecked(this.means), ALL_AT_ONCE)!
    this.host.notice('info', notice)
    this.host.trace({ kind: 'note', step, title: `Reminder added to request #${step}`, summary: text, data: { text } })
    return `[CTB Code: ${text}]`
  }

  private onResult(m: Extract<SDKMessage, { type: 'result' }>): void {
    const turn = this.turn
    // A server of your own may have given up in the middle of the last answer.
    // To Claude Code that is an answer like any other.
    const aborted = m.subtype === 'success' && this.profile.baseUrl ? abortIn(m.result) : ''
    const failed = m.subtype === 'success' && (m.is_error || aborted !== '')
    const atLimit = m.subtype === 'error_max_turns'
    if (turn?.ended) {
      // It has been said.
    } else if (atLimit && !turn?.interrupted) {
      this.host.notice('warn', stoppedAfter(this.settings.maxStepsPerTurn))
    } else if (m.subtype !== 'success' && !turn?.interrupted) {
      const errors = (m as { errors?: string[] }).errors
      this.host.notice('error', `Claude Code ended the turn with ${m.subtype}${errors?.length ? `: ${errors.join('; ')}` : ''}.`)
    } else if (failed && m.result) {
      this.sayError(aborted ? `The server gave up in the middle of this answer: ${aborted}` : m.result)
    }
    if (turn?.interrupted) this.host.notice('warn', 'Interrupted.')
    this.host.trace({
      kind: 'sdk',
      title: `Result: ${m.subtype}, ${m.num_turns} turns`,
      summary: `Claude Code's own count: $${m.total_cost_usd.toFixed(4)} · ${m.duration_ms} ms (API ${m.duration_api_ms} ms)`,
      data: m
    })
    const awayMs = turn ? Math.round(this.awayMs - turn.awayBefore) : 0
    const stats: TurnStats | null = turn
      ? {
          steps: turn.requests,
          toolCalls: turn.toolCalls,
          inputTokens: turn.usage.inputTokens,
          outputTokens: turn.usage.outputTokens,
          cacheReadTokens: turn.usage.cacheReadTokens,
          cacheWriteTokens: turn.usage.cacheWriteTokens,
          reasoningTokens: 0,
          costUsd: turn.costUsd,
          durationMs: Date.now() - turn.started,
          ...(awayMs ? { awayMs } : {}),
          stopReason: turn.ended ? turn.ended : failed ? 'error' : turn.interrupted ? 'interrupted' : atLimit ? 'max_steps' : (m.stop_reason ?? m.subtype)
        }
      : null
    this.finishTurn(stats)
    void this.refreshContext()
  }

  private finishTurn(stats: TurnStats | null): void {
    const turn = this.turn
    this.turn = null
    this.closeBlocks()
    // Calls still open when a turn ends never got a result: interrupted.
    for (const callId of this.openTools) {
      const itemId = this.toolItems.get(callId)
      if (itemId) this.host.patchItem(itemId, { status: 'interrupted', inputPreview: undefined, permission: undefined })
    }
    this.openTools.clear()
    this.calls.clear()
    this.toolItems.clear()
    this.denied.clear()
    turn?.resolve(stats)
  }

  /** Ask Claude Code how full its context window is, and with what. */
  private async refreshContext(): Promise<void> {
    if (!this.q) return
    try {
      const usage = await this.q.getContextUsage()
      this.host.setContextWindow(usage.maxTokens)
      this.host.setContextUsed(usage.totalTokens)
      this.host.trace({
        kind: 'context',
        title: `Claude Code's context: ${usage.totalTokens} of ${usage.maxTokens} tokens (${Math.round(usage.percentage)}%)`,
        // 'used' rows fill the window; 'deferred' tool schemas and the
        // compaction 'buffer' are listed by Claude Code but not counted.
        summary:
          usage.categories
            .filter((c) => c.tokens > 0 && c.kind === 'used')
            .map((c) => `${c.name} ${c.tokens}`)
            .join(' · ') +
          (usage.categories.some((c) => c.tokens > 0 && (c.kind === 'deferred' || c.kind === 'buffer'))
            ? ` (not counted: ${usage.categories
                .filter((c) => c.tokens > 0 && (c.kind === 'deferred' || c.kind === 'buffer'))
                .map((c) => `${c.name} ${c.tokens}`)
                .join(' · ')})`
            : ''),
        data: { categories: usage.categories, memoryFiles: usage.memoryFiles, model: usage.model }
      })
    } catch {
      /* older CLIs do not answer this request */
    }
  }

  private addToolItem(callId: string, name: string, input: unknown, status: 'streaming' | 'pending' | 'awaiting_permission'): string {
    const id = this.host.newId()
    this.host.addItem({ kind: 'tool', id, callId, name: plainName(name), input, status })
    this.toolItems.set(callId, id)
    this.openTools.add(callId)
    return id
  }

  // ── the child process, with a tap on its stdio ─────────────────────────────

  private spawnHarness(options: SpawnOptions): SpawnedProcess {
    const child = spawn(options.command, options.args, {
      cwd: options.cwd,
      env: options.env as NodeJS.ProcessEnv,
      signal: options.signal,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.host.trace({
      kind: 'protocol',
      title: `Started ${basename(options.command)} (pid ${child.pid ?? '?'})`,
      summary: 'The SDK and Claude Code now talk in JSON lines over stdin/stdout.',
      data: { command: options.command, args: options.args, cwd: options.cwd }
    })

    const stdout = new PassThrough()
    let outBuffer = ''
    // A character may arrive in two parts.
    const decoder = new StringDecoder('utf8')
    child.stdout.on('data', (chunk: Buffer) => {
      stdout.write(chunk)
      outBuffer += decoder.write(chunk)
      let nl: number
      while ((nl = outBuffer.indexOf('\n')) >= 0) {
        this.tapLine('in', outBuffer.slice(0, nl))
        outBuffer = outBuffer.slice(nl + 1)
      }
    })
    child.stdout.on('end', () => stdout.end())
    child.stdout.on('error', (error) => stdout.destroy(error))

    let inBuffer = ''
    const stdin = new Writable({
      write: (chunk: Buffer | string, _encoding, callback) => {
        inBuffer += chunk.toString()
        let nl: number
        while ((nl = inBuffer.indexOf('\n')) >= 0) {
          this.tapLine('out', inBuffer.slice(0, nl))
          inBuffer = inBuffer.slice(nl + 1)
        }
        if (child.stdin.destroyed) return callback()
        child.stdin.write(chunk, (error) => callback(error ?? undefined))
      },
      final: (callback) => {
        child.stdin.end()
        callback()
      }
    })
    child.stdin.on('error', () => {
      /* the process is gone; the SDK notices through 'exit' */
    })
    child.stderr.on('data', (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-4000)
    })
    child.on('exit', (code, signal) => {
      this.host.trace({ kind: 'protocol', title: `Claude Code exited (${signal ?? `code ${code}`})`, data: { code, signal, stderr: this.stderrTail.slice(-2000) } })
    })

    return {
      stdin,
      stdout,
      get killed() {
        return child.killed
      },
      get exitCode() {
        return child.exitCode
      },
      get signalCode() {
        return child.signalCode
      },
      kill: (signal: NodeJS.Signals) => child.kill(signal),
      on: (event: string, listener: (...args: any[]) => void) => void child.on(event, listener),
      once: (event: string, listener: (...args: any[]) => void) => void child.once(event, listener),
      off: (event: string, listener: (...args: any[]) => void) => void child.off(event, listener)
    } as SpawnedProcess
  }

  /** Record one protocol line. Those that come with every token or so are only counted. */
  private tapLine(direction: 'in' | 'out', line: string): void {
    if (!line.trim()) return
    let message: Record<string, any>
    try {
      message = JSON.parse(line)
    } catch {
      this.host.trace({ kind: 'protocol', title: direction === 'in' ? '◀ (not JSON)' : '▶ (not JSON)', data: line.slice(0, 2000) })
      return
    }
    const progress = [message['type'], message['subtype']].find((type) => type === 'stream_event' || type === 'thinking_tokens')
    if (progress) {
      this.skippedLines.set(progress, (this.skippedLines.get(progress) ?? 0) + 1)
      return
    }
    if (message['type'] === 'keep_alive') return
    const sub = message['request']?.subtype ?? message['response']?.subtype ?? message['subtype'] ?? ''
    const skipped = [...this.skippedLines].map(([type, lines]) => `${lines} ${type}`).join(' and ')
    this.skippedLines.clear()
    this.host.trace({
      kind: 'protocol',
      title: `${direction === 'in' ? '◀ Claude Code → SDK' : '▶ SDK → Claude Code'}: ${message['type']}${sub ? ` / ${sub}` : ''}`,
      summary: skipped ? `after ${skipped} lines (tokens as they arrived; not shown one by one)` : undefined,
      data: message
    })
  }
}

export function toUsage(raw: RawUsage | undefined): Usage {
  const hour = raw?.cache_creation?.ephemeral_1h_input_tokens
  return {
    inputTokens: raw?.input_tokens ?? 0,
    outputTokens: raw?.output_tokens ?? 0,
    cacheReadTokens: raw?.cache_read_input_tokens ?? 0,
    cacheWriteTokens: raw?.cache_creation_input_tokens ?? 0,
    ...(hour ? { cacheWrite1hTokens: hour } : {}),
    reasoningTokens: 0
  }
}

/**
 * message_delta repeats some of message_start's counts, and has the last word:
 * Ollama begins with an estimate of the whole prompt, and says only at the end
 * how much of it was new and how much came from its cache.
 */
export function mergeUsage(start: Usage, delta: Usage): Usage {
  const hour = delta.cacheWrite1hTokens || start.cacheWrite1hTokens
  return {
    inputTokens: delta.inputTokens || start.inputTokens,
    outputTokens: delta.outputTokens || start.outputTokens,
    cacheReadTokens: delta.cacheReadTokens || start.cacheReadTokens,
    cacheWriteTokens: delta.cacheWriteTokens || start.cacheWriteTokens,
    ...(hour ? { cacheWrite1hTokens: hour } : {}),
    reasoningTokens: 0
  }
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part: { type?: string; text?: string }) => (part.type === 'text' ? (part.text ?? '') : `[${part.type ?? 'content'}]`))
      .join('\n')
  }
  return content == null ? '' : JSON.stringify(content)
}

function describeInput(toolName: string, input: Record<string, unknown>): string | undefined {
  if (typeof input['command'] === 'string') return input['command']
  if (toolName === 'ExitPlanMode' && typeof input['plan'] === 'string') return input['plan']
  if (typeof input['file_path'] === 'string') return input['file_path']
  const json = JSON.stringify(input, null, 2)
  return json.length > 1500 ? json.slice(0, 1500) + '…' : json
}

/** Claude Code returns edits as structured hunks; turn them into a unified diff. */
function displayFor(structured: unknown): ToolDisplay | undefined {
  const s = structured as { filePath?: string; structuredPatch?: { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }[] } | null
  if (!s || typeof s !== 'object' || !Array.isArray(s.structuredPatch) || !s.filePath) return undefined
  let added = 0
  let removed = 0
  const hunks = s.structuredPatch.map((h) => {
    for (const line of h.lines) {
      if (line.startsWith('+')) added++
      else if (line.startsWith('-')) removed++
    }
    return `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@\n${h.lines.join('\n')}`
  })
  return { kind: 'diff', path: s.filePath, patch: hunks.join('\n'), added, removed }
}
