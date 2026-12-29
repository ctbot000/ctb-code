import { dirname, parse } from 'node:path'
import type { ToolDisplay } from '@shared/types'
import { filesNamed } from '../tools/search'
import { fateOf, inProject, Waiting } from './waiting'

// Tests that nobody has run since the model changed them, or what they test.
//
// In the fifth scored run, Qwen wrote 117 tests for its game, said "Now let me
// run the tests", and never did (book/checking-the-work.md). A test that
// nobody has run says as little as a page that nobody has opened. So the loop
// keeps track of those, too, and asks (AgentLoop.askToCheck).
//
// In the sixth, Muse ran its own tests and broke one that the project had: the
// one right beside a file that it changed. So those count, too.

/** What test files are called: game.test.js, test_game.py, game_test.go, GameTest.java… */
const TEST_FILE =
  /[._-](test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_(test|spec)\.(py|go|rb|exs|dart|lua|cc|cpp)$|\wTests?\.(java|kt|cs|swift|php|scala)$|(^|\/)(__tests__\/.+\.[cm]?[jt]sx?|tests\/[^/]+\.rs)$/

/** Programs that only look at the files they are given, or move, check or format them. */
const NO_RUNNER = new Set(
  (
    'cat head tail less more sed awk grep egrep rg ls tree find wc diff stat file which echo printf cd pwd test [ [[ git rm mv cp mkdir touch chmod ln tee ' +
    'sort uniq cut tr sleep export set for done fi open code eslint prettier biome tsc ruff black flake8 mypy gofmt rustfmt'
  ).split(' ')
)
/** What stands before a program, and is none itself: A=b, npx, timeout 60… */
const BEFORE = /^(\w+=.*|npx|bunx|pnpx|time|timeout|env|exec|command|nohup|sudo|do|then|else|if|while|!|\{|-.*|[\d.]+[smh]?)$/
/** A word that stands for all the tests of a project: npm test, make check, node --test, npx vitest run… */
const ALL_TESTS = /(^|[/_.:-])(tests?|specs?|check|verify)([/_.:-]|$)|^(vitest|jest|mocha|ava|pytest|unittest|tox|nox|rspec|phpunit|pest|ctest)$/i

const wordsOf = (text: string): string[] => text.match(/[^\s'"`]+/g) ?? []

/**
 * Which of `files`, tests of a project, a command runs. This is a guess from
 * its words, and in doubt the answer is yes: to be reminded of a test that has
 * just run is worse than not to be reminded.
 */
export function testsRunBy(command: string, files: string[]): string[] {
  const parts = command
    // What a command types into a file, and where its output goes, is no command.
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[^]*?\n\s*\2(?=\s|$)/g, '$3')
    .replace(/\d*[<>]+(&\d|\s*[^\s;|&]+)/g, ' ')
    .split(/&&|[|;&\n()]+/)
    .map((part) => {
      const words = wordsOf(part)
      return words.slice(Math.max(0, words.findIndex((word) => !BEFORE.test(word))))
    })
  const runs = parts.filter(([program, first, ...more]) => {
    if (!program || NO_RUNNER.has(program.replace(/^.*\//, ''))) return false
    // node --check reads a file and does not run it, and npm install jest gets one.
    return !(program === 'node' && [first, ...more].some((word) => word === '--check' || word === '-c')) && !/^(i|install|add|ci|uninstall|remove)$/.test(first ?? '')
  })
  // A loop, or xargs, gets the names from another part.
  const handed = runs.some((words) => words.some((word) => word === 'xargs' || word.startsWith('$')))
  const words = (handed ? parts : runs).flat().map((word) => word.replace(/^\.\//, '').replace(/\/$/, ''))
  if (words.some((word) => /[*?{]/.test(word) && ALL_TESTS.test(word))) return files
  const named = files.filter((file) => words.some((word) => word === file || word.endsWith(`/${file}`) || file.endsWith(`/${word}`) || file.startsWith(`${word}/`)))
  if (named.length || words.some((word) => TEST_FILE.test(word))) return named
  return runs.flat().some((word) => ALL_TESTS.test(word)) ? files : []
}

/** What a test is named after: "game" for game.test.js, test_game.py and __tests__/game.js, "Game" for GameTest.java. */
const subjectOf = (test: string): string => parse(test).name.replace(/[._-](test|spec)$|^test_|(?<=\w)Tests?$/, '')
/** The folders a file is in, without those that say no more than that there are tests in them, or sources. */
const placeOf = (file: string): string[] => dirname(file).split('/').filter((folder) => !/^(\.|_*(tests?|specs?)_*|unit|src|lib|app|main)$/i.test(folder))
/** Whether all of these folders are among the others, in the same order. */
const within = (some: string[], all: string[]): boolean => all.reduce((next, folder) => next + Number(folder === some[next]), 0) === some.length
const languageOf = (file: string): string => parse(file).ext.replace(/^\.([cm]?[jt]sx?|vue|svelte|astro)$/, 'js')

/**
 * The tests of a file, among the files of its project that have its name in
 * theirs: those named after it that are beside it, or where the tests of its
 * folder are. A test that may as well be of another file with that name, in
 * another folder, is left out.
 */
export function testsOf(file: string, files: string[]): string[] {
  const { name, dir } = parse(file)
  const place = placeOf(file)
  const alike = files.filter((other) => languageOf(other) === languageOf(file))
  const twins = alike.filter((other) => !TEST_FILE.test(other) && parse(other).name === name && parse(other).dir !== dir).map(placeOf)
  return alike.filter((test) => {
    if (!TEST_FILE.test(test) || subjectOf(test) !== name) return false
    const near = placeOf(test)
    return within(near, place) && !twins.some((twin) => twin.length <= place.length && within(near, twin))
  })
}

export class UnrunTests {
  private readonly waiting = new Waiting()

  constructor(private readonly cwd: string) {}

  /** A test that did not run in one turn is still to be run in the next. */
  startTurn(): void {
    this.waiting.startTurn()
  }

  /** Notes what a tool call did. */
  async after(input: Record<string, unknown>, display: ToolDisplay | undefined, started: number): Promise<void> {
    if (display?.kind === 'diff') await this.changed(display.path)
    // A page can run them, too.
    if (display?.kind === 'page') for (const { files } of [display, ...(display.then ?? [])]) for (const file of files) this.waiting.delete(file)
    if (display?.kind !== 'command') return
    const command = String(input['command'])
    const named = wordsOf(command).filter((word) => /\.\w+$/.test(word)).flatMap((word) => inProject(this.cwd, word) ?? [])
    for (const file of new Set([...this.waiting.names, ...named])) {
      const fate = await fateOf(this.cwd, file, started)
      if (fate === 'gone') this.waiting.delete(file)
      else if (fate === 'changed') await this.changed(file)
    }
    // 127: there is no such program.
    if (display.exitCode !== 127) this.settle(command)
  }

  /** A test was written or changed, or a file that has some. */
  private async changed(file: string): Promise<void> {
    for (const test of TEST_FILE.test(file) ? [file] : testsOf(file, await filesNamed(this.cwd, parse(file).name))) this.waiting.add(test)
  }

  /** A command has run the tests, or was to, and you did not allow it: nobody needs to be asked for them again. */
  settle(command: string): void {
    for (const file of testsRunBy(command, this.waiting.names)) this.waiting.delete(file)
  }

  get names(): string[] {
    return this.waiting.names
  }

  toAskFor(): string[] {
    return this.waiting.toAskFor()
  }
}
