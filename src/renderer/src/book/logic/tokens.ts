// CTB Code's estimate of a text's tokens in the first two scored runs: 3.5
// characters a token, for everything. Now it starts from the server's count
// of the last prompt (src/shared/prompt-size.ts).
export const CHARS_PER_TOKEN_THEN = 3.5

export function estimateThen(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN_THEN)
}
