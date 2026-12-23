// ornith's second answer in the run of 2026-12-24: 16,384 tokens of thinking,
// and nothing else. Here it is cut into the stretches it fell into, and its
// hand counts are read back. scripts/book-thinking.mjs counts each stretch's
// tokens, so nothing here may import what Node cannot find by itself (types
// are fine: Node takes them out).
import type { RunLane } from '../data'

/**
 * How many of a lane's output tokens were thinking. Z.ai and Claude Code say;
 * for Ollama, which does not, each answer's tokens are shared out by the
 * characters of its thinking, its text and its calls.
 */
export function thinkingTokens(lane: RunLane): number {
  if (lane.turn.reasoning) return lane.turn.reasoning
  return Math.round(
    lane.requests.reduce((sum, { output, said }) => {
      const all = said.thinking + said.text + said.calls
      return sum + (all ? ((output ?? 0) * said.thinking) / all : 0)
    }, 0)
  )
}

export type Work = 'task' | 'writing' | 'checking'

export interface Stretch {
  title: string
  work: Work
  /** The first words of the stretch, as they are in the thinking. */
  starts: string
  did: string
}

export const STRETCHES: readonly Stretch[] = [
  {
    title: 'What the task asks',
    work: 'task',
    starts: 'Now I understand the structure.',
    did: 'Goes over the four rules for a word, and works out what the test’s “snowman” remark means for the regular expression.'
  },
  { title: 'Collecting words', work: 'writing', starts: 'Now, let me generate 200 words.', did: 'Lists words by theme, crossing out the ones the workbook has.' },
  { title: 'How to go about it', work: 'writing', starts: 'This is getting long. Let me be systematic', did: 'Goes over the rules for a sentence again, and says it will write the file now. It does not.' },
  { title: 'The words, in groups', work: 'writing', starts: 'FAMILY (1-20):', did: 'Writes the list a first time, with pictures and sentences, changing its mind as it goes.' },
  { title: 'The list, line by line', work: 'writing', starts: 'Let me write them:\n\n1 man', did: 'Writes the list a second time, numbered up to 200. It has 195 words: some numbers are used up on repeats.' },
  { title: 'Looking for repeats', work: 'checking', starts: "That's 200. Let me double check I have exactly 200", did: 'Goes through the words again, group by group, and finds “200 unique words”.' },
  {
    title: 'Every sentence again',
    work: 'checking',
    starts: 'Now let me double-check each sentence contains',
    did: 'Writes the list a third time, to see that each word is in its sentence once.'
  },
  { title: 'Counting', work: 'checking', starts: 'Let me count total new words:', did: 'Counts the words by hand, gets 191, counts again and gets 195.' },
  { title: 'Five more', work: 'writing', starts: 'So I have 195, need 5 more', did: 'Picks five words to add, and is cut off at the start of the last one.' }
]

/** The thinking, cut where each stretch starts. */
export function cutIntoStretches(thinking: string): Array<Stretch & { text: string }> {
  const at = STRETCHES.map((stretch) => thinking.indexOf(stretch.starts))
  return STRETCHES.map((stretch, i) => {
    if (at[i]! < 0 || (i > 0 && at[i]! <= at[i - 1]!)) throw new Error(`"${stretch.starts}" is not where it should be`)
    return { ...stretch, text: thinking.slice(at[i], at[i + 1]) }
  })
}

export interface Tally {
  group: string
  words: string[]
  /** What the model made of it the first time, and the second. */
  first: number
  second: number
}

/** The groups the model counted by hand, twice: "Body: head, hair, … = 23", and later "Body (23): head(1) hair(2) …". */
export function handCounts(thinking: string): Tally[] {
  const [counting = '', again = ''] = thinking.slice(thinking.indexOf('Let me count total new words:')).split('Let me recount each group.')
  return [...counting.matchAll(/^([A-Z][a-z]+)(?:\/[a-z]+)?: (.+?) = (\d+)/gm)].map((m) => {
    const group = m[1]!
    const recount = [...(new RegExp(`^${group} \\(\\d+\\): (.+)$`, 'm').exec(again)?.[1] ?? '').matchAll(/[a-z]+\((\d+)\)/g)]
    return { group, words: m[2]!.split(', '), first: Number(m[3]), second: Number(recount.at(-1)?.[1]) }
  })
}

/** What is wrong with a line of the list, by the task's own rules ('' when nothing is). */
export function wordProblem(word: string, picture: string, sentence: string): string {
  if (!/^[a-z]+$/.test(word)) return 'not in small letters'
  if (!picture) return 'no picture'
  const times = sentence.match(new RegExp(`\\b${word}\\b`, 'g'))?.length ?? 0
  return times === 1 ? '' : times === 0 ? 'the word is not in its sentence' : `the word is in its sentence ${times} times`
}

/** The lines of a spelling list written as ['cat', '🐱', 'The cat naps in the sun.'], in either kind of quotes. */
export function spellingLines(source: string): Array<[word: string, picture: string, sentence: string]> {
  const quoted = /(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/.source
  return [...source.matchAll(new RegExp(`\\[\\s*${quoted}\\s*,\\s*${quoted}\\s*,\\s*${quoted}\\s*,?\\s*\\]`, 'g'))].map((m) => {
    const text = (i: number) => (m[i] ?? m[i + 1] ?? '').replace(/\\(.)/g, '$1')
    return [text(1), text(3), text(5)]
  })
}
