// CTB Code's own token estimate: about 3.5 characters a token for English
// and code (estimateTokens in src/main/agent/conversation.ts).
export const CHARS_PER_TOKEN = 3.5

export function estimate(chars: number): number {
  return Math.ceil(chars / CHARS_PER_TOKEN)
}
