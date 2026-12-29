// How a Bash command is put together: the programs it starts, the words that
// each one gets, and what joins them.
//
// This is for questions like "did that run the tests?", where a good guess
// will do. Whether a command may run is decided in tools/read-only.ts, where
// it will not. Written by hand, because the usual library for this,
// shell-quote, drops the ends of lines and takes a heredoc's text for words,
// and the commands that models write are full of both.

export interface Part {
  /** Its words as the program gets them, from the program on. */
  words: string[]
  /** What joins it to the next one: && || | ; & or a new line. Empty at the end. */
  then: string
}

/** A gap, a comment, where output goes, what joins two commands, a bracket, text in quotes, or a bit of a word. */
const PIECE = /([ \t]+|\\\n)|(#.*)|((?:\d*|&)[<>]+[&|]?)|(&&|\|\|?&?|&|;+|\n)|([()])|'([^']*)'|"((?:\\[^]|[^"\\])*)"|\\(.)|(\$\(|`[^`]*`|[^\s'"\\|;&<>()#`$\d]+|[^])/gy

/** What stands before a program, and is none itself: A=b, npx, timeout 60… */
const BEFORE = /^(\w+=[^]*|npx|bunx|pnpx|time|g?timeout|nice|caffeinate|env|exec|command|nohup|sudo|do|then|else|elif|if|while|until|!|\{|-.*|[\d.]+[smh]?)$/

function fromProgram(words: string[]): string[] {
  // perl -e 'alarm 60; exec @ARGV' is the timeout of a Mac, which has none.
  const rest = words.slice(words.findIndex((word) => /\bexec @ARGV/.test(word)) + 1)
  const at = rest.findIndex((word) => !BEFORE.test(word))
  return at < 0 ? [] : rest.slice(at)
}

export function partsOf(script: string): Part[] {
  const parts: Part[] = []
  let words: string[] = []
  let word: string | null = null
  /** The next word is not for the program: it says where the output goes. */
  let aside = false
  /** Open brackets of a $(…), which belongs to its word as a whole, and where in the word it began. */
  let depth = 0
  let began = 0
  const endWord = (): void => {
    if (word === null) return
    if (!aside) words.push(word)
    aside = false
    word = null
  }
  /** What stands in a $(…) runs first. */
  const inside = (command: string): void => void parts.push(...partsOf(command).map((part) => ({ ...part, then: part.then || ';' })))
  const endPart = (then: string): void => {
    endWord()
    aside = false
    const [program = '', option = '', inner = ''] = (words = fromProgram(words))
    if (/^(.*\/)?(ba|da|z)?sh$/.test(program) && /^-\w*c$/.test(option)) {
      const own = partsOf(inner)
      parts.push(...own.slice(0, -1), ...own.slice(-1).map((last) => ({ ...last, then })))
    } else if (words.length) parts.push({ words, then })
    words = []
  }
  const text = script
    // What a program reads from a heredoc is no command.
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n(?:[^]*?\n)??\s*\2(?=\s|$)/g, '$3')
    // Nor is the name of a function.
    .replace(/(^|[;\n]\s*)(?:function\s+)?\w+\s*\(\)\s*\{/g, '$1{')
  for (const [piece, gap, comment, aim, join, bracket, single, double, escaped, rest] of text.matchAll(PIECE)) {
    if (depth) {
      depth += bracket === '(' || rest === '$(' ? 1 : bracket ? -1 : 0
      if (!depth) inside(word!.slice(began))
      word += piece
    } else if (gap || bracket) endWord()
    else if (aim) {
      endWord()
      aside = true
    } else if (join) endPart(join)
    else if (!comment || word !== null) {
      word = (word ?? '') + (single ?? double ?? escaped ?? piece)
      if (rest === '$(') {
        depth = 1
        began = word.length
      } else if (double?.includes('$(')) inside(double.slice(double.indexOf('$(') + 2, double.lastIndexOf(')')))
    }
  }
  endPart('')
  return parts
}
