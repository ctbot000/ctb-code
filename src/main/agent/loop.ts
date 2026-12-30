import { setTimeout as sleep } from 'node:timers/promises'
import type {
  Effort,
  LaneStatus,
  LoopPhase,
  PendingGate,
  PermissionPrompt,
  PermissionResponse,
  Pricing,
  TodoItem,
  ToolDisplay,
  TraceEntry,
  TranscriptItem,
  TurnStats,
  Usage
} from '@shared/types'
import {
  CUT_OFF_TIMES,
  IDLE_AGAIN,
  IDLE_REQUESTS,
  linesPerCall,
  maxPromptTokens,
  maxReadChars,
  maxResultChars,
  MIN_RESULT_CHARS,
  NOTES_ASKED_AT_MOST,
  NOTES_AT_LEAST,
  NOTES_FOR,
  REREAD_TIMES,
  resultsRoom,
  TRIM_AT,
  TRIM_SPARES,
  TRIM_TO,
  WRAP_UP_LEFT
} from '@shared/loop-limits'
import { addUsage, costOf, emptyUsage } from '@shared/models'
import { PromptSize } from '@shared/prompt-size'
import type { WritingSpeed } from '@shared/writing-speed'
import type { ServerWatch } from '../providers/server-watch'
import type { ModelRequest, ModelResponse, Provider, StreamSink, ToolSpec } from '../providers/types'
import { ContextOverflowError, OutOfMemoryError, ProviderError } from '../providers/types'
import { leftOut } from '../tools/files'
import { clip, FileState, findTool, invalidCall, invalidInput, toolSpec, ToolError, type Tool } from '../tools/types'
import {
  estimateTokens,
  sentChars,
  textOf,
  toolCallsOf,
  userText,
  type AssistantMessage,
  type Block,
  type Message,
  type ToolCallBlock,
  type ToolResultBlock
} from './conversation'
import type { PermissionGate } from './permissions'
import { UnopenedPages } from './pages'
import { UnrunTests } from './tests'
import { checkFirst, fewLeft, gaps, goOn, lastRequest, leftFailing, listed, notesRequest, openSoon, startNow, STEP_NOW, type Done, type Unchecked } from './reminders'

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

/** What a lane says when a turn has made all the requests it may, here and in Claude Code's own loop. */
export const stoppedAfter = (requests: number): string => `Stopped after ${requests} model requests in one turn. Send "continue" to let it go on.`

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
   * Whether old tool results and file writes may be shortened when the window
   * fills up. Providers that sign or preserve reasoning (Claude, GLM) need
   * what they were sent unchanged, so for them we only compact between turns,
   * and cut results that have not gone out yet.
   */
  canTrimHistory: boolean
  /** Tells when a model on a server of your own has become slow. */
  speed?: WritingSpeed | null
  /** Waits for such a server when it is gone. */
  server?: ServerWatch | null
}

const SUMMARY_PROMPT =
  'Summarize this conversation so you can continue the work later without it. Include: the user\'s goal, ' +
  'key decisions, files read or changed (with paths), commands run and their results, what is done, and what ' +
  'is left. Be specific and concise. Reply with the summary only; do not call any tool.'

// Keeping a turn on track. A model cannot see the loop's limits, so the loop
// tells it about them before it runs into them (book/scorecard.md has the
// run that showed why).

// The numbers themselves are in src/shared/loop-limits.ts, where the book's
// figures can show them too.
export { IDLE_REQUESTS, REREAD_TIMES, TRIM_AT, TRIM_TO, WRAP_UP_LEFT } from '@shared/loop-limits'

/** After a server ran out of memory: how long to wait before each new try, in milliseconds. */
const MEMORY_WAITS = [5000, 15_000, 30_000]
/** The smallest window, in tokens, that a server's lack of memory leaves a lane with. In less it could hardly work. */
const SMALLEST_WINDOW = 16_384

export class AgentLoop {
  history: Message[] = []
  readonly fileState = new FileState()
  private readonly specs: ToolSpec[]
  /** The size of the next prompt, from what the server counted in the last one. */
  private readonly size = new PromptSize()
  /** The longest prompt the server has answered, in tokens. */
  private longest = 0
  /** How full the window was when the last answer ended. */
  private lastPromptTokens = 0
  /** The model request under way (0 between turns), for trace entries made while composing it. */
  private step = 0
  private prepared = false
  private lastSystemPrompt = ''
  /** Tool items the current answer created while it streamed, in order. */
  private streamedToolItems: string[] = []
  /** The transcript item of each call in the latest answer, by call id. */
  private itemOf = new Map<string, string>()
  /** This turn's Reads: the line ranges each file returned, to notice the same lines read again. */
  private reads = new Map<string, Array<[number, number]>>()
  /** Files whose re-reading the transcript has already mentioned this turn. */
  private rereadNoticed = new Set<string>()
  /** The request of this turn that last changed a file with Write or Edit (0: none yet). */
  private lastEditStep = 0
  /** The request that last asked the model to start (0: none yet). */
  private nudgedStep = 0
  /** The notes a trim waits for: how often the model was asked for them, and whether they came. */
  private notes = { asked: 0, written: false }
  /** Whether the conversation has notes from an earlier trim. */
  private hasNotes = false
  /** The pages the model has changed and not opened since. */
  private readonly pages: UnopenedPages
  /** The tests that nobody has run since it changed them, or what they test, and those that failed when it last ran them. */
  private readonly tests: UnrunTests

  constructor(
    private readonly config: LoopConfig,
    private readonly host: LoopHost
  ) {
    this.specs = config.tools.map(toolSpec)
    this.pages = new UnopenedPages(config.cwd)
    this.tests = new UnrunTests(config.cwd)
  }

  /** The longest tool result we hand back, scaled to the model's window. */
  get maxResultChars(): number {
    return maxResultChars(this.config.contextWindow)
  }

  /** The most one Read returns: about a tenth of the window, so a small window holds several files. */
  get maxReadChars(): number {
    return maxReadChars(this.config.contextWindow)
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
    const awayBefore = this.awayMs
    /** Answers in a row, up to the last one, that were cut off before they could do anything. */
    let cutOff = 0
    /** Whether the model may think before the next answer. */
    let think = true
    this.reads.clear()
    this.rereadNoticed.clear()
    this.lastEditStep = 0
    this.nudgedStep = 0
    this.pages.startTurn()
    this.tests.startTurn()
    const asked = userText(prompt)
    /** Whether that is part of the conversation yet. */
    let told = false

    try {
      await this.prepare(signal)
      // Between turns is the safe moment to shrink a long conversation.
      if (this.lastPromptTokens > this.config.contextWindow * 0.8) await this.compact(signal, 'auto')
      this.history.push(asked)
      told = true

      for (let step = 1; ; step++) {
        if (step > this.config.maxSteps) {
          this.notice('warn', stoppedAfter(this.config.maxSteps))
          stats.stopReason = 'max_steps'
          break
        }
        this.host.setStep(step)
        this.step = step
        // A divider in the transcript: what follows came from this request.
        const marker = this.host.newId()
        this.host.addItem({ kind: 'step', id: marker, step })

        // 1. COMPOSE: the same system prompt and tools every time, plus the
        //    conversation so far. Nothing else carries over between requests.
        this.host.setPhase('compose')
        const system = this.config.system()
        this.traceSystemPrompt(system)
        // Before old results go, the model writes down what it needs of them.
        // And for the turn's last answer they can stay, as long as they fit.
        const last = step === this.config.maxSteps
        const noting = !last && this.askForNotes(system, step)
        const starting = step > 1 && this.addReminders(step, noting)
        this.fit(system, this.history, !noting && !last)
        const request = {
          system,
          messages: this.history,
          tools: this.specs,
          maxTokens: this.config.maxTokens,
          effort: this.config.effort,
          // Notes only thought would be lost: a local model's thinking is not sent back to it.
          think: think && !noting && !starting
        }
        await this.host.gate('before_request', `Request #${step} to ${this.config.provider.model}`, {
          endpoint: this.config.provider.endpoint(),
          body: this.config.provider.buildBody(request)
        })

        // 2 + 3. REQUEST and STREAM.
        const { response, durationMs } = await this.callModel({ ...request, signal }, signal, step)
        stats.steps++
        turnUsage = addUsage(turnUsage, response.usage)
        const promptTokens = promptTokensOf(response.usage)
        this.host.patchItem(marker, { ...(promptTokens ? { promptTokens, outputTokens: response.usage.outputTokens } : {}), durationMs })
        // The server's count, or our estimate where its count cannot be the
        // whole prompt (PromptSize.counted).
        this.lastPromptTokens = this.size.tokens(this.promptChars(system, this.history)) + response.usage.outputTokens
        const costUsd = costOf(this.config.pricing, response.usage)
        stats.costUsd += costUsd
        this.host.usage(response.usage, this.lastPromptTokens, costUsd)

        // 4. PARSE: keep the answer in the conversation, then look for tool calls.
        this.host.setPhase('parse')
        for (const note of response.notes) this.notice('warn', note)
        const calls = toolCallsOf(response.message)
        const said = textOf(response.message).trim()
        const noted = (noting || starting) && said.length >= NOTES_AT_LEAST
        if (noted) {
          this.hasNotes = true
          if (noting) this.notes.written = true
        }
        this.host.trace({
          kind: 'note',
          step,
          title: `Answer #${step}: ${response.rawStopReason}${calls.length ? `, ${calls.length} tool call${calls.length > 1 ? 's' : ''}` : ''}`,
          summary: `${response.servedBy} · ${promptTokens ? `in ${promptTokens} / out ${response.usage.outputTokens} tokens` : 'no token counts'}`,
          data: { stopReason: response.rawStopReason, usage: response.usage, servedBy: response.servedBy, blocks: response.message.blocks }
        })

        // An answer that reached its limit did nothing if it was cut off in a
        // tool call, or before it got past thinking. Then ask for less, and go on.
        const cut = response.stopReason === 'max_tokens'
        const lostCall = cut && response.lostCall === true
        cutOff = cut && (calls.length || !said || lostCall) ? cutOff + 1 : 0
        if (cut && !calls.length && (!said || lostCall)) {
          // Thinking alone stays out of the conversation: Claude takes no
          // message that ends in it, and Ollama is never sent any.
          if (said) this.history.push(response.message)
          this.lastPromptTokens -= response.usage.outputTokens
          if (cutOff === CUT_OFF_TIMES) {
            stats.stopReason = 'max_tokens'
            this.notice('warn', keptBeingCutOff(cutOff))
            break
          }
          if (said) this.history.push({ role: 'user', blocks: [] })
          if (lostCall) {
            this.askForShorterCall(step, response.usage.outputTokens)
          } else {
            this.askForOneStep(step, response.usage.outputTokens, think)
            think = false
          }
          continue
        }
        this.history.push(response.message)

        if (response.stopReason === 'refusal') {
          this.notice('error', 'The model declined to continue (stop reason: refusal).')
          stats.stopReason = 'refusal'
          break
        }
        if (noted && !cut && calls.length === 0) {
          // It put into words what it was asked for, and took no step. Those
          // words were the loop's wish, so they do not end the turn.
          this.history.push({ role: 'user', blocks: [] })
          // The turn's last request comes with words of its own (addReminders).
          if (step + 1 < this.config.maxSteps) this.remind(step + 1, STEP_NOW, 'The model said what it has learned, but took no step: asked it to go on, or to answer.')
          continue
        }
        if (calls.length === 0 && !cut && this.askToCheck(step)) continue
        if (calls.length === 0) {
          // No tool calls: the model considers the task done (or is asking you something).
          if (cut) {
            const full = this.lastPromptTokens >= this.config.contextWindow - 16
            this.notice('warn', full ? 'The answer was cut off where the context window ends.' : 'The answer was cut off at the output token limit.')
          }
          if (!said) {
            this.notice('warn', 'The model ended its turn without saying anything.')
          } else if (!last && announcesAction(said)) {
            // The loop only continues when the model calls a tool; words are not actions.
            // On the turn's last request it was told to call none.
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
        if (cutOff === CUT_OFF_TIMES) {
          stats.stopReason = 'max_tokens'
          this.notice('warn', keptBeingCutOff(cutOff))
          break
        }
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
        // Kept, a message too long for the window would fail every later one too.
        // But where memory is short, a short message can be answered later.
        const long = error instanceof OutOfMemoryError ? sentChars([asked], () => false) > this.promptChars('', this.history) / 2 : error instanceof ContextOverflowError
        if (long && this.history.at(-1) === asked) {
          this.history.pop()
          this.notice('warn', 'Your message was left out of the conversation, because there is no room for it.')
        }
      }
      this.repairHistory()
      // It ended before it began. Your next message may be a mere "continue".
      if (!told) this.history.push(asked)
    } finally {
      this.step = 0
      this.host.setPhase('done')
    }
    const { unopened, unrun, failedTests } = this.unchecked
    if (unopened.length) this.notice('warn', `Nobody has opened ${listed(unopened)} since the last change, so ${unopened.length > 1 ? 'they' : 'it'} may not work.`)
    for (const fault of this.pages.faults) this.notice('warn', fault)
    if (unrun.length) this.notice('warn', `Nobody has run ${listed(unrun)} since the last change, so ${unrun.length > 1 ? 'they' : 'it'} may not pass.`)
    if (failedTests.length) this.notice('warn', leftFailing(failedTests))

    stats.inputTokens = turnUsage.inputTokens
    stats.outputTokens = turnUsage.outputTokens
    stats.cacheReadTokens = turnUsage.cacheReadTokens
    stats.cacheWriteTokens = turnUsage.cacheWriteTokens
    stats.reasoningTokens = turnUsage.reasoningTokens
    stats.durationMs = Date.now() - started
    const awayMs = Math.round(this.awayMs - awayBefore)
    if (awayMs) stats.awayMs = awayMs
    return stats
  }

  /** How long this lane has waited for its server so far. */
  private get awayMs(): number {
    return this.config.server?.awayMs ?? 0
  }

  /** Have the model's server do something. One of your own that is gone is waited for, and then does it again. */
  private onServer<T>(work: () => Promise<T>, signal: AbortSignal, lost?: () => void): Promise<T> {
    const { server } = this.config
    return server ? server.patiently(work, signal, lost) : work()
  }

  private async prepare(signal: AbortSignal): Promise<void> {
    if (this.prepared) return
    const notes = await this.onServer(async () => (await this.config.provider.prepare?.()) ?? [], signal)
    this.prepared = true
    for (const note of notes) this.notice('info', note)
    const window = this.config.provider.contextWindow
    if (window && window !== this.config.contextWindow) this.setWindow(window)
  }

  private setWindow(tokens: number): void {
    this.config.contextWindow = tokens
    this.host.setContextWindow(tokens)
  }

  /**
   * Send a request, and learn from it: the server's count of the prompt
   * corrects the next estimate. A prompt the window cannot hold is shortened
   * by that count and sent again. That costs little, because the server
   * refuses it before reading it. `trim` is passed on to fit().
   *
   * A server that runs out of memory may have read all of it. The longer a
   * prompt, the more memory it takes, so a long one is shortened, once, and
   * the window is now as large as the prompt that failed. But when a short one
   * fails, something else there has the memory, and only time can help. Some
   * time it needs in any case, to free what the failed request took.
   */
  private async send(request: ModelRequest, sink: StreamSink, trim = true): Promise<ModelResponse> {
    const { contextWindow } = this.config
    let shortened = false
    for (let attempt = 1; ; attempt++) {
      const chars = this.promptChars(request.system, request.messages)
      try {
        const response = await this.onServer(() => this.config.provider.stream(request, sink), request.signal, () => sink.restart())
        this.size.counted(chars, promptTokensOf(response.usage))
        this.longest = Math.max(this.longest, this.size.tokens(chars))
        return response
      } catch (error) {
        if (!(error instanceof ContextOverflowError)) throw error
        const tokens = this.size.tokens(chars)
        if (error instanceof OutOfMemoryError) {
          const wait = MEMORY_WAITS[attempt - 1]
          if (!wait) {
            // It was not the length, then.
            this.setWindow(contextWindow)
            throw error
          }
          if (!shortened && tokens > Math.max(SMALLEST_WINDOW, this.longest / 2)) {
            shortened = true
            this.setWindow(Math.min(tokens, contextWindow))
            this.size.counted(chars, tokens)
            this.notice('info', `${error.message} From here on this lane has a window of ${this.config.contextWindow.toLocaleString('en-US')} tokens. To begin with that next time, set it in this model's profile, in Settings.`)
            this.fit(request.system, request.messages, trim)
          } else {
            this.notice('info', `${error.message} Something else there may be using it. Trying again in ${wait / 1000} s.`)
          }
          sink.restart()
          await sleep(wait, undefined, { signal: request.signal })
          continue
        }
        if (attempt > 3) throw error
        if (error.window && error.window < this.config.contextWindow) this.setWindow(error.window)
        // A server that gives no count has still said that it is over the window.
        this.size.counted(chars, error.promptTokens ?? Math.max(tokens, this.config.contextWindow))
        this.notice('info', `${error.message} Shortening it to fit.`)
        if (!this.fit(request.system, request.messages, trim)) throw error
        sink.restart()
      }
    }
  }

  /** Send one request, streaming the answer into the transcript. Retries what is worth retrying. */
  private async callModel(
    request: Parameters<Provider['stream']>[0],
    signal: AbortSignal,
    step: number
  ): Promise<{ response: ModelResponse; durationMs: number }> {
    for (let attempt = 0; ; attempt++) {
      const asking = () => {
        this.streamedToolItems = []
        this.host.setPhase('request')
        this.host.setStatus('requesting', `request #${step}`)
      }
      asking()
      const view = new StreamView(this.host, (itemId) => this.streamedToolItems.push(itemId), asking)
      const started = performance.now()
      const awayBefore = this.awayMs
      try {
        const response = await this.send(request, view)
        view.finish(response)
        const ended = performance.now()
        // While there is no server, the model takes no time.
        const awayMs = this.awayMs - awayBefore
        const durationMs = ended - started - awayMs
        this.host.trace({
          kind: 'note',
          step,
          title: `Streamed answer #${step} in ${Math.round(durationMs)} ms`,
          summary: view.firstByteMs !== null ? `first token after ${Math.round(view.firstByteMs - started - awayMs)} ms` : undefined,
          durationMs
        })
        const slower = view.firstByteMs !== null && this.config.speed?.add(response.usage.outputTokens, ended - view.firstByteMs)
        if (slower) this.notice('warn', slower)
        return { response, durationMs }
      } catch (error) {
        view.abandon()
        this.streamedToolItems = []
        if (signal.aborted || isAbort(error)) throw error
        const retryable = error instanceof ProviderError ? error.retryable : isMalformedStream(error)
        if (!retryable || attempt >= 2) throw error
        const wait = 2000 * (attempt + 1)
        this.notice('warn', `${asSentence(error)} Trying again in ${wait / 1000} s.`)
        await sleep(wait, undefined, { signal })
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
      const lines = this.linesToAskFor()
      calls.forEach((call, i) => {
        const content = `Not run: the answer was too long, and was cut off before this call was complete. ${shorterCall(call.name, lines)}`
        this.host.patchItem(itemIds[i]!, { status: 'error', result: content, isError: true })
        results[i] = { type: 'tool_result', callId: call.id, name: call.name, content, isError: true }
      })
      return results
    }

    // The results share what room the window has for them, so that many calls
    // in one answer cannot push the rest of the conversation out of it.
    let room = this.resultRoom()
    let i = 0
    while (i < calls.length) {
      // Group consecutive read-only calls; run anything else on its own.
      const batch = [i]
      while (isReadOnly(this.config.tools, calls[batch[0]!]!) && i + batch.length < calls.length && isReadOnly(this.config.tools, calls[i + batch.length]!)) {
        batch.push(i + batch.length)
      }
      const share = Math.max(MIN_RESULT_CHARS, Math.floor(room / (calls.length - i)))
      await Promise.all(batch.map(async (k) => (results[k] = await this.runOne(calls[k]!, itemIds[k]!, signal, step, share))))
      for (const k of batch) room -= results[k]!.content.length
      i += batch.length
    }
    return results
  }

  /** Run one call. Its result may have `share` characters at most. */
  private async runOne(call: ToolCallBlock, itemId: string, signal: AbortSignal, step: number, share: number): Promise<ToolResultBlock> {
    const fail = (content: string, status: 'error' | 'denied' = 'error', decision?: string): ToolResultBlock => {
      this.host.patchItem(itemId, { status, result: content, isError: true, ...(decision ? { decision } : {}) })
      this.host.trace({ kind: 'tool', step, title: `${call.name} ${status}`, summary: content.slice(0, 200), data: { input: call.input, result: content } })
      return { type: 'tool_result', callId: call.id, name: call.name, content, isError: true }
    }
    this.host.patchItem(itemId, { input: call.input, inputPreview: undefined, status: 'pending', recovered: call.recovered })
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')

    if (call.parseError) return fail(invalidCall(call.parseError))
    const tool = findTool(this.config.tools, call.name)
    if (!tool) return fail(`There is no tool named "${call.name}". Available tools: ${this.config.tools.map((t) => t.name).join(', ')}.`)

    // The model's arguments are untrusted: check them against the schema.
    const parsed = tool.schema.safeParse(call.input)
    if (!parsed.success) return fail(invalidInput(tool.name, parsed.error))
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
    if (!decision.allow) {
      if (typeof input['command'] === 'string') this.tests.settle(input['command'])
      return fail(decision.message ?? 'Denied.', 'denied', decision.reason)
    }

    await this.host.gate('before_tool', `Run ${tool.name} ${tool.summarize(input)}`, { tool: tool.name, input })

    // 6. EXECUTE
    this.host.setPhase('execute')
    this.host.setStatus('running_tool', `${tool.name} ${tool.summarize(input)}`)
    this.host.patchItem(itemId, { status: 'running' })
    const started = Date.now()
    const longest = Math.min(this.maxResultChars, share)
    try {
      const result = await tool.run(input, {
        cwd: this.config.cwd,
        signal,
        fileState: this.fileState,
        maxResultChars: longest,
        readChars: Math.min(this.maxReadChars, share),
        env: this.config.env,
        setTodos: (todos) => this.host.setTodos(todos)
      })
      const durationMs = Date.now() - started
      let content = clip(result.content, longest)
      if (!result.isError && tool.kind === 'edit') this.lastEditStep = step
      const [unopened] = await Promise.all([this.pages.after(input, result.display, started), this.tests.after(input, result, started)])
      const remark = unopened.length && this.unchecked.unopened.length ? openSoon(unopened) : result.isError ? null : this.rereadRemark(result.display)
      if (remark) content += `\n\n[CTB Code: ${remark}]`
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
      return fail(clip(message, longest))
    }
  }

  /** After an answer that was cut off: how many lines of a file to ask for in the next one. */
  private linesToAskFor(): number {
    const left = this.config.contextWindow - this.size.tokens(this.promptChars(this.lastSystemPrompt, this.history))
    return linesPerCall(Math.min(this.config.maxTokens, left), this.size.charsPerToken)
  }

  /**
   * After an answer that was all thinking: have the model act instead, one
   * small step at a time. Told only that, a small model may think its way to
   * the limit again, and on a local one that takes many minutes. So for the
   * rest of the turn it answers without thinking first, where it can.
   */
  private askForOneStep(step: number, tokens: number, wasThinking: boolean): void {
    const spent = (tokens || this.config.maxTokens).toLocaleString('en-US')
    this.remind(
      step + 1,
      `Your last answer was cut off after ${spent} tokens, while you were still thinking. Nothing of it was kept, and nothing was done. ` +
        'Do not think it all through again: take the first small step now. ' +
        `To write something long, write the file with only its first part, at most ${this.linesToAskFor()} lines, and add the rest with Edit in your next answers. ` +
        'Leave checking to a command or a test. If no tool is needed, just give your answer.',
      `The answer was cut off after ${spent} tokens, before the model got past thinking, so nothing was said or done. Asked it to take one small step now` +
        (wasThinking && this.config.provider.canSkipThinking ? ', and to go on without thinking first for the rest of this turn.' : '.')
    )
  }

  /** After an answer that was cut off in a tool call, when not even the call came through: there is none to answer. */
  private askForShorterCall(step: number, tokens: number): void {
    const spent = tokens.toLocaleString('en-US')
    this.remind(
      step + 1,
      `Your last answer was cut off after ${spent} tokens, in the middle of a tool call that was too long. The call was not run, and nothing was done. ` +
        `Make a shorter call now. To write something long, write the file with only its first part, at most ${this.linesToAskFor()} lines, and add the rest with Edit in your next answers.`,
      `The answer was cut off after ${spent} tokens, in a tool call that the server then left out, so nothing was done. Asked the model for a shorter call.`
    )
  }

  /** Find each call's transcript item (created while streaming), or create one. */
  private itemIdsFor(calls: ToolCallBlock[]): string[] {
    const streamed = [...this.streamedToolItems]
    this.streamedToolItems = []
    const ids = calls.map((call) => {
      if (!call.recovered && streamed.length) {
        // Some providers name a call only once it is complete; keep the final id.
        const id = streamed.shift()!
        this.host.patchItem(id, { callId: call.id })
        return id
      }
      const id = this.host.newId()
      this.host.addItem({ kind: 'tool', id, callId: call.id, name: call.name, input: call.input, status: 'pending', recovered: call.recovered })
      return id
    })
    this.itemOf = new Map(calls.map((call, i) => [call.id, ids[i]!]))
    return ids
  }

  /**
   * When a trim is due, ask the model first to say what it has learned from
   * the results it will take, and to go on from there in the same answer. The
   * trim then waits for the next request. In the fourth scored run nobody
   * asked: a small model lost what it had read 15 times over, read it again,
   * and never began to write. False when there is no need to ask, or no room
   * left for it.
   */
  private askForNotes(system: string, step: number): boolean {
    const { contextWindow: window, maxTokens, canTrimHistory } = this.config
    const total = this.size.tokens(this.promptChars(system, this.history))
    if (!canTrimHistory || total < window * TRIM_AT || !this.trimWaitsForNotes) return false
    if (freeable(this.history.slice(0, -TRIM_SPARES)) / this.size.charsPerToken < window * NOTES_FOR) return false
    const text = notesRequest(this.done, this.hasNotes, this.notes.asked > 0)
    if (total + text.length / this.size.charsPerToken > maxPromptTokens(window, maxTokens)) return false
    this.notes.asked++
    this.remind(step, text, 'Context nearly full: before old results are removed, asked the model to say what it learned from them, and to go on from there.')
    return true
  }

  /** Whether the model still has to be asked for notes before the next trim. */
  private get trimWaitsForNotes(): boolean {
    return !this.notes.written && this.notes.asked < NOTES_ASKED_AT_MOST
  }

  private get done(): Done {
    return this.config.gate.mode === 'plan' ? 'plan' : this.lastEditStep ? 'begun' : 'nothing'
  }

  /**
   * Reminders for the model, added to the message about to be sent (the one
   * that carries the last tool results): the turn's end is near, or many
   * requests went by without a change. `noting`: this request asks for notes
   * already, and to begin. Says whether it asked for that itself.
   */
  private addReminders(step: number, noting: boolean): boolean {
    const { done } = this
    const left = this.config.maxSteps - step + 1
    const idle = step - 1 - this.lastEditStep
    const begin = done === 'nothing' && !noting
    if (left === 1) {
      const [text, notice] = lastRequest(done, this.unchecked)
      this.remind(step, `This is the last model request in this turn. Do not call any more tools: ${text}`, `Last request of this turn: asked the model for ${notice}.`)
    } else if (left === WRAP_UP_LEFT) {
      const [text, notice] = fewLeft(done, this.unchecked)
      this.remind(
        step,
        `${left} model requests are left in this turn; then the loop stops until the user says to continue.${noting && done === 'nothing' ? '' : ` ${text}`}`,
        `${left} requests left in this turn: asked the model to ${notice}.`
      )
      return begin
    } else if (noting) {
      if (done === 'nothing') this.nudgedStep = step
    } else if (left > WRAP_UP_LEFT && done !== 'plan' && idle >= IDLE_REQUESTS && (!this.nudgedStep || (begin && step - this.nudgedStep >= IDLE_AGAIN))) {
      this.nudgedStep = step
      if (begin) {
        this.remind(step, startNow(idle), `${idle} requests, and nothing is written yet: asked the model to begin, or to answer.`)
        return true
      }
      this.remind(step, goOn(idle), `${idle} requests without a Write or Edit: asked the model to go on with the change, or to answer.`)
    }
    return false
  }

  /** What is still to be checked before the work is done, as far as the model has a way to. */
  private get unchecked(): Unchecked {
    const canOpen = findTool(this.config.tools, 'OpenPage')
    const canRun = findTool(this.config.tools, 'Bash') && this.config.gate.mode !== 'plan'
    return this.toCheck(canOpen ? this.pages.names : [], canOpen ? this.pages.failed : [], canRun ? this.tests.names : [], canRun ? this.tests.failed : [])
  }

  private toCheck(unopened: string[], failed: string[], unrun: string[], failedTests: string[]): Unchecked {
    return { unopened, failed, whatFailed: this.pages.whatFailed(failed), unrun, failedTests }
  }

  /**
   * Before a model may call its work done: have it open the pages it changed,
   * mend those that failed, run the tests of what it changed, and see to those
   * that failed. Says whether it was asked to.
   */
  private askToCheck(step: number): boolean {
    const { unopened, failed, unrun, failedTests } = this.unchecked
    // It takes a request to do any of this, and the turn's last one is for the summary.
    if (step + 1 >= this.config.maxSteps) return false
    const now = this.toCheck(
      unopened.length ? this.pages.toAskFor() : [],
      failed.length ? this.pages.failedToAskFor() : [],
      unrun.length ? this.tests.toAskFor() : [],
      failedTests.length ? this.tests.failedToAskFor() : []
    )
    if (!gaps(now)) return false
    this.history.push({ role: 'user', blocks: [] })
    this.remind(step + 1, checkFirst(now), `The model called its work done, but ${gaps(now)}: asked it to see to that first.`)
    return true
  }

  private remind(step: number, text: string, notice: string): void {
    const last = this.history.at(-1)
    if (last?.role !== 'user') return
    last.blocks.push({ type: 'text', text: `[CTB Code: ${text}]` })
    this.notice('info', notice)
    this.host.trace({ kind: 'note', step, title: `Reminder added to request #${step}`, summary: text, data: { text } })
  }

  /** A remark for a Read that returns lines this turn has read twice already, else null. */
  private rereadRemark(display: ToolDisplay | undefined): string | null {
    if (display?.kind !== 'file' || display.lines === 0) return null
    const from = display.startLine
    const to = from + display.lines - 1
    const earlier = this.reads.get(display.path) ?? []
    // An earlier read counts when it covered at least half of these lines.
    const times = 1 + earlier.filter(([a, b]) => Math.min(b, to) - Math.max(a, from) + 1 >= (to - from + 1) / 2).length
    this.reads.set(display.path, [...earlier, [from, to]])
    if (times < REREAD_TIMES) return null
    if (!this.rereadNoticed.has(display.path)) {
      this.rereadNoticed.add(display.path)
      this.notice('info', `The model has now read lines ${from}-${to} of ${display.path} ${times} times in this turn; the loop pointed that out to it.`)
    }
    return `You have now read these lines of ${display.path} ${times} times in this turn. If you already know enough, go on with the task instead of reading them again.`
  }

  /** A prompt's length in characters, as this provider sends it: instructions, tool schemas, conversation. */
  private promptChars(system: string, messages: Message[]): number {
    return system.length + JSON.stringify(this.specs).length + sentChars(messages, (m) => this.config.provider.sendsThinking(m))
  }

  /**
   * Keep a prompt inside the window, with room left for the answer, and say
   * whether that changed anything. First the usual trim, unless `trim` is
   * false: past TRIM_AT of the window, the oldest results become stubs, and
   * where that is not enough, the text of the oldest file writes. All may go
   * but the newest results, which the model has not seen yet, and the newest
   * write. If the prompt is still too long, give up what matters least until
   * it fits: without the usual trim, as many old results and writes as it
   * takes, that newest one too; then the newest results are cut shorter; the
   * oldest calls go, stubs and all; and the newest results are cut to almost
   * nothing. What you asked for always stays.
   */
  private fit(system: string, messages: Message[], trim = true): boolean {
    const { contextWindow: window, maxTokens, canTrimHistory, tools } = this.config
    const limit = maxPromptTokens(window, maxTokens)
    const charsPerToken = this.size.charsPerToken
    let total = this.size.tokens(this.promptChars(system, messages))
    let changed = false

    const stub = (from: number, to: number, spare: number, keepNewest: boolean): void => {
      const results = trimToolResults(messages, { total, charsPerToken, from, to, spare, tools })
      const writes = trimFileWrites(messages, { total: results.total, charsPerToken, to, spare, keepNewest, tools })
      const trimmed = [results.trimmed && some(results.trimmed, 'old tool result'), writes.trimmed && some(writes.trimmed, 'old file write')].filter(Boolean).join(' and ')
      if (!trimmed) return
      total = writes.total
      changed = true
      this.notice('info', `Context nearly full: replaced ${trimmed} with short stubs that say what each held.`)
      this.host.trace({ kind: 'context', step: this.step || undefined, title: `Trimmed ${trimmed}`, summary: `~${total} tokens now, window ${window}` })
    }
    const cutNewest = (atLeast: number): void => {
      const done = cutNewestResults(messages, (total - limit) * charsPerToken, atLeast, (callId, content) => {
        // The transcript shows each result as the model gets it.
        const item = this.itemOf.get(callId)
        if (item) this.host.patchItem(item, { result: content })
      })
      if (!done.cut) return
      total -= done.chars / charsPerToken
      changed = true
      this.notice('info', `The latest results do not fit the window: cut ${done.cut} of them to ${done.longest.toLocaleString('en-US')} characters.`)
      this.host.trace({ kind: 'context', step: this.step || undefined, title: `Cut ${done.cut} new tool results to fit`, summary: `~${Math.round(total)} tokens now, window ${window}` })
    }
    const drop = (): void => {
      const done = dropOldestCalls(messages, { total, charsPerToken, to: limit })
      if (!done.dropped) return
      total = done.total
      changed = true
      this.notice('info', `Context full: left out the ${done.dropped} oldest tool call(s) with their results.`)
      this.host.trace({ kind: 'context', step: this.step || undefined, title: `Left out ${done.dropped} old tool calls`, summary: `~${total} tokens now, window ${window}` })
    }

    if (canTrimHistory && trim && total >= window * TRIM_AT) {
      stub(window * TRIM_AT, window * TRIM_TO, TRIM_SPARES, true)
      this.notes = { asked: 0, written: false }
    }
    if (canTrimHistory && total > limit) stub(limit, limit, 1, false)
    if (total > limit) cutNewest(MIN_RESULT_CHARS)
    if (canTrimHistory && total > limit) drop()
    if (total > limit) cutNewest(100)
    return changed
  }

  /**
   * How many characters the results of the latest answer may have together:
   * half the window's worth, or less when the rest of the conversation leaves
   * less (resultsRoom). While a trim waits for notes, they have to leave room
   * for the request that asks for them, with everything still in it. If that
   * is not even room for one full read, or the next request trims anyway,
   * what the trim will free counts as room.
   */
  private resultRoom(): number {
    const { contextWindow: window, maxTokens, canTrimHistory, tools } = this.config
    const chars = this.promptChars(this.lastSystemPrompt, this.history)
    const room = (freed: number) => resultsRoom(window, maxTokens, this.size.tokens(chars - freed)) * this.size.charsPerToken
    const whole = room(0)
    if (!canTrimHistory || (this.trimWaitsForNotes && whole >= this.maxReadChars)) return whole
    const writes = oldWrites(this.history, { spare: 1, keepNewest: true, tools }).reduce((sum, write) => sum + write.frees, 0)
    return room(freeable(this.history.slice(0, -1)) + writes)
  }

  /** Replace the conversation with a summary written by the model itself. */
  async compact(signal: AbortSignal, trigger: 'auto' | 'manual'): Promise<void> {
    if (this.history.length === 0) return
    this.host.setStatus('compacting')
    this.host.setPhase('compose')
    const system = this.config.system()
    const before = this.lastPromptTokens || this.size.tokens(this.promptChars(system, this.history))
    this.notice('info', `Compacting the conversation (${trigger}): asking the model to summarize it…`)
    // The more of the conversation it sees, the better the summary: shorten
    // only what does not fit.
    const messages = [...this.history, userText(SUMMARY_PROMPT)]
    this.fit(system, messages, false)
    const response = await this.send(
      { system, messages, tools: this.specs, maxTokens: Math.min(8000, this.config.maxTokens), effort: 'low', think: false, signal },
      SILENT_SINK,
      false
    )
    const summary = textOf(response.message).trim()
    if (!summary) throw new Error('Compaction failed: the model returned no summary.')
    this.history = [userText(`[This conversation was compacted to save context. Summary of the work so far:]\n\n${summary}`)]
    this.size.forget()
    this.notes = { asked: 0, written: false }
    this.hasNotes = false
    this.lastPromptTokens = this.size.tokens(this.promptChars(system, this.history))
    this.host.usage(response.usage, this.lastPromptTokens, costOf(this.config.pricing, response.usage))
    this.notice('info', `Compacted: a prompt of ~${before} tokens is now ~${this.lastPromptTokens}, with a summary in place of the conversation.`)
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
      step: this.step || undefined,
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
    private readonly onToolItem: (itemId: string) => void,
    private readonly onRestart: () => void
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

  restart(): void {
    this.abandon()
    this.firstByteMs = null
    this.current = null
    this.opened.length = 0
    this.tools.clear()
    this.onRestart()
  }
}

const SILENT_SINK: StreamSink = { text() {}, thinking() {}, restart() {}, toolCallStart() {}, toolCallDelta() {} }

/** The prompt's tokens as the server counted them, from its cache or not. */
function promptTokensOf(usage: Usage): number {
  return usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
}

/** About how long a stub is. */
const STUB_CHARS = 150
/** Text shorter than this is not worth a stub, and a stub is never made one again. */
const WORTH_A_STUB = 400
const isTrimmable = (block: Block): block is ToolResultBlock => block.type === 'tool_result' && block.content.length >= WORTH_A_STUB
/** The characters that stubs for all the results in these messages would free. */
const freeable = (messages: Message[]): number =>
  messages.reduce((sum, message) => message.blocks.reduce((s, block) => s + (isTrimmable(block) ? block.content.length - STUB_CHARS : 0), sum), 0)

export interface TrimOptions {
  /** The whole prompt's tokens, as estimated, and how many characters make one. */
  total: number
  charsPerToken: number
  /** Trim a prompt of this many tokens or more… */
  from: number
  /** …until it has no more than this. */
  to: number
  /** How many of the latest messages to leave alone. */
  spare: number
  tools: Tool<any>[]
}

/**
 * Turn bulky tool results into one-line stubs, oldest first, until the prompt
 * is short enough. The calls and their order stay intact, and each stub says
 * what it replaced, so the model knows what it had seen.
 */
export function trimToolResults(messages: Message[], options: TrimOptions): { trimmed: number; total: number } {
  const { charsPerToken, from, to, spare, tools } = options
  let total = options.total
  if (total < from) return { trimmed: 0, total }
  const calls = new Map<string, ToolCallBlock>()
  for (const message of messages) {
    if (message.role === 'assistant') for (const call of toolCallsOf(message)) calls.set(call.id, call)
  }
  let trimmed = 0
  for (const message of messages.slice(0, -spare)) {
    if (total <= to) break
    if (message.role !== 'user') continue
    message.blocks = message.blocks.map((block): Block => {
      if (!isTrimmable(block) || total <= to) return block
      const stub = stubFor(block, calls.get(block.callId), tools)
      total -= (block.content.length - stub.length) / charsPerToken
      trimmed++
      return { ...block, content: stub }
    })
  }
  return { trimmed, total: Math.round(total) }
}

export interface TrimWritesOptions extends Omit<TrimOptions, 'from'> {
  /** Whether the newest answer that wrote a file keeps its text, however old it is. */
  keepNewest: boolean
}

/**
 * Shorten old file writes the same way, for when stubs for the results are
 * not enough: a model that has written a few files fills the window with its
 * own calls, and a trim that left them alone would come at every request.
 * Only a file's text goes, which is on the disk. A script stays whole: what
 * it did cannot be looked up.
 */
export function trimFileWrites(messages: Message[], options: TrimWritesOptions): { trimmed: number; total: number } {
  let { total } = options
  let trimmed = 0
  for (const { message, call, stub, frees } of oldWrites(messages, options)) {
    if (total <= options.to) break
    message.blocks = message.blocks.map((block) => (block === call ? stub : block))
    // The provider's own copy still has the text. Without it, the message is built from the blocks.
    delete message.native
    total -= frees / options.charsPerToken
    trimmed++
  }
  return { trimmed, total: Math.round(total) }
}

interface OldWrite {
  message: AssistantMessage
  call: ToolCallBlock
  /** The same call with a stub for each long text in it, and how many characters shorter it is. */
  stub: ToolCallBlock
  frees: number
}

/** The file writes a trim may shorten, oldest first. */
function oldWrites(messages: Message[], { spare, keepNewest, tools }: Pick<TrimWritesOptions, 'spare' | 'keepNewest' | 'tools'>): OldWrite[] {
  const writes = messages.flatMap((message, at) =>
    message.role === 'user'
      ? []
      : toolCallsOf(message).flatMap((call) => {
          const texts = (findTool(tools, call.name)?.fileText ?? []).flatMap((field) => {
            const text = call.input[field]
            return typeof text === 'string' && text.length >= WORTH_A_STUB ? [[field, leftOut(text)]] : []
          })
          if (!texts.length) return []
          const input = { ...call.input, ...Object.fromEntries(texts) }
          return [{ at, message, call, stub: { ...call, input }, frees: JSON.stringify(call.input).length - JSON.stringify(input).length }]
        })
  )
  const newest = writes.at(-1)?.at
  return writes.filter(({ at }) => at < messages.length - spare && !(keepNewest && at === newest))
}

/**
 * Take `over` characters out of the last message's tool results: the short
 * ones stay whole, and the long ones are cut to one common length, of
 * `atLeast` characters or more. Reports each new content to `changed`.
 */
export function cutNewestResults(
  messages: Message[],
  over: number,
  atLeast: number,
  changed: (callId: string, content: string) => void
): { cut: number; longest: number; chars: number } {
  const newest = messages.at(-1)
  const lengths = newest?.role === 'user' ? newest.blocks.flatMap((b) => (b.type === 'tool_result' ? [b.content.length] : [])).sort((a, b) => a - b) : []
  let room = lengths.reduce((sum, n) => sum + n, 0) - over
  let longest = Infinity
  for (const [i, length] of lengths.entries()) {
    const share = Math.floor(room / (lengths.length - i))
    if (length > share) {
      longest = Math.max(atLeast, share)
      break
    }
    room -= length
  }
  const done = { cut: 0, longest, chars: 0 }
  if (newest) {
    newest.blocks = newest.blocks.map((block): Block => {
      if (block.type !== 'tool_result' || block.content.length <= longest) return block
      const content = clip(block.content, longest)
      done.cut++
      done.chars += block.content.length - content.length
      changed(block.callId, content)
      return { ...block, content }
    })
  }
  return done
}

const LEFT_OUT = /^\[CTB Code: (\d+) earlier tool calls?/

/**
 * Leave out the oldest answers that called tools, each with its results,
 * until the prompt has no more than `to` tokens. The latest answer stays, and
 * so does everything the user said, with a note where calls are missing.
 */
export function dropOldestCalls(messages: Message[], options: Pick<TrimOptions, 'total' | 'charsPerToken' | 'to'>): { dropped: number; total: number } {
  let { total } = options
  let dropped = 0
  let i = 1
  while (i < messages.length - 2 && total > options.to) {
    const [before, answer, results] = messages.slice(i - 1, i + 2) as [Message, Message, Message]
    const calls = answer.role === 'assistant' ? toolCallsOf(answer).length : 0
    if (!calls || before.role !== 'user') {
      i++
      continue
    }
    messages.splice(i, 2)
    total -= sentChars([answer, results], () => false) / options.charsPerToken
    dropped += calls
    // Say so where they were, in one note for all that went from there.
    const noted = before.blocks.findIndex((b) => b.type === 'text' && LEFT_OUT.test(b.text))
    const earlier = noted < 0 ? 0 : Number(LEFT_OUT.exec((before.blocks[noted] as { text: string }).text)![1])
    const note: Block = { type: 'text', text: `[CTB Code: ${earlier + calls} earlier tool call${earlier + calls === 1 ? '' : 's'} and what came back were left out here, to save context.]` }
    messages[i - 1] = { ...before, blocks: [...before.blocks.filter((_, k) => k !== noted), note] }
  }
  return { dropped, total: Math.round(total) }
}

/** "[Earlier output of Read src/app.ts, lines 1-240, removed …]": what the stub replaced. */
function stubFor(block: ToolResultBlock, call: ToolCallBlock | undefined, tools: Tool<any>[]): string {
  const size = `${block.content.length.toLocaleString('en-US')} characters`
  const tool = call && findTool(tools, call.name)
  let what = block.name
  if (tool && call) {
    try {
      const label = tool.summarize(call.input).replace(/\s+/g, ' ').trim()
      if (label) what += ` ${label.length > 100 ? `${label.slice(0, 99)}…` : label}`
    } catch {
      /* input the tool could not label: name only */
    }
  }
  if (block.isError) what += ', which failed,'
  const lines = block.name === 'Read' ? [...block.content.matchAll(/^ *(\d+)\t/gm)].map((m) => Number(m[1])) : []
  if (lines.length) {
    return `[Earlier output of ${what}, lines ${lines[0]}-${lines.at(-1)}, removed to save context (${size}). Read those lines again only if you still need them.]`
  }
  return `[Earlier output of ${what} removed to save context (${size}). ${tool?.fileText ? 'Read the file to see what it holds now.' : 'Run it again only if you still need it.'}]`
}

const some = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`

/**
 * How to go on after a call that was cut off. "Write a long file in parts" is
 * not enough for a small model, which sends the whole file again. It has to
 * hear what to send first, how many lines, and that the file may be
 * incomplete (book/tool-calls.md).
 */
function shorterCall(tool: string, lines: number): string {
  switch (tool) {
    case 'Write':
      return `Write the file without its long parts first (empty lists, empty functions). It may be incomplete for now: add those parts with Edit, about ${lines} lines in each answer.`
    case 'Edit':
      return `Send an Edit with just the first ${lines} lines of the change now. The file may be incomplete for now: add the next ${lines} with another Edit in your next answer, and so on.`
    default:
      return 'Send a shorter call, and do the rest in your next answers.'
  }
}

/** Why the loop stops after CUT_OFF_TIMES answers that did nothing. */
function keptBeingCutOff(times: number): string {
  return (
    `${times} answers in a row were too long and were cut off before they did anything, so the loop stopped. ` +
    'Ask for the work in smaller parts, or give this model a higher output limit or a larger context window in Settings.'
  )
}

function isReadOnly(tools: Tool<any>[], call: ToolCallBlock): boolean {
  const tool = findTool(tools, call.name)
  return Boolean(tool && (tool.kind === 'read' || tool.kind === 'meta') && !call.parseError)
}

/** "I'll fix this now." at the end of an answer, with no tool call to back it up. "Let me know, and I'll…" is an offer. */
export function announcesAction(text: string): boolean {
  const ending = text.split(/(?<=[.!?:])\s+/).filter(Boolean).slice(-2)
  const last = ending.filter((sentence) => !/\blet me know\b/i.test(sentence)).join(' ')
  return /\b(I'll|I will|I'm going to|Let me|Let's|Next,? I|Now I)\b/i.test(last) && !/\?\s*$/.test(last)
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'APIUserAbortError' || /aborted/i.test(error.message))
}

function asSentence(error: unknown): string {
  const words = error instanceof ProviderError ? error.message : `Request failed: ${error instanceof Error ? error.message : String(error)}`
  return /[.!?]$/.test(words) ? words : `${words}.`
}

/** A stream that ended mid-answer or with unparseable tool JSON is worth one more try. */
function isMalformedStream(error: unknown): boolean {
  return error instanceof Error && /JSON|terminated|socket|ECONNRESET|premature|stream/i.test(error.message)
}
