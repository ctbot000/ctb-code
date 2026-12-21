// How CTB Code cuts a tool result that is too long for the window. It lives
// here, not with the tools, so the book's figures, which run in the page,
// cut as the loop does.

/** Cut a long text in the middle, keeping its start and end. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.6)
  const tail = max - head
  const dropped = text.length - head - tail
  return `${text.slice(0, head)}\n\n… [${dropped} characters omitted to save context] …\n\n${text.slice(text.length - tail)}`
}
