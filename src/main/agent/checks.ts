import type { ToolResult } from '../tools/types'
import { UnopenedPages } from './pages'
import { leftFailing, leftFailingElsewhere, leftOutdated, leftRunning, leftUnopened, leftUnrun, type Unchecked } from './reminders'
import { UnrunTests } from './tests'

// What a turn has changed and not checked: its pages (pages.ts) and its tests
// (tests.ts). Both kinds of lane keep track of it, CTB Code's own loop and the
// one that runs Claude Code. The model hears of it when few requests are left,
// and the user when the turn is over.

/** What the model has the tools for. It is not asked for more. */
export interface Means {
  open: boolean
  run: boolean
}

export class Checks {
  readonly pages: UnopenedPages
  readonly tests: UnrunTests

  constructor(cwd: string) {
    this.pages = new UnopenedPages(cwd)
    this.tests = new UnrunTests(cwd)
  }

  startTurn(): void {
    this.pages.startTurn()
    this.tests.startTurn()
  }

  /** Notes what a tool call did. Returns the pages that have to be opened because of it, and did not before. */
  async after(input: Record<string, unknown>, result: ToolResult, started: number): Promise<string[]> {
    const [unopened] = await Promise.all([this.pages.after(input, result.display, started), this.tests.after(input, result, started)])
    return unopened
  }

  /** What is still to be checked before the work is done. */
  unchecked({ open, run }: Means): Unchecked {
    return this.toCheck(open ? this.pages.names : [], open ? this.pages.failed : [], run ? this.tests.names : [], run ? this.tests.failed : [])
  }

  /** Of that, what to ask for now that the model calls the work done. */
  toAskFor(means: Means): Unchecked {
    const { unopened, failed, unrun, failedTests } = this.unchecked(means)
    return this.toCheck(
      unopened.length ? this.pages.toAskFor() : [],
      failed.length ? this.pages.failedToAskFor() : [],
      unrun.length ? this.tests.toAskFor() : [],
      failedTests.length ? this.tests.failedToAskFor() : []
    )
  }

  /** What the user should know now that the turn is over, whatever the model says of its work. */
  warnings(means: Means): string[] {
    const { unopened, unrun, failedTests } = this.unchecked(means)
    const outdated = means.run ? this.tests.outdated : []
    const others = (tests: string[]) => tests.filter((test) => !outdated.includes(test))
    const { elsewhere } = this.tests
    const said = (tests: string[], words: (tests: string[]) => string) => (tests.length ? [words(tests)] : [])
    return [
      ...said(unopened, leftUnopened),
      ...this.pages.faults,
      ...said(this.pages.unseenEnds, leftRunning),
      ...said(others(unrun), leftUnrun),
      ...said(outdated, leftOutdated),
      ...said(others(failedTests).filter((test) => !elsewhere.includes(test)), leftFailing),
      ...said(others(failedTests).filter((test) => elsewhere.includes(test)), leftFailingElsewhere)
    ]
  }

  private toCheck(unopened: string[], failed: string[], unrun: string[], failedTests: string[]): Unchecked {
    return { unopened, failed, whatFailed: this.pages.whatFailed(failed), unrun, failedTests }
  }
}
