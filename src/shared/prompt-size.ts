import { CHARS_PER_TOKEN } from './loop-limits'

// How many tokens is the next prompt? Only the server's tokenizer knows, and
// it says so after the fact: every answer comes with the count of the prompt
// it answered. So the loop starts from the last count and guesses only at
// what changed since, instead of guessing at the whole prompt each time.

/** No tokenizer gets this many characters into a token of ordinary text. */
const IMPLAUSIBLE = 8

export class PromptSize {
  private last: { chars: number; tokens: number } | null = null

  /** The server counted a prompt of `chars` characters as `tokens` tokens. */
  counted(chars: number, tokens: number): void {
    // Some servers count only what they had to read, leaving out what their
    // cache still held. That is no size for the prompt.
    if (tokens > 0 && chars / tokens < IMPLAUSIBLE) this.last = { chars, tokens }
  }

  /** The conversation was replaced: the last count says nothing about the new one. */
  forget(): void {
    this.last = null
  }

  /** Characters to a token in text not counted yet: the usual figure, or fewer if this conversation has run denser. */
  get charsPerToken(): number {
    return this.last ? Math.min(CHARS_PER_TOKEN, this.last.chars / this.last.tokens) : CHARS_PER_TOKEN
  }

  /** The tokens in a prompt of `chars` characters. */
  tokens(chars: number): number {
    if (!this.last) return Math.ceil(chars / CHARS_PER_TOKEN)
    return Math.max(1, Math.ceil(this.last.tokens + (chars - this.last.chars) / this.charsPerToken))
  }
}
