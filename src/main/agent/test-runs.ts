import { partsOf, type Part } from './commands'
import type { Tells } from './test-results'

// Which tests a command runs, and what it can say of how they came out.

/** What test files are called: game.test.js, test_game.py, game_test.go, GameTest.java… */
export const TEST_FILE =
  /[._-](test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_(test|spec)\.(py|go|rb|exs|dart|lua|cc|cpp)$|\wTests?\.(java|kt|cs|swift|php|scala)$|(^|\/)(__tests__\/.+\.[cm]?[jt]sx?|tests\/[^/]+\.rs)$/

/** Programs that only look at the files they are given, or move, check or format them. */
const NO_RUNNER = new Set(
  (
    'cat head tail less more sed awk grep egrep rg ls tree find wc diff cmp stat file which echo printf cd pwd test [ [[ git gh rm mv cp mkdir touch chmod ln tee ' +
    'sort uniq cut tr jq date seq read sleep wait export source set for done fi case esac } ps pgrep pkill kill lsof curl rsync tar open code eslint prettier biome tsc ruff ' +
    'black flake8 mypy gofmt rustfmt'
  ).split(' ')
)
/** What runs every test there is: npm test, node --test, pytest, make check, scripts/run-tests.sh… But not test.json. */
const ALL_TESTS = /(^|[/_.:-])(tests?|specs?|e2e|check|verify)(?!.*\.(json|ya?ml|md|txt|log|css|png|jpg)$)([/_.:-]|$)|^(vitest|jest|mocha|ava|pytest|unittest|tox|nox|rspec|phpunit|pest|ctest)$/i
/** Programs that run the script they are given. */
const RUNS_SCRIPTS = /^(node|python[\d.]*|ruby|perl|php|tsx|ts-node|(ba|da|z)?sh)$/
/** Or one that stands right there: node -e '…'. */
const INLINE = /^(-e|-c|-p|--eval|--print)$/
/**
 * What puts files back, or takes a test away: git stash pop, cp /tmp/game.js
 * js/game.js. Tests that ran before it in the same command ran on other code,
 * to see them fail.
 */
const PUTS_BACK = /^(cp|mv) .* (?![~$]|\/(tmp|var|private)\b)\S+$|^git (stash(?! (list|show)\b)|checkout|restore|reset|apply)\b|^patch\b|^(sed|perl) (.* )?-\w*i|^rm (.* )?(?![~$/])\S*(test|spec)/s

/** Programs that write no errors of their own to speak of. What they write after the tests is short. */
const QUIET = /^(rm|cp|mv|mkdir|touch|cd|true|export|kill|pkill|wait|sleep|echo|printf|date|git)$/

/** The program of a part, by its name. That of xargs is the one that it starts. */
const programOf = ({ words: [program = '', ...args] }: Part): string => ((program === 'xargs' && args.find((word) => !/^(-.*|\d+|\{\})$/.test(word))) || program).replace(/^.*\//, '')
/** The names in a word: itself, or those in the command whose output it is. Any other text with spaces is a message or a pattern. */
const namesIn = (word: string): string[] => (/\$\(|`/.test(word) ? (word.match(/[^\s'"`()$]+/g) ?? []) : /\s/.test(word) ? [] : [word])

function runs(part: Part): boolean {
  const { words } = part
  // node --check reads a file and does not run it, and npm install jest gets one.
  if (NO_RUNNER.has(programOf(part)) || /^(i|install|add|ci|uninstall|remove)$/.test(words[1] ?? '')) return false
  return programOf(part) !== 'node' || !words.some((word) => word === '--check' || word === '-c')
}

/** The words of a part that may name tests. */
function namesOf(part: Part): { files: string[]; tasks: string[] } {
  const args = part.words.slice(1)
  if (!RUNS_SCRIPTS.test(programOf(part))) return { files: part.words.flatMap(namesIn), tasks: part.words.flatMap(namesIn) }
  // In a script right there, as in node -e '/a/.test("b")', only a test's name says that it runs. For others, it is the script's own name.
  if (args.some((word) => INLINE.test(word))) return { files: args.flatMap((word) => word.match(/[^\s'"`()]+/g) ?? []), tasks: [] }
  return { files: args.flatMap(namesIn), tasks: args.slice(0, args.findIndex((word) => !word.startsWith('-')) + 1 || undefined).flatMap(namesIn) }
}

/** The names that a part gets from another one: from the loop it is in, or from what goes into its pipe. */
function handedTo(part: Part, parts: Part[]): string[] {
  const before = parts.slice(0, parts.indexOf(part))
  const loop = before.findLast(({ words: [program, name] }) => program === 'for' && part.words.some((word) => word.includes(`$${name}`) || word.includes(`\${${name}`)))
  if (loop) return loop.words.slice(3).flatMap(namesIn)
  const piped = part.words.includes('xargs') || (before.some(({ words }) => words[0] === 'read') && part.words.some((word) => word.startsWith('$')))
  return piped ? before.flatMap(({ words, then }) => (then === '|' ? words.flatMap(namesIn) : [])) : []
}

/** What a command does with the tests of a project. */
export interface TestRun {
  /** The tests that it runs. */
  files: string[]
  /** Whether it runs all there are. */
  all: boolean
  /** What to call it: by the test, when it runs just one, and else by the part of the command that runs them. */
  name: string
  tells: Tells
  /** The folders that it has gone to first. */
  folders: string[]
  /** Whether it puts something back after them. */
  undone: boolean
}

/**
 * Which of `tests`, those of a project, a command runs, or null when it runs
 * none. This is a guess from its words, and in doubt the answer is yes: to be
 * reminded of a test that has just run is worse than not to be reminded.
 */
export function testRun(command: string, tests: string[]): TestRun | null {
  const parts = partsOf(command)
  const testing = parts.flatMap((part, at) => {
    if (!runs(part)) return []
    const { files, tasks } = namesOf(part)
    const more = handedTo(part, parts)
    if (![...files, ...more].some((name) => TEST_FILE.test(name)) && ![...tasks, ...more].some((name) => ALL_TESTS.test(name))) return []
    // The `test` of npm test, npm run test and go test is no folder.
    const task = part.words[1] === 'run' ? part.words[2] : part.words[1]
    const names = [...files.filter((name) => name !== task || !/^[\w:-]+$/.test(name) || !ALL_TESTS.test(name)), ...more].map((name) => name.replace(/^\.\//, '').replace(/\/$/, ''))
    const any = names.some((name) => /[*?{]/.test(name) && ALL_TESTS.test(name))
    const named = any ? [] : tests.filter((file) => names.some((name) => name === file || name.endsWith(`/${file}`) || file.endsWith(`/${name}`) || file.startsWith(`${name}/`)))
    const all = any || (!named.length && !names.some((name) => TEST_FILE.test(name)))
    return [{ at, all, files: all ? tests : named, loop: more.join(' ') }]
  })
  const [first, last] = [testing[0], testing.at(-1)]
  if (!first || !last) return null

  const all = testing.some((run) => run.all)
  const files = all ? tests : tests.filter((file) => testing.some((run) => run.files.includes(file)))
  // tsc && npm test fails for either of them.
  let from = first.at
  while (from > 0 && parts[from - 1]!.then === '&&' && parts[from - 2]?.then !== '|' && !/^(cd|export|set|echo|mkdir)$/.test(parts[from - 1]!.words[0]!)) from--
  const text = (last.loop || parts.slice(from, last.at + 1).map(({ words, then }, i) => words.join(' ') + (from + i < last.at ? ` ${then.trim() || ';'} ` : '')).join('')).replace(/\s+/g, ' ')
  return {
    files,
    all,
    name: files.length === 1 && !all && from === first.at ? files[0]! : `“${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`,
    tells: {
      // The exit code is that of the last part, or in a && b of the first that failed.
      passed: parts.slice(first.at, -1).every(({ then }) => then === '&&'),
      failed: last.at === parts.length - 1,
      each: !!last.loop || !(testing.length === 1 || last.all || files.every((file) => last.files.includes(file))),
      last: parts.slice(last.at + 1).every((part, i) => parts[last.at + i]!.then === '|' || QUIET.test(programOf(part)))
    },
    folders: parts.slice(0, last.at).flatMap(({ words }) => (words[0] === 'cd' && words[1]) || []),
    undone: parts.slice(first.at + 1).some(({ words }) => PUTS_BACK.test(words.join(' ')))
  }
}

export const testsRunBy = (command: string, files: string[]): string[] => testRun(command, files)?.files ?? []
