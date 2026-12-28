// The book's figures and tools, by the name a chapter uses to place one:
//
//   ```widget tokenizer
//   A sentence on what it shows (the caption; on GitHub, all that shows).
//   ```
//
// Widget.tsx draws each; test/book.test.ts checks that every name a chapter
// uses is here, and every name here is used.

export const WIDGET_NAMES = [
  'book-map',
  'token-stream',
  'tokenizer',
  'next-token',
  'token-walk',
  'chat-template',
  'resend',
  'turn-cost',
  'kv-cache',
  'cache-timeline',
  'trim-sim',
  'window-overflow',
  'memory-fit',
  'speed-limit',
  'time-split',
  'tool-call-flow',
  'call-parser',
  'double-clip',
  'edit-miss',
  'cut-off',
  'turn-timeline',
  'cap-reminders',
  'first-prompt',
  'thinking-share',
  'think-or-not',
  'thinking-stretches',
  'hand-count',
  'reread-map',
  'room-to-work',
  'next-step',
  'whole-function',
  'two-harnesses',
  'streak-merge',
  'hedge-finder',
  'type-or-set',
  'hidden-message'
] as const

export type WidgetName = (typeof WIDGET_NAMES)[number]

export function isWidgetName(name: string): name is WidgetName {
  return (WIDGET_NAMES as readonly string[]).includes(name)
}
