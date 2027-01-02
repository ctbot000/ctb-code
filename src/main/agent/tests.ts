import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, parse, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { projectFiles } from '../tools/search'
import type { ToolResult } from '../tools/types'
import { blamedIn, needsBrowser, resultOf, saysPassed, titlesIn } from './test-results'
import { TEST_FILE, testRun, testsRunBy } from './test-runs'
import { ASKS, fateOf, inProject, Waiting } from './waiting'

// Tests that nobody has run since the model changed them, or what they test,
// and tests that failed when they were last run.
//
// In the fifth scored run, Qwen wrote 117 tests for its game, said "Now let me
// run the tests", and never did (book/checking-the-work.md). A test that
// nobody has run says as little as a page that nobody has opened. So the loop
// keeps track of those, too, and asks (AgentLoop.askToCheck).
//
// In the sixth, Muse ran its own tests and broke one that the project had: the
// one right beside a file that it changed. So those count, too.
//
// And a test that was run is not yet a test that passes. A small model ran one,
// saw it fail, had no requests left, and wrote that it had mended the cause.

/** What a test is named after: "game" for game.test.js, test_game.py and __tests__/game.js, "Game" for GameTest.java. */
const subjectOf = (test: string): string => parse(test).name.replace(/[._-](test|spec)$|^test_|(?<=\w)Tests?$/, '')
/** The folders a file is in, without those that say no more than that there are tests in them, or sources. */
const placeOf = (file: string): string[] => dirname(file).split('/').filter((folder) => !/^(\.|_*(tests?|specs?)_*|unit|src|lib|app|main)$/i.test(folder))
/** Whether all of these folders are among the others, in the same order. */
const within = (some: string[], all: string[]): boolean => all.reduce((next, folder) => next + Number(folder === some[next]), 0) === some.length
const languageOf = (file: string): string => parse(file).ext.replace(/^\.([cm]?[jt]sx?|vue|svelte|astro)$/, 'js')

/**
 * The tests of a file, among the files of its project: those named after it
 * that are beside it, or where the tests of its folder are. A test that may as
 * well be of another file with that name, in another folder, is left out.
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

/** How many tests a sentence can name. */
const NAMED = 3

/** What failed when the model last ran it: a test, or a command where it is not clear which of its tests it was, or where it was many. */
export class FailedTests {
  /** By name, with the tests that it may have been. */
  private readonly failed = new Map<string, Set<string>>()
  /** Of those, the ones that failed before the last change. It may have mended them. */
  private readonly before = new Set<string>()
  /** Those that the model was asked about in this turn, and how often it was asked. */
  private readonly asked = new Set<string>()
  private asks = 0
  /** The tests that the model has changed in this turn, and those of the files that it has. */
  private readonly its = new Set<string>()

  constructor(private readonly cwd: string) {}

  /** What failed in an earlier turn was said at its end. */
  startTurn(): void {
    this.failed.clear()
    this.before.clear()
    this.asked.clear()
    this.asks = 0
    this.its.clear()
  }

  /** The model has changed a file, which has these tests. */
  changed(tests: string[] = []): void {
    for (const test of tests) this.its.add(test)
    for (const name of this.failed.keys()) this.before.add(name)
  }

  /** Notes how the tests in a command came out. Says whether they ran at all, as far as anyone can tell. */
  async after(command: string, exitCode: number | null, said: string): Promise<boolean> {
    const output = stripVTControlCharacters(said)
    if (!testRun(command, [])) {
      // A hook may have run them, in a git push, or this shows the log of an earlier command.
      if (saysPassed(output)) this.failed.clear()
      return true
    }
    const tests = (await projectFiles(this.cwd)).filter((file) => TEST_FILE.test(file))
    const { files, all, name, tells, folders, undone } = testRun(command, tests)!
    // One of the project's that only runs in a browser has failed here all along.
    if (files.length === 1 && needsBrowser(output) && !this.its.has(files[0]!)) {
      this.ranAgain(files)
      return true
    }
    const result = resultOf(output, exitCode, tells)
    if (result === 'not run') return false
    // Somewhere else, or on code that is put back right after, to see them fail: that says nothing of what the model leaves.
    if (result === 'failed' && (undone || !this.isHere(folders))) return true
    this.ranAgain(files, all)
    if (result === 'failed') {
      const blamed = await this.blamed(output, files)
      if (blamed.length && blamed.length <= NAMED) for (const test of blamed) this.fails(test, [test])
      else this.fails(name, blamed.length ? blamed : files)
    }
    return true
  }

  /** What is known of these tests from before no longer counts. */
  private ranAgain(files: string[], all = false): void {
    for (const [earlier, maybe] of this.failed) {
      for (const file of files) maybe.delete(file)
      if (all || !maybe.size) this.failed.delete(earlier)
    }
  }

  private fails(name: string, maybe: string[]): void {
    this.failed.set(name, new Set(maybe))
    this.before.delete(name)
  }

  /** Which of these tests failed: those that the output names, or those with the titles in it. */
  private async blamed(output: string, files: string[]): Promise<string[]> {
    const named = blamedIn(output, files)
    if (named.length || files.length < 2) return named
    const titles = titlesIn(output)
    const texts = await Promise.all(titles.length ? files.map((file) => readFile(join(this.cwd, file), 'utf8').catch(() => '')) : [])
    return files.filter((_, i) => titles.some((title) => texts[i]?.includes(title)))
  }

  /** Whether a command that goes to these folders, one after the other, is still in the project. */
  private isHere(folders: string[]): boolean {
    if (folders.some((folder) => /[$`]|^-/.test(folder))) return false
    return inProject(this.cwd, resolve(this.cwd, ...folders.map((folder) => folder.replace(/^~(?=\/|$)/, homedir())))) !== null
  }

  /** A page has loaded this test, and may show how it came out. */
  delete(test: string): void {
    this.failed.delete(test)
  }

  /** A test that the model wrote only to try something may be gone by now. */
  get names(): string[] {
    return [...this.failed].filter(([, maybe]) => !maybe.size || [...maybe].some((file) => existsSync(join(this.cwd, file)))).map(([name]) => name)
  }

  /** Those that failed, and have not been run again although something has changed since. */
  get outdated(): string[] {
    return this.names.filter((name) => this.before.has(name))
  }

  /** Those of the project that failed, where the model has changed neither them nor what they test. */
  get elsewhere(): string[] {
    return this.names.filter((name) => {
      const maybe = this.failed.get(name)!
      return maybe.size > 0 && ![...maybe].some((test) => this.its.has(test))
    })
  }

  /** Which of `names` to ask about now that the model calls the work done: each once in a turn. It may have failed before the model came. */
  toAskFor(names: string[]): string[] {
    const now = names.filter((name) => !this.asked.has(name))
    if (!now.length || this.asks === ASKS) return []
    this.asks++
    for (const name of now) this.asked.add(name)
    return now
  }
}

export class UnrunTests {
  private readonly waiting = new Waiting()
  private readonly results: FailedTests
  /** Whether the model has changed anything in this turn. */
  changes = false

  constructor(private readonly cwd: string) {
    this.results = new FailedTests(cwd)
  }

  /** A test that did not run in one turn is still to be run in the next. */
  startTurn(): void {
    this.waiting.startTurn()
    this.results.startTurn()
    this.changes = false
  }

  /** Notes what a tool call did. */
  async after(input: Record<string, unknown>, { content, display }: ToolResult, started: number): Promise<void> {
    if (display?.kind === 'diff') await this.changed(display.path)
    // A page can run them, too.
    if (display?.kind === 'page') {
      for (const file of [display, ...(display.then ?? [])].flatMap(({ files }) => files)) {
        this.waiting.delete(file)
        this.results.delete(file)
      }
    }
    if (display?.kind !== 'command') return
    const command = String(input['command'])
    const named = (command.match(/[^\s'"`]+/g) ?? []).filter((word) => /\.\w+$/.test(word)).flatMap((word) => inProject(this.cwd, word) ?? [])
    for (const file of new Set([...this.waiting.names, ...named])) {
      const fate = await fateOf(this.cwd, file, started)
      if (fate === 'gone') this.waiting.delete(file)
      else if (fate === 'changed') await this.changed(file)
    }
    if (await this.results.after(command, display.exitCode, content)) this.settle(command)
  }

  /** A test was written or changed, or a file that has some. */
  private async changed(file: string): Promise<void> {
    this.changes = true
    const tests = TEST_FILE.test(file) ? [file] : testsOf(file, await projectFiles(this.cwd))
    this.results.changed(tests)
    for (const test of tests) this.waiting.add(test)
  }

  /** A command has run the tests, or was to, and you did not allow it: nobody needs to be asked for them again. */
  settle(command: string): void {
    for (const file of testsRunBy(command, this.waiting.names)) this.waiting.delete(file)
  }

  get names(): string[] {
    return this.waiting.names
  }

  /** What failed when it was last run, and does not wait to be run again after a change. */
  get failed(): string[] {
    return this.results.names.filter((name) => !this.waiting.has(name))
  }

  /** What failed when it was last run, before the last change. */
  get outdated(): string[] {
    return this.results.outdated
  }

  /** What failed when it was last run, and is not of the model's doing, as far as names tell. */
  get elsewhere(): string[] {
    return this.results.elsewhere
  }

  toAskFor(): string[] {
    return this.waiting.toAskFor()
  }

  /** None in a turn without a change: who asks how the tests come out has not asked to have them mended. */
  failedToAskFor(): string[] {
    return this.changes ? this.results.toAskFor(this.failed) : []
  }
}
