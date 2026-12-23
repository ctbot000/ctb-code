import search from 'approx-string-match'
import { diffLines } from 'diff'

// What to do with an Edit that names a text the file does not have. A model
// writes that text from memory, and gets it slightly wrong: spaces that are
// not there, a word, a line it remembers wrapped over several.
//
// Where only the spaces around the text are wrong, there is nothing to guess:
// the edit goes in without them (withoutStraySpaces). Any other edit the
// model has to send again. But the file has something close, and seeing that
// is worth more than "not found" (editMiss).
//
// This lives here, not with the tools, so that the book can show it at work.

export interface ClosestText {
  /** Where it is in the text searched. */
  start: number
  end: number
  /** Nothing differs but spaces and line breaks, and what is extra at the ends. */
  same: boolean
  /** What the text wanted has before and after it that is not there ('' for nothing). */
  extraBefore: string
  extraAfter: string
}

/** Above this (characters searched times characters wanted), a search takes seconds. */
const TOO_MUCH = 2e10

/** A text without its spaces and line breaks, and where in it each character left was. */
function withoutSpaces(text: string): { chars: string; at: Uint32Array } {
  const at = new Uint32Array(text.length)
  let n = 0
  for (let i = 0; i < text.length; i++) if (!/\s/.test(text[i]!)) at[n++] = i
  return { chars: text.replace(/\s+/g, ''), at }
}

/** A word, a sign, or a line of them: its characters without spaces, and where it is. */
interface Piece {
  chars: string
  start: number
  end: number
}
const joined = (pieces: Piece[]) => pieces.map((p) => p.chars).join('')

/** A part of a text, what of the text wanted it stands for (`from` and `to`), and how many characters differ. */
interface Found {
  start: number
  end: number
  from: number
  to: number
  errors: number
}

/**
 * The part of `text`, a text without spaces, that is closest to `wanted`: the
 * one with the fewest characters to change, add or leave out. Two fifths may
 * differ, or one fifth of a very short text, which is otherwise close to
 * anything.
 */
function nearest(text: string, wanted: string): Found | null {
  let words = [...wanted.matchAll(/[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu)].map((m): Piece => ({ chars: m[0], start: m.index, end: m.index + m[0].length }))
  const pattern = joined(words)
  const allowed = Math.floor(pattern.length * (pattern.length < 15 ? 0.2 : 0.4))
  if (allowed < 1 || text.length * pattern.length > TOO_MUCH) return null
  const best = search(text, pattern, allowed)[0]
  if (!best) return null

  // All of `wanted` was matched with something. But what it has extra at its
  // ends, "... " before a list or a comment that is not there, was matched
  // with whatever stands in that place. Count the pieces at one end that the
  // file has nothing like: two thirds or more of them differs from what is there.
  const part = text.slice(best.start, best.end)
  const unlike = (pieces: Piece[], atEnd: boolean, atMost = 20): number => {
    let [count, most] = [0, -1]
    for (let n = 1; n < pieces.length && n <= atMost; n++) {
      const [end, rest] = atEnd ? [pieces.slice(-n), pieces.slice(0, -n)] : [pieces.slice(0, n), pieces.slice(n)]
      const chars = joined(end)
      if (chars.length > best.errors * 2) break
      const found = search(part, joined(rest), best.errors)[0]!
      const there = atEnd ? part.slice(found.end) : part.slice(0, found.start)
      const differ = search(there, chars, chars.length)[0]?.errors ?? chars.length
      const over = differ * 3 - chars.length * 2
      if (over >= 0 && over > most) [count, most] = [n, over]
    }
    return count
  }
  // Whole lines first, then words of the first line and the last.
  let lines: Piece[] = []
  for (const word of words) {
    const line = lines.at(-1)
    if (line && !wanted.slice(line.end, word.start).includes('\n')) Object.assign(line, { chars: line.chars + word.chars, end: word.end })
    else lines.push({ ...word })
  }
  lines = lines.slice(unlike(lines, false))
  lines = lines.slice(0, lines.length - unlike(lines, true))
  const [firstLine, lastLine] = [lines[0]!, lines.at(-1)!]
  words = words.filter((w) => w.start >= firstLine.start && w.end <= lastLine.end)
  words = words.slice(unlike(words, false, words.filter((w) => w.end <= firstLine.end).length))
  words = words.slice(0, words.length - unlike(words, true, words.filter((w) => w.start >= lastLine.start).length))
  const tight = search(part, joined(words), best.errors)[0]!
  return { start: best.start + tight.start, end: best.start + tight.end, from: words[0]!.start, to: words.at(-1)!.end, errors: tight.errors }
}

const WORD = /[\p{L}\p{N}_$]/u
const LOW_SURROGATE = /[\uDC00-\uDFFF]/
const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1
const lineEnd = (text: string, at: number) => at + /^[^\n]*/.exec(text.slice(at))![0].trimEnd().length
const length = (text: string) => text.replace(/\s+/g, '').length

/** The part of `text` closest to `wanted`, or null when nothing in it is close. Spaces and line breaks do not count. */
export function closestText(text: string, wanted: string): ClosestText | null {
  const pattern = withoutSpaces(wanted)
  if (!pattern.chars) return null
  const file = withoutSpaces(text)
  const at = file.chars.indexOf(pattern.chars)
  const found: Found | null =
    at >= 0
      ? { start: at, end: at + pattern.chars.length, from: pattern.at[0]!, to: pattern.at[pattern.chars.length - 1]! + 1, errors: 0 }
      : nearest(file.chars, wanted)
  if (!found) return null
  let [start, end] = [file.at[found.start]!, file.at[found.end - 1]! + 1]
  let { from, to, errors } = found
  // Whole words and characters.
  while (start > 0 && ((WORD.test(text[start - 1]!) && WORD.test(text[start]!)) || LOW_SURROGATE.test(text[start]!))) start--
  while (end < text.length && ((WORD.test(text[end - 1]!) && WORD.test(text[end]!)) || LOW_SURROGATE.test(text[end]!))) end++

  // What `wanted` has extra on the line it begins or ends with may stand for
  // something else there: a wrong first word, not one too many. So it does if
  // the file's line has something to spare, and not much more. Then the whole
  // line is meant.
  const [firstLine, lastLine] = [lineStart(wanted, from), lineEnd(wanted, to)]
  const spare = (extra: number, rest: number) => extra > 0 && rest > 0 && rest <= extra * 2 + 4
  if (spare(length(wanted.slice(firstLine, from)), length(text.slice(lineStart(text, start), start)))) {
    start = lineStart(text, start) + /^\s*/.exec(text.slice(lineStart(text, start)))![0].length
    from = firstLine
    errors++
  }
  if (spare(length(wanted.slice(to, lastLine)), length(text.slice(end, lineEnd(text, end))))) {
    end = lineEnd(text, end)
    to = lastLine
    errors++
  }
  // A line's indentation, where the line wanted has some.
  if (/^\s/.test(wanted.slice(firstLine)) && !text.slice(lineStart(text, start), start).trim()) start = lineStart(text, start)
  return { start, end, same: errors === 0, extraBefore: wanted.slice(0, from).trim(), extraAfter: wanted.slice(to).trim() }
}

/** An edit's two texts, and what was left out of both. */
export interface FixedEdit {
  oldText: string
  newText: string
  /** The spaces and line breaks that `text` does not have before and after the old text ('' for none). */
  strayBefore: string
  strayAfter: string
}

/**
 * An edit whose old text is not in `text` only because of spaces or line
 * breaks around it, with those left out. Null when anything else is wrong
 * with it, or when leaving them out would be a guess:
 *
 * - The text without them is there more than once, or as part of a longer word.
 * - One of them is a line break, and in `text` the line goes on there: not
 *   `return x` and a break, but `return x + 1`.
 * - The new text does not have the same ones, so they may be what the edit is
 *   about. (A new text that is empty has nothing to leave out.)
 * - They indent the first of several new lines. The indentation of the others
 *   is then likely to be wrong as well.
 */
export function withoutStraySpaces(text: string, oldText: string, newText: string): FixedEdit | null {
  const core = oldText.trim()
  const at = text.indexOf(core)
  if (!core || at < 0 || text.indexOf(core, at + 1) >= 0) return null
  const end = at + core.length
  if (WORD.test(core[0]!) && WORD.test(text[at - 1] ?? '')) return null
  if (WORD.test(core.at(-1)!) && WORD.test(text[end] ?? '')) return null

  // Of the spaces around it, the ones nearest to it that the file has too are right.
  const [before, after] = [/^\s*/.exec(oldText)![0], /\s*$/.exec(oldText)![0]]
  let [first, last] = [0, 0]
  while (first < before.length && text[at - 1 - first] === before.at(-1 - first)) first++
  while (last < after.length && text[end + last] === after[last]) last++
  const strayBefore = before.slice(0, before.length - first)
  const strayAfter = after.slice(last)

  const startsLine = !text.slice(lineStart(text, at), at).trim()
  const endsLine = lineEnd(text, end) === end
  if ((strayBefore.includes('\n') && !startsLine) || (strayAfter.includes('\n') && !endsLine)) return null

  if (newText) {
    if (strayBefore && /^\s*/.exec(newText)![0] !== before) return null
    if (strayAfter && /\s*$/.exec(newText)![0] !== after) return null
  }
  const fixed = {
    oldText: oldText.slice(strayBefore.length, oldText.length - strayAfter.length),
    newText: newText && newText.slice(strayBefore.length, newText.length - strayAfter.length),
    strayBefore,
    strayAfter
  }
  const indents = startsLine && strayBefore !== '' && !strayBefore.endsWith('\n')
  // Where the old text has several lines, the file has shown the others' indentation to be right.
  if (indents && !core.includes('\n') && fixed.newText.trim().includes('\n')) return null
  return fixed
}

/** What the tool's answer says of an edit that went in like that. */
export function strayNote({ strayBefore, strayAfter }: FixedEdit): string {
  const where = [strayBefore && 'before', strayAfter && 'after'].filter(Boolean).join(' and ')
  return `old_string had spaces or line breaks ${where} the text that the file does not have there, so the edit was made without them.`
}

/** A text longer than this is not shown whole, only the lines that differ. */
const SHOWN = 2000

/**
 * The tool's answer to an Edit whose `wanted` is not in `text`, the contents
 * of `file`: what is wrong with it, where the closest text is, and, last, that
 * text to copy. `firstLine` is the number of the text's first line.
 *
 * What is wrong comes first and the text comes last because that worked best
 * of the wordings tried on ornith-1.5:9b, after edits it had really got wrong.
 */
export function editMiss(file: string, text: string, wanted: string, firstLine = 1): string {
  const close = closestText(text, wanted)
  if (!close) return `old_string was not found in ${file}, and nothing there is close to it. Read the file again and copy the text exactly.`
  const { start, end, same, extraBefore, extraAfter } = close
  const found = text.slice(start, end)

  const lineOf = (at: number) => firstLine + text.slice(0, at).split('\n').length - 1
  const [from, to] = [lineOf(start), lineOf(end)]
  const [lineFrom, lineTo] = [lineStart(text, start), lineEnd(text, end)]
  const midLine = text.slice(lineFrom, start).trim() !== ''
  const place = midLine ? 'in the middle of ' : lineTo !== end ? 'at the start of ' : ''
  // A model may remember a long line as wrapped over several.
  const long = place && lineTo - lineFrom > 200 ? `, which is one line of ${(lineTo - lineFrom).toLocaleString('en-US')} characters` : ''
  const where = from !== to ? `lines ${from}-${to}` : `${place}line ${from}${long}`

  const [before, after] = [extraBefore, extraAfter].map((extra) => extra && `"${brief(extra)}"`)
  const why = [before && `the ${before} before it`, after && `the ${after} after it`].filter(Boolean).join(' and ') || (found === wanted.trim() ? 'the spaces around it' : 'its spaces or line breaks')
  const what = `old_string was not found in ${file}${same ? ` because of ${why}. The` : '. The closest'} text is ${where}.`
  const verb = (word: string) => (same ? word[0]!.toUpperCase() + word.slice(1) : `If that is the text you meant, ${word}`)
  if (found.length > SHOWN) {
    return `${what} ${verb('correct')} these lines of old_string, as the file has them, and send the edit again:\n\n${differences(wanted, found, from)}`
  }
  const times = text.split(found).length - 1
  const how = [
    `${verb('send')} the edit again with old_string exactly as below`,
    before || (midLine && /^\s/.test(wanted)) ? `, starting at its first character, without ${before ? `${before} or ` : ''}spaces before it` : '',
    times > 1 ? `, and more of the text around it, since it occurs ${times} times` : '',
    ', and change new_string to match:'
  ]
  return `${what} ${how.join('')}\n\n${found}`
}

/** A text on one line, and not a long one. */
function brief(text: string): string {
  const line = text.replace(/\s+/g, ' ')
  return line.length > 80 ? `${line.slice(0, 80)}…` : line
}

/** The lines of `found` that `wanted` has differently, numbered as in the file, up to about SHOWN characters. */
function differences(wanted: string, found: string, firstLine: number): string {
  const lines: string[] = []
  let line = firstLine
  for (const part of diffLines(wanted, found)) {
    if (part.removed) continue
    if (part.added) part.value.replace(/\n$/, '').split('\n').forEach((text, i) => lines.push(`${String(line + i).padStart(6)}\t${text}`))
    line += part.count
  }
  let shown = 0
  const fit = lines.filter((l) => (shown += l.length + 1) <= SHOWN)
  const more = lines.length - fit.length
  return fit.join('\n') + (more ? `\n(and ${more} more line${more === 1 ? '' : 's'})` : '')
}
