// Words that mark where a writer decided not to check (Checking an agent's
// work): an agent's reasoning is worth reading at exactly these places.

export const HEDGES = [
  'presumably',
  'probably',
  'i assume',
  'assuming',
  'i think',
  'i believe',
  'i guess',
  'should be',
  'should work',
  'should handle',
  'likely',
  'seems',
  'looks like',
  'might',
  'maybe',
  'perhaps',
  'apparently',
  'supposedly',
  'i expect'
] as const

export interface Span {
  start: number
  end: number
  word: string
}

/** Every hedge in `text`, whole words only, in order, case ignored. */
export function findHedges(text: string): Span[] {
  const spans: Span[] = []
  const lower = text.toLowerCase()
  for (const word of HEDGES) {
    let from = 0
    for (;;) {
      const at = lower.indexOf(word, from)
      if (at < 0) break
      const before = at === 0 ? '' : lower[at - 1]!
      const after = lower[at + word.length] ?? ''
      if (!/[a-z0-9']/.test(before) && !/[a-z0-9]/.test(after)) spans.push({ start: at, end: at + word.length, word })
      from = at + word.length
    }
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  // A shorter hedge inside a longer one ("should" in "should be") counts once.
  return spans.filter((span, i) => !spans.slice(0, i).some((s) => s.start <= span.start && s.end >= span.end))
}
