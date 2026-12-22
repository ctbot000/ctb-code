// How CTB Code cuts a tool result that is too long for the window. It lives
// here, not with the tools, so the book's figures, which run in the page,
// cut as the loop does.

/** What stands where the middle was. */
const note = (missing: number): string => `\n\n… [${missing} characters omitted to save context] …\n\n`
const NOTES = /\n\n… \[(\d+) characters omitted to save context\] …\n\n/g

/**
 * Cut a long text in the middle, keeping its start and end, with a note of
 * how much is missing. A result is cut more than once on its way to the
 * model (by its tool, by the loop, and again when the window is short), and
 * the note has to stay true: it counts against `max`, so a second cut of the
 * same size changes nothing, and a smaller one adds what the first took out.
 */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const missingIn = (part: string) => [...part.matchAll(NOTES)].reduce((sum, m) => sum + Number(m[1]) - m[0].length, 0)
  // Room for the longest note this text can need.
  const room = Math.max(0, max - note(text.length + missingIn(text)).length)
  const head = Math.floor(room * 0.6)
  const tail = room - head
  const middle = text.slice(head, text.length - tail)
  return text.slice(0, head) + note(middle.length + missingIn(middle)) + text.slice(text.length - tail)
}
