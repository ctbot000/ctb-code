// The recorded runs the book's figures are drawn from, extracted by
// scripts/book-data.mjs from docs/sessions/: the daily-reward task of
// 2026-12-16, the streak-stickers task of 2026-12-22, the spelling words of
// 2026-12-24, the addition game of 2026-12-25, the same task once more on
// 2026-12-27, not scored, and with five lanes on 2026-12-28, 2026-12-29, the
// evening of 2026-12-30 and 2027-01-02.
import run from '@book/data/2026-12-16-daily-reward.json'
import streak from '@book/data/2026-12-22-streak-stickers.json'
import spelling from '@book/data/2026-12-24-spelling-words.json'
import addition from '@book/data/2026-12-25-addition-speed-game.json'
import again from '@book/data/2026-12-27-addition-speed-game.json'
import fiveLanes from '@book/data/2026-12-28-addition-speed-game.json'
import withMuse from '@book/data/2026-12-29-addition-speed-game.json'
import evening from '@book/data/2026-12-30-addition-speed-game-2.json'
import newYear from '@book/data/2027-01-02-addition-speed-game.json'
import nextToken from '@book/data/next-token.json'
import cutOff from '@book/data/cut-off.json'
import thinking from '@book/data/thinking.json'
import firstPrompt from '@book/data/first-prompt.json'
import notes from '@book/data/notes.json'
import pieces from '@book/data/pieces.json'
import protocol from '@book/data/protocol.json'
import tools from '@book/data/tools.json'
import wire from '@book/data/wire.json'

export interface RunTool {
  name: string
  label: string
  /** The result's length in characters, as the model got it. */
  chars: number
  error: boolean
  /** CTB Code's own loop only: how long it ran, and why it was allowed to. */
  ms?: number
  why?: string
}

/** What a request held, in characters. */
export interface RunSent {
  messages: number
  system: number
  /** The tool schemas. */
  tools: number
  /** What you asked. */
  task: number
  /** What the loop said to the model on its own. */
  reminders: number
  /** What the model had written so far: its words and its calls, and its reasoning where that goes back. */
  model: number
  results: number
  /** How many of the results were down to a note that says what was there. */
  stubs: number
}

export interface RunSummary {
  ms: number
  /** Tokens before and after it, by Claude Code's count. */
  before: number
  after: number
  /** The tool results there had been so far in the turn, and how many of them it kept as they were. */
  results: number
  kept: number
  /** What it says to read or write next (null: in none of the parts that the recording has). */
  says: string | null
}

export interface RunRequest {
  n: number
  /** Prompt tokens, as the server counted them (null: not recorded). */
  prompt: number | null
  output: number | null
  ms: number | null
  /** In a Claude Code lane that summed up: from what was sent to the end of the answer, reading the prompt included. `ms` begins with the answer. */
  fullMs?: number
  /** Claude Code's summary of the conversation just before this request. */
  summary?: RunSummary
  /** Prompt tokens the server reused from the request before. */
  cached: number | null
  firstByteMs: number | null
  /** CTB Code's own loop only: until the first token was there to show. */
  firstTokenMs?: number
  /** Ollama only: time spent reading the prompt, and writing the answer. */
  readMs: number | null
  writeMs: number | null
  /** Tool results the loop turned into stubs just before this request. */
  trimmedBefore: number
  /** Characters of the answer, as CTB Code's estimate counts them. */
  said: { thinking: number; text: number; calls: number }
  /** The model's reasoning before this answer, as it streamed. */
  reasoning: string
  /** Where the loop asked what it had learned, before a trim: what it said. */
  learned?: string
  /** Where the trace has the request itself. */
  sent?: RunSent
  tools: RunTool[]
}

export interface RunLane {
  label: string
  model: string
  window: number
  /** Characters of the task. */
  task: number
  /** Estimated tokens of the system prompt and tool schemas. */
  fixed: number | null
  /** The lane's last response, chunk by chunk as it streamed in. */
  stream: { step: number; truncated: boolean; chunks: Array<{ kind: 'thinking' | 'text' | 'call'; text: string }> } | null
  turn: {
    requests: number
    toolCalls: number
    input: number
    cacheRead: number
    output: number
    reasoning: number
    costUsd: number
    ms: number
    stop: string
  }
  requests: RunRequest[]
}

export const RUN = run as unknown as { note: string; lanes: RunLane[] }
export const ORNITH = RUN.lanes.find((lane) => lane.model.startsWith('ornith'))!
export const GLM = RUN.lanes.find((lane) => lane.model.startsWith('glm'))!

/** The second scored run. Its GLM lane never started: Z.ai's plan had run out. */
export const RUN_2 = streak as unknown as { note: string; lanes: RunLane[] }
export const ORNITH_2 = RUN_2.lanes.find((lane) => lane.model.startsWith('ornith'))!

/** The third scored run. Its third lane, Claude Code with ornith, never got past its first request. */
export const RUN_3 = spelling as unknown as { note: string; lanes: RunLane[] }
export const ORNITH_3 = RUN_3.lanes.find((lane) => lane.model.startsWith('ornith') && lane.requests.length)!
export const SONNET = RUN_3.lanes.find((lane) => lane.model.startsWith('claude-sonnet'))!

/** The fourth scored run. Its third lane never started; the same profile, with its address removed, is the fourth. */
export const RUN_4 = addition as unknown as { note: string; lanes: RunLane[] }
export const ORNITH_4 = RUN_4.lanes.find((lane) => lane.model.startsWith('ornith') && lane.fixed !== null)!
export const ORNITH_4_CLAUDE_CODE = RUN_4.lanes.find((lane) => lane.model.startsWith('ornith') && lane.fixed === null)!
/** ornith alone with the same task, after the fixes that the fourth run led to. Not scored. */
export const ORNITH_AGAIN = (again as unknown as { note: string; lanes: RunLane[] }).lanes[0]!
/** The fifth scored run: ornith and Qwen each on CTB Code's loop and in Claude Code, and Haiku. */
export const RUN_5 = fiveLanes as unknown as { note: string; lanes: RunLane[] }
export const ORNITH_5 = RUN_5.lanes.find((lane) => lane.model.startsWith('ornith') && lane.fixed !== null)!
export const ORNITH_5_CLAUDE_CODE = RUN_5.lanes.find((lane) => lane.model.startsWith('ornith') && lane.fixed === null)!
export const QWEN_5 = RUN_5.lanes.find((lane) => lane.model.startsWith('Qwen') && lane.fixed !== null)!
export const QWEN_5_CLAUDE_CODE = RUN_5.lanes.find((lane) => lane.model.startsWith('Qwen') && lane.fixed === null)!
export const HAIKU_5 = RUN_5.lanes.find((lane) => lane.model.startsWith('claude-haiku'))!
export const HAIKU = RUN_4.lanes.find((lane) => lane.model.startsWith('claude-haiku') && lane.requests.length)!
/** The sixth scored run's two lanes that had a computer to themselves, one after the other: Muse on CTB Code's loop, and in Claude Code. */
export const MUSE_LANES = (withMuse as unknown as { note: string; lanes: RunLane[] }).lanes.filter((lane) => lane.model.startsWith('Muse'))
/** The eighth scored run: Haiku in Claude Code, and Qwen and Muse each in both harnesses. */
export const RUN_8 = evening as unknown as { note: string; lanes: RunLane[] }
export const HAIKU_8 = RUN_8.lanes.find((lane) => lane.model.startsWith('claude-haiku'))!
export const MUSE_8 = RUN_8.lanes.find((lane) => lane.model.startsWith('Muse') && lane.fixed !== null)!
/** The ninth scored run's two lanes on the same computer, which was well all the time. */
export const MUSE_9_LANES = (newYear as unknown as { note: string; lanes: RunLane[] }).lanes.filter((lane) => lane.model.startsWith('Muse'))

/** ornith's lane in the scored runs long enough to need trims, oldest first. */
export const LOCAL_RUNS: ReadonlyArray<{ title: string; lane: RunLane }> = [
  { title: 'First run: daily reward', lane: ORNITH },
  { title: 'Second run: streak stickers', lane: ORNITH_2 }
]

export interface Scored {
  token: string
  /** Natural log of its share of the whole vocabulary. */
  logprob: number
}

export interface NextTokenData {
  model: string
  ollama: string
  captured: string
  options: string
  /** Prompts, each with the likeliest next tokens the model gave it. */
  sentences: Array<{ prompt: string; promptTokens: number; candidates: Scored[] }>
  /** A line of code written greedily, one token at a time, with the runners-up at each step. */
  walk: { prompt: string; steps: Array<Scored & { candidates: Scored[] }> }
}

export const NEXT_TOKEN = nextToken as unknown as NextTokenData

export interface CutOffRequest {
  n: number
  ms: number
  /** Cut off, or whole: with a change to the file, or without. */
  kind: 'cut' | 'change' | 'other'
  said: string
  call: string
  /** The call's result, as the model got it. */
  told: string
  /** What came of it, where the call and its result do not say. */
  then: string
  /** Lines in the file afterwards (0: there was none). */
  lines: number
}

export interface CutOffTurn {
  title: string
  /** How the turn ended. */
  end: string
  requests: CutOffRequest[]
}

/** One task, whose file is too long for one answer, under three versions of the loop. */
export const CUT_OFF = cutOff as unknown as { note: string; turns: CutOffTurn[] }

export interface Asked {
  said: string
  right: boolean
  tokens: number
  ms: number
  /** Only with thinking on. */
  thinking?: string
}

export interface ThinkingData {
  model: string
  ollama: string
  captured: string
  /** Tokens in each stretch of the third run's long thinking (logic/thinking.ts), by the model's own tokenizer. */
  stretches: Array<{ title: string; tokens: number }>
  /** The finished list, by the same tokenizer. */
  file: { lines: number; tokens: number }
  /** The request that ran out, sent again with thinking off. */
  replay: { prompt: number; tokens: number; ms: number; said: string; calls: Array<{ name: string; on: string }> }
  /** Short questions, each asked with thinking off and on. */
  questions: Array<{ kind: 'fact' | 'sum' | 'count'; title: string; items: Array<{ ask: string; answer: string; off: Asked; on: Asked }> }>
}

/** What thinking cost and bought ornith (scripts/book-thinking.mjs). */
export const THINKING = thinking as unknown as ThinkingData

export interface FirstPromptData {
  model: string
  captured: string
  /** Each harness's first request for the third run's task: the parts in the order they are sent, by the model's tokenizer. */
  harnesses: Array<{
    name: string
    total: number
    /** What the model reads of Claude Code's when it fits: its chat template leaves out the second system message. */
    read?: number
    /** And when it does not fit: Ollama drops your message instead. CTB Code's own loop asks for an error. */
    kept?: number
    /** `yours`: in your message, the one Ollama would drop. */
    parts: Array<{ title: string; tokens: number; count?: number; yours?: boolean }>
  }>
}

/** What goes out before your task, in CTB Code's own loop and in Claude Code (scripts/book-first-prompt.mjs). */
export const FIRST_PROMPT = firstPrompt as unknown as FirstPromptData

export interface NextStepTaken {
  /** Why the answer ended; `writing`: it had begun to write a file, and was stopped there. */
  stop: string
  /** The prompt's tokens and the answer's (absent: stopped, and never counted). */
  prompt?: number
  tokens?: number
  said: string
  /** `starts`: the first words of the text a begun Write was for, where they were asked for. */
  calls: Array<{ name: string; on: string; chars: number; starts?: string }>
}

export interface NotesData {
  model: string
  ollama: string
  captured: string
  /** The request sent again. */
  request: number
  /** The plan the model had made in its thinking, fifteen requests before. */
  plan: string
  asSent: NextStepTaken[]
  /** With the results that the trim right before it had taken out still in it. Those of earlier trims are gone. */
  untrimmed: NextStepTaken[]
  ownPlan: NextStepTaken[]
  /** With notes it wrote when asked, just before the trim. `then` is the call it went on to from them, as text. */
  asked: Array<{ notes: string; then: { name: string; on: string } | null; tokens: number; next: NextStepTaken }>
  /** Each of these, and told to start. */
  told: { reminder: string; asSent: NextStepTaken[]; untrimmed: NextStepTaken[]; ownPlan: NextStepTaken[]; asked: NextStepTaken[] }
  /**
   * Asked in one answer for what it learned and for the first step, as the loop
   * does now: before that trim, after it, and before the turn's first trim. And
   * only told firmly to stop reading. All with its thinking off.
   */
  atOnce: Record<'before' | 'after' | 'first' | 'firmly', { text: string; tries: NextStepTaken[] }> & { captured: string }
  /** The same asked for as "notes", before both trims; and with where they go and what the file is said more exactly. */
  words: Record<'notes' | 'here', Record<'before' | 'first', { text: string; tries: NextStepTaken[] }>>
}

/** What notes change after a trim (scripts/book-notes.mjs). */
export const NOTES = notes as unknown as NotesData

/** A submitAnswer that ornith wrote for its game. */
export interface FunctionWritten {
  /** What stands between its first line and its last. */
  text: string
  /** The lines of it, counted from 0, that stood nowhere in the prompt. */
  own: number[]
  /** What goes wrong with a right answer, a wrong one, and none ('' where it works). */
  wrong: Record<'right' | 'wrong' | 'none', string>
}

export interface PiecesData {
  model: string
  ollama: string
  captured: string
  /** The request of the turn of 2026-12-27 in which it wrote its game. */
  request: number
  /** As it wrote it then. */
  run: FunctionWritten
  /** Again, with the prompt as it was: the project's own submitAnswer only in pieces. */
  pieces: FunctionWritten[]
  /** Again, had the reads ended between two functions. */
  whole: FunctionWritten[]
}

/** What becomes of a function that the reads cut in two (scripts/book-pieces.mjs). */
export const PIECES = pieces as unknown as PiecesData

export interface OfferedTool {
  kind: 'read' | 'edit' | 'exec' | 'meta'
  name: string
  description: string
  inputSchema: { properties: Record<string, { type?: string; enum?: string[]; description?: string }>; required: string[] }
}

/** CTB Code's tools as a model is offered them, written from the code (test/book-code.test.ts). */
export const TOOLS = (tools as unknown as { note: string; tools: OfferedTool[] }).tools

export interface WireRequest {
  endpoint: string
  body: Record<string, unknown>
}

/** One conversation as the loop keeps it, and as each adapter sends it (test/book-code.test.ts). */
export const WIRE = wire as unknown as { note: string } & Record<'neutral' | 'anthropic' | 'openai' | 'ollama', WireRequest>

export interface ProtocolMessage {
  /** Who sent it: the SDK, which is to say CTB Code, or Claude Code. */
  from: 'sdk' | 'claude'
  type: string
  /** Milliseconds from the first one. */
  at: number
  /** How many of them there were in a row. */
  count: number
  /** The fields that say what it is for. */
  data: Record<string, unknown>
}

/** What Claude Code and the SDK said to each other over a turn (scripts/book-protocol.mjs). */
export const PROTOCOL = protocol as unknown as { note: string; session: string; label: string; version: string; messages: ProtocolMessage[] }

/** Prices of GLM-5.4 on Z.ai, in dollars a million tokens (book/scorecard.md). */
export const GLM_PRICE = { fresh: 1.4, cached: 0.26, output: 4.4 }
