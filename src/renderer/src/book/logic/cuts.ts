// The results the second scored run cut twice (Tool calls are text too).
// That build's Read cut a long file to maxResultChars, 17,203 characters in
// a 32K window, with a note in the middle; then the loop cut every result
// again at the same size, which took out exactly that note and put in its
// own. Each cut below was reproduced from kids-world at d1c37af, with that
// build's Read numbering and the cut applied twice, and matches the result
// the model got character for character.

export interface Cut {
  /** The request whose answer asked for the read. */
  n: number
  file: string
  /** The first line asked for, when not the first of the file. */
  from?: number
  /** Characters of the read as the tool numbered it, before any cut. */
  whole: number
  /** The characters the note the model got said were missing. */
  said: number
  /** The lines the cut ran from and to. */
  lines: [number, number]
}

export const CUT_TO = 17203

/** The cut as that build made it. Its note came on top of `max`, so a second cut of the same size took out the note. */
export function clipThen(text: string, max: number): string {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.6)
  const tail = max - head
  const dropped = text.length - head - tail
  return `${text.slice(0, head)}\n\n… [${dropped} characters omitted to save context] …\n\n${text.slice(text.length - tail)}`
}

export const CUTS: readonly Cut[] = [
  { n: 1, file: 'public/js/profile.js', whole: 35588, said: 50, lines: [202, 620] },
  { n: 1, file: 'public/js/shared/stickers.js', whole: 26680, said: 49, lines: [85, 150] },
  { n: 1, file: 'public/js/shared/keeper.js', whole: 22423, said: 49, lines: [147, 252] },
  { n: 1, file: 'test/ranking.test.js', whole: 29622, said: 50, lines: [189, 409] },
  { n: 9, file: 'public/js/shared/stickers.js', whole: 26680, said: 49, lines: [85, 150] },
  { n: 9, file: 'public/js/shared/keeper.js', whole: 22423, said: 49, lines: [147, 252] },
  { n: 15, file: 'public/js/shared/stickers.js', from: 60, whole: 19980, said: 49, lines: [130, 150] },
  { n: 39, file: 'public/js/profile.js', whole: 35588, said: 50, lines: [202, 620] }
]

/** The number a cut's note gives: "… [18385 characters omitted to save context] …". */
export function noteSays(text: string): number | null {
  const match = /\[(\d+) characters omitted to save context\]/.exec(text)
  return match ? Number(match[1]) : null
}
