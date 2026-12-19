// The numbers that keep CTB Code's own loop on track (src/main/agent/loop.ts
// uses them). They live here so the book's figures, which run in the page,
// show the same numbers the loop runs with.

/** When this many requests are left in a turn, the model is asked to wrap up. */
export const WRAP_UP_LEFT = 5
/** Requests without a Write or Edit after which the model is asked to start, or to answer. */
export const IDLE_REQUESTS = 20
/** Reading the same lines this many times in one turn earns a remark. */
export const REREAD_TIMES = 3
/** Old tool results are trimmed when the conversation passes this share of the window… */
export const TRIM_AT = 0.7
/** …down to this share, so that trims are rare: each one costs a local model its prompt cache. */
export const TRIM_TO = 0.3

/** The longest tool result handed back, in characters, for a window of `tokens`. */
export function maxResultChars(tokens: number): number {
  return Math.max(3000, Math.min(60_000, Math.floor(tokens * 3.5 * 0.15)))
}

/** The most one Read returns: about 8% of the window, so a small window holds several files. */
export function maxReadChars(tokens: number): number {
  return Math.min(maxResultChars(tokens), Math.max(3000, Math.floor(tokens * 3.5 * 0.08)))
}
