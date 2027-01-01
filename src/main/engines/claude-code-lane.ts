import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Settings } from '@anthropic-ai/claude-agent-sdk'

// What a Claude Code lane is started with, beyond the SDK's own options: the
// environment that points it at another model and tells it that model's
// limits, and the settings that keep your personal notes out of the lane.
//
// Only Node's own modules are used here, so scripts can load this file as it is.

// ── another model ────────────────────────────────────────────────────────────

/** A model that is not Claude, behind a server that speaks Anthropic's API. */
export interface OtherModel {
  /** The server's, or that of what stands before it on this computer (../providers/relay.ts and translator.ts). */
  baseUrl: string
  model: string
  /** The server's key. Many a server of your own needs none. */
  key?: string
  /** The server is your own, so it may be silent for a long time (providers/local-server.ts). */
  local: boolean
  contextWindow: number
  maxOutputTokens: number
}

export function otherModelEnv(other: OtherModel): Record<string, string> {
  return {
    ANTHROPIC_BASE_URL: other.baseUrl,
    // Bearer token for the other server. Setting it also keeps Claude Code
    // from sending your Claude login to a server that is not Anthropic's.
    ANTHROPIC_AUTH_TOKEN: other.key ?? 'ollama',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: other.model,
    // Claude Code also calls a small "fast" model (titles, summaries) and
    // subagents; send all of them to the same model.
    ANTHROPIC_DEFAULT_OPUS_MODEL: other.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: other.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: other.model,
    CLAUDE_CODE_SUBAGENT_MODEL: other.model,
    // It takes a model it does not know for one with a window of a million
    // tokens, and would never see that the conversation no longer fits.
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(other.contextWindow),
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(other.maxOutputTokens),
    CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS: String(readLimit(other.contextWindow, other.maxOutputTokens)),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    ...SAME_START,
    ...(other.local ? NEVER_HANG_UP : { API_TIMEOUT_MS: '600000' }),
    ...(other.baseUrl.startsWith('http://127.0.0.1:') ? noProxyHere() : {})
  }
}

/** Every limit Claude Code has on how long an answer may be silent, off: 2.1.358 then waited 20 minutes for the first word, which is as long as we tried. With any one of them left on, 2.1.337 hung up on a server that was still at work. */
const NEVER_HANG_UP = {
  API_TIMEOUT_MS: '0',
  API_FORCE_IDLE_TIMEOUT: '0',
  CLAUDE_ENABLE_STREAM_WATCHDOG: '0',
  CLAUDE_ENABLE_BYTE_WATCHDOG: '0',
  CLAUDE_ASYNC_AGENT_STALL_TIMEOUT_MS: String(24 * 3600 * 1000)
}

/**
 * Claude Code begins its instructions with a line for Anthropic, which ends in
 * a fingerprint of your first message. A server can reuse what it has read of a
 * prompt only up to the first difference. So with that line it would have to
 * read all the instructions and tools anew for every other task.
 */
const SAME_START = { CLAUDE_CODE_ATTRIBUTION_HEADER: '0' }

/** It would send what is for this computer to a proxy that the environment names. */
function noProxyHere(): Record<string, string> {
  const without = [process.env['NO_PROXY'] ?? process.env['no_proxy'], '127.0.0.1'].filter(Boolean).join(',')
  return { NO_PROXY: without, no_proxy: without }
}

// How Claude Code 2.1.358 divides a window: it summarizes the conversation as
// soon as less is left than the longest answer and a reserve.
const RESERVE = 13_000
const LONGEST_ANSWER_COUNTED = 20_000
/** Its instructions, tools and a short task, in a small model's tokens. */
const FIRST_PROMPT = 14_000
/** What the work itself needs before the first summary: a few files, a few answers. */
const ROOM_TO_WORK = 8_000

/** How long the conversation can get before Claude Code summarizes it. */
export function summarizesAt(contextWindow: number, maxOutputTokens: number): number {
  return contextWindow - Math.min(maxOutputTokens, LONGEST_ANSWER_COUNTED) - RESERVE
}

/**
 * The smallest window Claude Code can work in. In a smaller one it would have
 * to summarize before it had done anything, or its first prompt would not
 * even fit.
 */
export function smallestWindow(maxOutputTokens: number): number {
  const tokens = FIRST_PROMPT + ROOM_TO_WORK - summarizesAt(0, maxOutputTokens)
  return Math.ceil(tokens / 4096) * 4096
}

/**
 * How many times in a row the window may be full with no file changed in
 * between. A summary takes the place of all that the model has read, so a model
 * that reads before it writes can go round in a circle: it reads, sums up, and
 * reads the same files again. In the fifth scored run one did so 13 times, for
 * 142 minutes, and wrote nothing. In the sixth one wrote its first file after
 * five summaries and 147 minutes; in CTB Code's own loop it was done in 29.
 */
export const FULL_IN_VAIN = 3

export function goesInCircles(contextWindow: number, maxOutputTokens: number): string {
  const tokens = (n: number) => n.toLocaleString('en-US')
  return (
    `Stopped: this conversation has filled the window ${FULL_IN_VAIN} times in a row with no file changed in between, and Claude Code was about to sum it up again. ` +
    `After that the model has to read its files anew. With a window of ${tokens(contextWindow)} tokens it happens at ${tokens(summarizesAt(contextWindow, maxOutputTokens))}. ` +
    'A larger window in this model’s profile helps, if the server has one. So does CTB Code’s own loop, which needs less room. Send “continue” to let this lane go on.'
  )
}

// ── files that are longer than a small window can take ───────────────────────

/** The most one Read returns when nobody says otherwise, by Claude Code's own count. */
const READ_AT_MOST = 25_000

/**
 * How much of a file one Read may return, in tokens as Claude Code counts
 * them: a tenth of what the conversation holds before a summary. In the fourth
 * scored run nobody had said, and one file came back whole: 15,487 tokens by
 * that count, 30,797 by the model's own, where a summary was due at 36,152.
 */
export function readLimit(contextWindow: number, maxOutputTokens: number): number {
  return Math.max(1000, Math.min(READ_AT_MOST, Math.round(summarizesAt(contextWindow, maxOutputTokens) / 10)))
}

/**
 * What Read returned, with a last line that says where the limit cut it off;
 * null when it did not. Claude Code says so too, but in a system message after
 * the result, and the chat templates of some models leave out every system
 * message but the first. Such a model would take the part for the whole.
 */
export function withWhereItStops(result: unknown): unknown {
  const read = result as { type?: string; file?: { content: string; numLines: number; startLine: number; totalLines: number; truncatedByTokenCap?: boolean } } | null
  if (read?.type !== 'text' || !read.file?.truncatedByTokenCap) return null
  const { content, numLines, startLine, totalLines } = read.file
  const next = startLine + numLines
  const note = `[CTB Code: the file goes on. These were lines ${startLine}-${next - 1} of ${totalLines}. For the next part, call Read with offset ${next} and limit ${numLines}. To find one thing in it, use Grep.]`
  return { ...read, file: { ...read.file, content: `${content}\n${note}` } }
}

// ── only the project's instructions ──────────────────────────────────────────

/** The files Claude Code reads notes from, in the lane's folder and in every folder above it. */
const NOTES = ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', '.claude/CLAUDE.md', '.claude/AGENTS.md', '.claude/rules/**']

/**
 * Settings for a lane that should read the project's instructions and nothing
 * of yours. Leaving 'user' out of the SDK's settingSources is not enough: it
 * stops ~/.claude/settings.json, but Claude Code also looks for notes in every
 * folder above the lane's, and one of those is your home folder, where
 * ~/.claude/CLAUDE.md then counts as the notes of a project. What it has
 * remembered from your own sessions in the folder (auto memory) comes along
 * as well, and so do the connectors of your claude.ai account, each with its
 * tools and instructions.
 */
export function projectOnlySettings(cwd: string): Required<Pick<Settings, 'autoMemoryEnabled' | 'claudeMdExcludes' | 'disableClaudeAiConnectors' | 'skillOverrides'>> {
  const excludes = new Set(NOTES.map((file) => join(asPattern(homedir()), file)))
  // The folder's name may lead through a link: Claude Code can see either path.
  for (const folder of [cwd, realpathSync(cwd)]) {
    for (let dir = projectRoot(folder); dirname(dir) !== dir; ) {
      dir = dirname(dir)
      for (const file of NOTES) excludes.add(join(asPattern(dir), file))
    }
  }
  return {
    autoMemoryEnabled: false,
    claudeMdExcludes: [...excludes],
    disableClaudeAiConnectors: true,
    // They explain how to use two of the tools that a lane does not get.
    skillOverrides: { schedule: 'off', 'send-to-project': 'off' }
  }
}

/**
 * Claude Code's tools that reach beyond the lane, into your account or your
 * other sessions. With your Claude login it offers them to every session, and
 * a lane that may do everything without asking could use them.
 */
export const BEYOND_THE_LANE = [
  'RemoteTrigger', // creates and runs scheduled tasks in the cloud
  'PushNotification', // notifies your computer and your phone
  'SavePlugin', // uploads a plugin to your account
  'SendToProject', // posts to a project on claude.ai, as you
  'SendToProjectContext',
  'ListAgents' // lists your other sessions, here and in the cloud
]

/** Claude Code's web search is done by Anthropic's API. OpenAI's format has nothing like it, so there it could only fail (../providers/translator.ts). */
export const SEARCHES_AT_THE_SERVER = 'WebSearch'

/** The nearest folder, from this one upward, that is a git checkout; without one, the folder itself. */
function projectRoot(folder: string): string {
  for (let dir = folder; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir
    if (dirname(dir) === dir) return folder
  }
}

/**
 * A path as a glob pattern. Claude Code does not take a backslash before a
 * character with a meaning of its own, as in "Work (old)", so a ? stands in
 * for it: any one character.
 */
function asPattern(path: string): string {
  return path.replace(/[\\*?[\]{}()!+@|]/g, '?')
}
