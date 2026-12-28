// Which shell commands only look at things, so that the gate lets them run
// without asking. A command's name does not tell: `git branch` lists, and
// `git branch -D main` deletes. So its words count, too, as bash will pass
// them on. Where that is not certain the answer is no, and the gate asks:
// a question too many is cheap.

/** Shell syntax that chains, pipes, redirects or substitutes commands: more runs than the first one, or a file is written. */
export const COMPOUND = /[;&|`<>\n]|\$\(/

/** These only look, whatever their options. */
const LOOKS = new Set(
  ['ls', 'pwd', 'cat', 'head', 'tail', 'wc', 'which', 'stat', 'du', 'df', 'echo', 'whoami', 'uname', 'grep', 'git status', 'git rev-parse', 'git ls-files']
)

/** These look, unless one of their words is like this. */
const LOOKS_UNLESS = new Map([
  ['find', /^-(delete|exec|ok|fprint|fls)/], // deletes, runs a command, or writes the names to a file
  ['rg', /^--(pre|hostname-bin)(=|$)/], // runs a program
  ['tree', /^-[^-]*[oR]/], // writes to a file, or to one in each folder
  ['file', /^(-[^-]*C|--co)/], // writes a file of magic numbers
  ['date', /^([^+-]|-[^-I]*s|--s)/], // sets the clock
  ['git diff', /^--out/], // writes to a file
  ['git log', /^--out/],
  ['git show', /^--out/],
  ['git blame', /^--out/]
])

export function isReadOnlyCommand(command: string): boolean {
  const line = command.trim()
  if (COMPOUND.test(line)) return false
  const name = /^(git )?[\w-]+(?=[ \t]|$)/.exec(line)?.[0] ?? ''
  if (LOOKS.has(name)) return true
  const words = plainWords(line.slice(name.length))
  if (!words) return false
  if (name === 'git branch') return onlyListsBranches(words)
  const more = LOOKS_UNLESS.get(name)
  return more !== undefined && !words.some((word) => more.test(word))
}

const LISTS = /^(-[alrv]+|--(all|remotes|verbose|show-current|sort|format|list|(no-)?(merged|contains|color|column)|points-at)(=.*)?)$/
/** With one of these, a name is what to look for. Without, it is a branch to make. */
const SEARCHES = /^(-l|--(list|(no-)?(merged|contains)|points-at)(=.*)?)$/

function onlyListsBranches(words: string[]): boolean {
  const options = words.filter((word) => word.startsWith('-'))
  return options.every((option) => LISTS.test(option)) && (options.length === words.length || options.some((option) => SEARCHES.test(option)))
}

/** The space between two words, or a piece of one: plain, after a backslash, in single or in double quotes, or a wildcard or a list for bash to fill in. */
const PIECE = /([ \t]+)|([^ \t\\'"$()#*?[{]+)|\\(.)|'([^']*)'|"((?:[^"\\$]|\\.|\$(?="))*)"|([*?[{])/y

/**
 * The words that bash makes of a text without any COMPOUND syntax: `"-delete"`
 * and `-d\elete` are both `-delete`. Null where only bash can tell, as with `$x`
 * or `{-delete,-print}`. A wildcard or a list is no trouble once the word has
 * begun as a name: what it stands for begins the same way, and is no option.
 */
export function plainWords(text: string): string[] | null {
  // bash 3.2, the Mac's own, changes some control characters.
  if (/(?!\t)\p{Cc}/u.test(text)) return null
  const words: string[] = []
  let word: string | null = null
  PIECE.lastIndex = 0
  while (PIECE.lastIndex < text.length) {
    const piece = PIECE.exec(text)
    if (!piece) return null
    const [, space, plain, escaped, single, double, wildcard] = piece
    if (space) {
      if (word !== null) words.push(word)
      word = null
      continue
    }
    word ??= ''
    if (wildcard && (word === '' || word.startsWith('-'))) return null
    word += plain ?? escaped ?? single ?? wildcard ?? double!.replace(/\\(["\\$])/g, '$1')
  }
  return word === null ? words : [...words, word]
}
