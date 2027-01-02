// Korean words that lean on the one before them, such as 을 and 를 after an
// object, and which of the two it has to be after a number. Three games of
// 2027-01-02 had it fixed in their text (Checking an agent's work).
// test/book-logic.test.ts checks their lines against the recorded session.

/** The digits as they are read at the end of a number. 10 is read 십, and 20 이십. */
const READ = ['십', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구']

/** How the end of a number is read, and whether that ends in a consonant. */
export function readEnd(n: number): { word: string; closed: boolean } {
  const word = n === 0 ? '영' : READ[n % 10]!
  // Unicode has the Hangul syllables in order, 28 to each beginning: the first of them ends in a vowel.
  return { word, closed: (word.charCodeAt(0) - 0xac00) % 28 > 0 }
}

/** The one of two particles that goes after a number, as the project's own helper picks it. */
export const josa = (n: number, closed: string, open: string): string => `${n}${readEnd(n).closed ? closed : open}`

/** A line of each game, with the number that it is filled in with at the end of `before`, and what has to stand there. */
export const GAMES: ReadonlyArray<{ name: string; code: string; fixed: string; closed: string; open: string; english: string }> = [
  { name: 'Haiku', code: "(t[1] - need) + '를 더해요", fixed: '를', closed: '을', open: '를', english: 'add …' },
  { name: 'Muse, Claude Code’s harness', code: "c.write + '을 쓰고 1을 올려요'", fixed: '을', closed: '을', open: '를', english: 'write …, and carry 1' },
  { name: 'Muse, CTB Code’s loop', code: "(q.a + q.b - 10) + ' 이예요.'", fixed: ' 이예요', closed: '이에요', open: '예요', english: 'it is …' }
]

/** Whether a fixed particle is right after a number. */
export const fits = (n: number, { fixed, closed, open }: (typeof GAMES)[number]): boolean => `${n}${fixed}` === josa(n, closed, open)
