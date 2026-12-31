// The numbers that keep CTB Code's own loop on track (src/main/agent/loop.ts
// uses them). They live here so the book's figures, which run in the page,
// show the same numbers the loop runs with.

/** When this many requests are left in a turn, the model is asked to wrap up. */
export const WRAP_UP_LEFT = 5
/** Requests without a Write or Edit after which the model is asked to start, or to answer… */
export const IDLE_REQUESTS = 20
/** …and asked again, for as long as nothing is written: every so many requests. */
export const IDLE_AGAIN = 10
/** Reading the same lines this many times in one turn earns a remark. */
export const REREAD_TIMES = 3
/** This many answers in a row, cut off before they did anything (in a tool call, or while still thinking), end the turn. */
export const CUT_OFF_TIMES = 3
/**
 * How long the loop waits before it sends a failed request again, each time
 * longer, in seconds. Together that is a little over a minute, which outlasts
 * a limit on requests per minute.
 */
export const RETRY_WAITS = [2, 4, 8, 16, 32]
/** Old tool results, and then old file writes, are trimmed when the conversation passes this share of the window… */
export const TRIM_AT = 0.7
/** …down to this share, so that trims are rare: each one costs a local model its prompt cache. */
export const TRIM_TO = 0.3
/** The latest messages a trim leaves alone: the last answer, and its results, which the model has not seen yet. */
export const TRIM_SPARES = 2
/** Before a trim, the model is asked for notes on what it is about to lose. An answer with fewer characters than this has none… */
export const NOTES_AT_LEAST = 200
/** …and then it is asked again, but no more often than this. */
export const NOTES_ASKED_AT_MOST = 2
/** A trim that frees less of the window than this is not worth notes. */
export const NOTES_FOR = 0.1
/** The share of the window a prompt leaves free for the answer. */
export const ANSWER_SHARE = 0.15
/** The most of the window the results of one answer's calls take together… */
export const RESULTS_SHARE = 0.5
/** …though each may have at least this many characters. */
export const MIN_RESULT_CHARS = 1000

/**
 * Characters to a token, for text no server has counted yet (prompt-size.ts).
 * In the first two scored runs, code and command output came to 2.8 a token
 * for ornith-1.5 and 3.5 for GLM-5.4. This is the lower of the two, because
 * guessing too few tokens is what overflows a window.
 */
export const CHARS_PER_TOKEN = 2.8

/** The longest tool result handed back, in characters, for a window of `tokens`: a little under a fifth of it. */
export function maxResultChars(tokens: number): number {
  return Math.max(3000, Math.min(60_000, Math.floor(tokens * CHARS_PER_TOKEN * 0.1875)))
}

/** The most one Read returns: about a tenth of the window, so a small window holds several files. */
export function maxReadChars(tokens: number): number {
  return Math.min(maxResultChars(tokens), Math.max(3000, Math.floor(tokens * CHARS_PER_TOKEN * 0.1)))
}

/** The longest prompt, in tokens, that leaves room for an answer of up to `maxAnswer` tokens. */
export function maxPromptTokens(window: number, maxAnswer: number): number {
  return window - Math.min(maxAnswer, Math.floor(window * ANSWER_SHARE))
}

/**
 * After a tool call that was cut off, the lines to ask for in one call: about
 * a quarter of what an answer of `room` tokens holds, since the model may
 * think first, and since asking for a part a little too large costs more
 * than asking for one too small. A line of code comes to some 40 characters.
 */
export function linesPerCall(room: number, charsPerToken = CHARS_PER_TOKEN): number {
  return Math.max(10, Math.min(200, Math.floor((room * charsPerToken) / 40 / 4 / 10) * 10))
}

/** The tokens one answer's results may take together, when the rest of the next prompt takes `kept`. */
export function resultsRoom(window: number, maxAnswer: number, kept: number): number {
  // A little less than what is left: the loop's own remarks take some room too.
  return Math.min(window * RESULTS_SHARE, maxPromptTokens(window, maxAnswer) - kept - window * 0.02)
}
