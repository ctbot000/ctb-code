import type {
  Effort,
  LaneStatus,
  LoopPhase,
  PendingGate,
  PermissionPrompt,
  PermissionResponse,
  Pricing,
  TodoItem,
  TraceEntry,
  TranscriptItem,
  TurnStats,
  Usage
} from '@shared/types'
import { addUsage, costOf, emptyUsage } from '@shared/models'
import type { Provider, StreamSink, ToolSpec, ModelResponse } from '../providers/types'
import { ProviderError } from '../providers/types'
import { clip, FileState, toolSpec, ToolError, type Tool } from '../tools/types'
import {
  estimateMessageTokens,
  estimateTokens,
  textOf,
  toolCallsOf,
  userText,
  type Block,
  type Message,
  type ToolCallBlock,
  type ToolResultBlock
} from './conversation'
import type { PermissionGate } from './permissions'

// ─────────────────────────────────────────────────────────────────────────────
// THE AGENT LOOP
//
// A language model cannot open a file or run a command. All it can do is
// answer a request with text, and — when it was offered tools — ask for a
// tool to be called. The agent is the program around it that turns those asks
// into actions:
//
//     ┌──────────────────────────────────────────────────────────────┐
//     │ 1. compose  system prompt + whole conversation + tool schemas│
//     │ 2. request  send it to the model                             │
//     │ 3. stream   show the answer as it arrives                    │
//     │ 4. parse    did the model ask for tools?  ── no ──▶ done     │
//     │ 5. permit   may each call run? (rules, mode, or ask the user)│
//     │ 6. execute  run the tools                                    │
//     │ 7. append   add the results to the conversation, go to 1     │
//     └──────────────────────────────────────────────────────────────┘
//
// The model never "remembers" anything between iterations: each request
// re-sends the entire conversation, which only grows. That is why context
// windows, prompt caching and compaction matter so much to agents.
// ─────────────────────────────────────────────────────────────────────────────

/** How the loop talks to the rest of the app (the UI, the inspector, you). */
export interface LoopHost {
  newId(): string
  addItem(item: TranscriptItem): void
  patchItem(id: string, patch: Partial<TranscriptItem>): void
  appendText(id: string, field: 'text' | 'inputPreview', text: string): void
  setStatus(status: LaneStatus, detail?: string): void
  setPhase(phase: LoopPhase): void
  /** Tells the wire tap which model request the HTTP traffic belongs to. */
  setStep(step: number): void
  trace(entry: Omit<TraceEntry, 'id' | 'seq' | 'at'>): void
  usage(usage: Usage, contextUsed: number, costUsd: number): void
  askPermission(itemId: string, prompt: Omit<PermissionPrompt, 'requestId'>): Promise<PermissionResponse>
  /** In step mode, waits until you press Step; otherwise returns at once. */
  gate(kind: PendingGate['kind'], title: string, data: unknown): Promise<void>
  setTodos(todos: TodoItem[]): void
  /** The provider learned the real context window (Ollama clamps it to the model's maximum). */
  setContextWindow(tokens: number): void
}

export interface LoopConfig {
  provider: Provider
  tools: Tool<any>[]
  cwd: string
  system: () => string
  gate: PermissionGate
  maxSteps: number
  maxTokens: number
  contextWindow: number
  effort?: Effort
  pricing?: Pricing
  env: NodeJS.ProcessEnv
  /**
   * Whether old tool results may be shortened when the window fills up.
   * Providers that sign or preserve reasoning (Claude, GLM) need the history
   * unchanged, so for them we only compact between turns.
   */
  canTrimHistory: boolean
}

const SUMMARY_PROMPT =
  'Summarize this conversation so you can continue the work later without it. Include: the user\'s goal, ' +
  'key decisions, files read or changed (with paths), commands run and their results, what is done, and what ' +
  'is left. Be specific and concise. Reply with the summary only; do not call any tool.'

export class AgentLoop {
  history: Message[] = []
  private readonly fileState = new FileState()
  private readonly specs: ToolSpec[]
  private lastPromptTokens = 0
  private prepared = false
  private lastSystemPrompt = ''
  /** Tool items the current answer created while it streamed, in order. */
  private streamedToolItems: string[] = []

  constructor(
    private readonly config: LoopConfig,
    private readonly host: LoopHost
  ) {
    this.specs = config.tools.map(toolSpec)
  }

  /** The longest tool result we hand back, scaled to the model's window. */
  get maxResultChars(): number {
    return Math.max(3000, Math.min(60_000, Math.floor(this.config.contextWindow * 3.5 * 0.15)))
  }

  /** Run one user turn to completion: as many model requests as it takes. */
  async runTurn(prompt: string, signal: AbortSignal): Promise<TurnStats> {
    const started = Date.now()
    const stats: TurnStats = {
      steps: 0,
      toolCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      costUsd: 0,
      durationMs: 0,
      stopReason: ''
    }
    let turnUsage = emptyUsage()

    try {
      await this.prepare()
      // Between turns is the safe moment to shrink a long conversation.
      if (this.lastPromptTokens > this.config.contextWindow * 0.8) await this.compact(signal, 'auto')
      this.history.push(userText(prompt))

      for (let step = 1; ; step++) {
        if (step > this.config.maxSteps) {
          this.notice('warn', `Stopped after ${this.config.maxSteps} model requests in one turn. Send "continue" to let it go on.`)
          stats.stopReason = 'max_steps'
          break
        }
        this.host.setStep(step)

        // 1. COMPOSE: the same system prompt and tools every time, plus the
        //    conversation so far. Nothing else carries over between requests.
        this.host.setPhase('compose')
        const system = this.config.system()
        this.traceSystemPrompt(system)
        if (this.config.canTrimHistory) this.trimOldToolResults(system)
        const request = {
          system,
          messages: this.history,
          tools: this.specs,
          maxTokens: this.config.maxTokens,
          effort: this.config.effort
        }
        await this.host.gate('before_request', `Request #${step} to ${this.config.provider.model}`, {
          endpoint: this.config.provider.endpoint(),
          body: this.config.provider.buildBody(request)
        })

        // 2 + 3. REQUEST and STREAM.
        const response = await this.callModel({ ...request, signal }, signal, step)
        stats.steps++
        turnUsage = addUsage(turnUsage, response.usage)
        const promptTokens = response.usage.inputTokens + response.usage.cacheReadTokens + response.usage.cacheWriteTokens
        // Ollama reports only the tokens it had to evaluate (not its cached
        // prefix), so never let the meter fall below our own estimate.
        this.lastPromptTokens = Math.max(
          promptTokens + response.usage.outputTokens,
          estimateTokens(system) + estimateTokens(JSON.stringify(this.specs)) + estimateMessageTokens(this.history)
        )
        this.host.usage(response.usage, this.lastPromptTokens, costOf(this.config.pricing, response.usage))

        // 4. PARSE: keep the answer in the conversation, then look for tool calls.
        this.host.setPhase('parse')
        this.history.push(response.message)
        for (const note of response.notes) this.notice('warn', note)
        const calls = toolCallsOf(response.message)
        this.host.trace({
          kind: 'note',
          step,
          title: `Answer #${step}: ${response.rawStopReason}${calls.length ? `, ${calls.length} tool call${calls.length > 1 ? 's' : ''}` : ''}`,
          summary: `${response.servedBy} · in ${promptTokens} / out ${response.usage.outputTokens} tokens`,
          data: { stopReason: response.rawStopReason, usage: response.usage, servedBy: response.servedBy, blocks: response.message.blocks }
        })

        if (response.stopReason === 'refusal') {
          this.notice('error', 'The model declined to continue (stop reason: refusal).')
          stats.stopReason = 'refusal'
          break
        }
        if (calls.length === 0) {
          // No tool calls: the model considers the task done (or is asking you something).
          if (response.stopReason === 'max_tokens') this.notice('warn', 'The answer was cut off at the output token limit.')
          const said = textOf(response.message).trim()
          if (!said && response.stopReason !== 'max_tokens') {
            this.notice('warn', 'The model ended its turn without saying anything.')
          } else if (announcesAction(said)) {
            // The loop only continues when the model calls a tool; words are not actions.
            this.notice(
              'info',
              'The model said what it would do next, but made no tool call, so the loop ended here. ' +
                'Small models often do this. Reply "go ahead" to give it another turn.'
            )
          }
          stats.stopReason = response.rawStopReason
          break
        }

        // 5 + 6. PERMIT and EXECUTE every requested call.
        const results = await this.runTools(calls, response, signal, step)
        stats.toolCalls += calls.length

        // 7. APPEND the results as the next user message, and go round again.
        this.host.setPhase('append')
        this.history.push({ role: 'user', blocks: results })
      }
    } catch (error) {
      if (signal.aborted || isAbort(error)) {
        stats.stopReason = 'interrupted'
        this.notice('warn', 'Interrupted.')
      } else {
        stats.stopReason = 'error'
        const message = error instanceof Error ? error.message : String(error)
        const hint = error instanceof ProviderError && error.hint ? `\n${error.hint}` : ''
        this.notice('error', message + hint)
        this.host.trace({ kind: 'error', title: 'Turn failed', summary: message, data: { message, hint } })
      }
      this.repairHistory()
    } finally {
      this.host.setPhase('done')
    }

    stats.inputTokens = turnUsage.inputTokens
    stats.outputTokens = turnUsage.outputTokens
    stats.cacheReadTokens = turnUsage.cacheReadTokens
    stats.cacheWriteTokens = turnUsage.cacheWriteTokens
    stats.reasoningTokens = turnUsage.reasoningTokens
    stats.costUsd = costOf(this.config.pricing, turnUsage)
    stats.durationMs = Date.now() - started
    return stats
  }

  private async prepare(): Promise<void> {
    if (this.prepared) return
    const notes = (await this.config.provider.prepare?.()) ?? []
    this.prepared = true
    for (const note of notes) this.notice('info', note)
    const window = this.config.provider.contextWindow
    if (window && window !== this.config.contextWindow) {
      this.config.contextWindow = window
      this.host.setContextWindow(window)
    }
  }

  /** Send one request, streaming the answer into the transcript. Retries what is worth retrying. */
  private async callModel(
    request: Parameters<Provider['stream']>[0],
    signal: AbortSignal,
    step: number
  ): Promise<ModelResponse> {
    for (let attempt = 0; ; attempt++) {
      this.host.setPhase('request')
      this.host.setStatus('requesting', `request #${step}`)
      const view = new StreamView(this.host, (itemId) => this.streamedToolItems.push(itemId))
      const started = performance.now()
      try {
        const response = await this.config.provider.stream(request, view)
        view.finish(response)
        this.host.trace({
          kind: 'note',
          step,
          title: `Streamed answer #${step} in ${Math.round(performance.now() - started)} ms`,
          summary: view.firstByteMs !== null ? `first token after ${Math.round(view.firstByteMs - started)} ms` : undefined,
          durationMs: performance.now() - started
        })
        return response
      } catch (error) {
        view.abandon()
        this.streamedToolItems = []
        if (signal.aborted || isAbort(error)) throw error
        const retryable = error instanceof ProviderError ? error.retryable : isMalformedStream(error)
        if (!retryable || attempt >= 2) throw error
        const wait = 2000 * (attempt + 1)
        this.notice('warn', `Request failed (${error instanceof Error ? error.message : String(error)}); retrying in ${wait / 1000} s.`)
        await sleep(wait, signal)
      }
    }
  }

  /** Steps 5 and 6: gate and run each call. Read-only calls in a row run in parallel. */
  private async runTools(calls: ToolCallBlock[], response: ModelResponse, signal: AbortSignal, step: number): Promise<ToolResultBlock[]> {
    const itemIds = this.itemIdsFor(calls)
    const results: ToolResultBlock[] = new Array(calls.length)

    // A call cut off by the output limit may parse as a valid, truncated object.
    // Never run it; tell the model instead.
    if (response.stopReason === 'max_tokens') {
      calls.forEach((call, i) => {
        const content = 'The answer hit the output token limit before this call was complete, so it was not run. Try again in smaller steps (for example, write a long file in parts).'
        this.host.patchItem(itemIds[i]!, { status: 'error', result: content, isError: true })
        results[i] = { type: 'tool_result', callId: call.id, name: call.name, content, isError: true }
      })
      return results
    }

    let i = 0
    while (i < calls.length) {
      // Group consecutive read-only calls; run anything else on its own.
      const batch = [i]
      while (isReadOnly(this.config.tools, calls[batch[0]!]!) && i + batch.length < calls.length && isReadOnly(this.config.tools, calls[i + batch.length]!)) {
        batch.push(i + batch.length)
      }
      await Promise.all(batch.map(async (k) => (results[k] = await this.runOne(calls[k]!, itemIds[k]!, signal, step))))
      i += batch.length
    }
    return results
  }

  private async runOne(call: ToolCallBlock, itemId: string, signal: AbortSignal, step: number): Promise<ToolResultBlock> {
    const fail = (content: string, status: 'error' | 'denied' = 'error', decision?: string): ToolResultBlock => {
      this.host.patchItem(itemId, { status, result: content, isError: true, ...(decision ? { decision } : {}) })
      this.host.trace({ kind: 'tool', step, title: `${call.name} ${status}`, summary: content.slice(0, 200), data: { input: call.input, result: content } })
      return { type: 'tool_result', callId: call.id, name: call.name, content, isError: true }
    }
    this.host.patchItem(itemId, { input: call.input, inputPreview: undefined, status: 'pending', recovered: call.recovered })
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')

    if (call.parseError) return fail(`Invalid tool call: ${call.parseError}. Send the call again with valid JSON arguments.`)
    const tool = this.config.tools.find((t) => t.name === call.name) ?? this.config.tools.find((t) => t.name.toLowerCase() === call.name.toLowerCase())
    if (!tool) return fail(`There is no tool named "${call.name}". Available tools: ${this.config.tools.map((t) => t.name).join(', ')}.`)

    // The model's arguments are untrusted: check them against the schema.
    const parsed = tool.schema.safeParse(call.input)
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(input)'}: ${issue.message}`).join('; ')
      return fail(`Invalid input for ${tool.name}: ${issues}. Fix the arguments and call it again.`)
    }
    const input = parsed.data as Record<string, unknown>
    this.host.patchItem(itemId, { name: tool.name })

    // 5. PERMIT
    this.host.setPhase('permission')
    const decision = await this.config.gate.check(tool, input, (prompt) => {
      this.host.setStatus('awaiting_permission', `${tool.name} ${tool.summarize(input)}`)
      this.host.patchItem(itemId, { status: 'awaiting_permission' })
      return this.host.askPermission(itemId, prompt)
    })
    this.host.trace({
      kind: 'permission',
      step,
      title: `${decision.allow ? 'Allowed' : 'Denied'} ${tool.name}: ${decision.reason}`,
      data: { tool: tool.name, input, decision }
    })
    this.host.patchItem(itemId, { decision: decision.reason, permission: undefined })
    if (!decision.allow) return fail(decision.message ?? 'Denied.', 'denied', decision.reason)

    await this.host.gate('before_tool', `Run ${tool.name} ${tool.summarize(input)}`, { tool: tool.name, input })

    // 6. EXECUTE
    this.host.setPhase('execute')
    this.host.setStatus('running_tool', `${tool.name} ${tool.summarize(input)}`)
    this.host.patchItem(itemId, { status: 'running' })
    const started = Date.now()
    try {
      const result = await tool.run(input, {
        cwd: this.config.cwd,
        signal,
        fileState: this.fileState,
        maxResultChars: this.maxResultChars,
        env: this.config.env,
        setTodos: (todos) => this.host.setTodos(todos)
      })
      const durationMs = Date.now() - started
      const content = clip(result.content, this.maxResultChars)
      this.host.patchItem(itemId, {
        status: result.isError ? 'error' : 'done',
        result: content,
        isError: result.isError,
        durationMs,
        display: result.display
      })
      this.host.trace({
        kind: 'tool',
        step,
        title: `${tool.name} ${tool.summarize(input)}`,
        summary: `${result.isError ? 'error' : 'ok'} · ${durationMs} ms · ${content.length} chars back to the model`,
        data: { input, result: content },
        durationMs
      })
      return { type: 'tool_result', callId: call.id, name: tool.name, content, ...(result.isError ? { isError: true } : {}) }
    } catch (error) {
      if (signal.aborted) throw error
      const message = error instanceof ToolError ? error.message : `${tool.name} failed: ${error instanceof Error ? error.message : String(error)}`
      return fail(message)
    }
  }

  /** Find each call's transcript item (created while streaming), or create one. */
  private itemIdsFor(calls: ToolCallBlock[]): string[] {
    const streamed = [...this.streamedToolItems]
    this.streamedToolItems = []
    return calls.map((call) => {
      if (!call.recovered && streamed.length) return streamed.shift()!
      const id = this.host.newId()
      this.host.addItem({ kind: 'tool', id, callId: call.id, name: call.name, input: call.input, status: 'pending', recovered: call.recovered })
      return id
    })
  }
  /**
   * Shrink the oldest tool results when the conversation nears the window.
   * The calls and their order stay intact; only bulky outputs become stubs.
   */
  private trimOldToolResults(system: string): void {
    const budget = this.config.contextWindow
    const fixed = estimateTokens(system) + estimateTokens(JSON.stringify(this.specs))
    let total = fixed + estimateMessageTokens(this.history)
    if (total < budget * 0.7) return
    const protect = this.history.length - 4 // leave the latest exchanges alone
    let trimmed = 0
    for (let m = 0; m < protect && total > budget * 0.5; m++) {
      const message = this.history[m]!
      if (message.role !== 'user') continue
      message.blocks = message.blocks.map((block): Block => {
        if (block.type !== 'tool_result' || block.content.length < 400 || total <= budget * 0.5) return block
        const stub = `[Earlier output of ${block.name} removed to save context (${block.content.length} characters). Run it again if you need it.]`
        total -= estimateTokens(block.content) - estimateTokens(stub)
        trimmed++
        return { ...block, content: stub }
      })
    }
    if (trimmed) {
      this.notice('info', `Context nearly full: replaced ${trimmed} old tool result(s) with short stubs.`)
      this.host.trace({ kind: 'context', title: `Trimmed ${trimmed} old tool results`, summary: `~${total} tokens now, window ${budget}` })
    }
  }

  /** Replace the conversation with a summary written by the model itself. */
  async compact(signal: AbortSignal, trigger: 'auto' | 'manual'): Promise<void> {
    if (this.history.length === 0) return
    this.host.setStatus('compacting')
    this.host.setPhase('compose')
    const before = this.lastPromptTokens || estimateMessageTokens(this.history)
    this.notice('info', `Compacting the conversation (${trigger}): asking the model to summarize it…`)
    const response = await this.config.provider.stream(
      {
        system: this.config.system(),
        messages: [...this.history, userText(SUMMARY_PROMPT)],
        tools: this.specs,
        maxTokens: Math.min(8000, this.config.maxTokens),
        effort: 'low',
        signal
      },
      SILENT_SINK
    )
    const summary = textOf(response.message).trim()
    if (!summary) throw new Error('Compaction failed: the model returned no summary.')
    this.history = [userText(`[This conversation was compacted to save context. Summary of the work so far:]\n\n${summary}`)]
    this.lastPromptTokens = estimateMessageTokens(this.history)
    this.host.usage(response.usage, this.lastPromptTokens, costOf(this.config.pricing, response.usage))
    this.notice('info', `Compacted: ~${before} tokens of conversation became a ~${this.lastPromptTokens}-token summary.`)
    this.host.trace({ kind: 'context', title: `Compacted conversation (${trigger})`, summary: `${before} → ${this.lastPromptTokens} tokens`, data: { summary } })
  }

  /** After an interrupt or error, make sure every tool call has a result. */
  private repairHistory(): void {
    const last = this.history.at(-1)
    if (last?.role !== 'assistant') return
    const calls = toolCallsOf(last)
    if (calls.length === 0) return
    this.history.push({
      role: 'user',
      blocks: [
        ...calls.map((call): Block => ({ type: 'tool_result', callId: call.id, name: call.name, content: 'Not run: the turn was interrupted.', isError: true })),
        { type: 'text', text: '[The user interrupted this turn.]' }
      ]
    })
  }

  private traceSystemPrompt(system: string): void {
    if (system === this.lastSystemPrompt) return
    this.lastSystemPrompt = system
    this.host.trace({
      kind: 'context',
      title: 'System prompt and tool schemas',
      summary: `~${estimateTokens(system)} tokens of instructions + ~${estimateTokens(JSON.stringify(this.specs))} tokens of tool schemas, re-sent with every request`,
      data: { system, tools: this.specs }
    })
  }

  private notice(level: 'info' | 'warn' | 'error', text: string): void {
    this.host.addItem({ kind: 'notice', id: this.host.newId(), level, text })
  }

}

/**
 * Turns streamed pieces into transcript items. A new item starts whenever the
 * kind of content changes, so text, thinking and tool calls appear in the
 * order the model produced them.
 */
class StreamView implements StreamSink {
  firstByteMs: number | null = null
  private current: { kind: 'text' | 'thinking'; id: string } | null = null
  private readonly opened: string[] = []
  private readonly tools = new Map<number, string>()

  constructor(
    private readonly host: LoopHost,
    private readonly onToolItem: (itemId: string) => void
  ) {}

  private mark(): void {
    if (this.firstByteMs === null) {
      this.firstByteMs = performance.now()
      this.host.setPhase('stream')
      this.host.setStatus('streaming')
    }
  }

  private append(kind: 'text' | 'thinking', delta: string): void {
    this.mark()
    if (this.current?.kind !== kind) {
      const id = this.host.newId()
      this.host.addItem(kind === 'text' ? { kind: 'assistant', id, text: '', streaming: true } : { kind: 'thinking', id, text: '', streaming: true })
      this.current = { kind, id }
      this.opened.push(id)
    }
    this.host.appendText(this.current.id, 'text', delta)
  }

  text(delta: string): void {
    this.append('text', delta)
  }

  thinking(delta: string): void {
    this.append('thinking', delta)
  }

  toolCallStart(index: number, callId: string, name: string): void {
    this.mark()
    const id = this.host.newId()
    this.host.addItem({ kind: 'tool', id, callId, name, input: {}, inputPreview: '', status: 'streaming' })
    this.tools.set(index, id)
    this.current = null
    this.onToolItem(id)
  }

  toolCallDelta(index: number, partialJson: string): void {
    const id = this.tools.get(index)
    if (id) this.host.appendText(id, 'inputPreview', partialJson)
  }

  finish(_response: ModelResponse): void {
    for (const id of this.opened) this.host.patchItem(id, { streaming: false })
  }

  abandon(): void {
    for (const id of this.opened) this.host.patchItem(id, { streaming: false })
    for (const id of this.tools.values()) this.host.patchItem(id, { status: 'interrupted', inputPreview: undefined })
  }
}

const SILENT_SINK: StreamSink = { text() {}, thinking() {}, toolCallStart() {}, toolCallDelta() {} }

function isReadOnly(tools: Tool<any>[], call: ToolCallBlock): boolean {
  const tool = tools.find((t) => t.name === call.name)
  return Boolean(tool && (tool.kind === 'read' || tool.kind === 'meta') && !call.parseError)
}

/** "I'll fix this now." at the end of an answer, with no tool call to back it up. */
export function announcesAction(text: string): boolean {
  const last = text.split(/(?<=[.!?:])\s+/).filter(Boolean).slice(-2).join(' ')
  return /\b(I'll|I will|I'm going to|Let me|Let's|Next,? I|Now I)\b/i.test(last) && !/\?\s*$/.test(last)
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError' || /aborted/i.test(error.message))
}

/** A stream that ended mid-answer or with unparseable tool JSON is worth one more try. */
function isMalformedStream(error: unknown): boolean {
  return error instanceof Error && /JSON|terminated|socket|ECONNRESET|premature|stream/i.test(error.message)
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }, { once: true })
  })
}
