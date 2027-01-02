import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { OpenedPage, PageClock, ToolDisplay } from '@shared/types'
import { fateOf, inProject, Waiting } from './waiting'

// Pages that the model has written or changed, and that nobody has opened since.
//
// Three models built the same game page, and none of them opened it. Two of
// the pages did not work: one stopped at an error as it loaded, the other took
// an answer and did nothing (book/checking-the-work.md). So the loop keeps
// track, and asks (AgentLoop.askToCheck).

export class UnopenedPages {
  /** The files each page asked for when it was last opened, itself included. */
  private readonly loaded = new Map<string, string[]>()
  private readonly waiting = new Waiting()
  /** What went wrong in each page when the model last opened it, in this turn, and what else than the page may be behind it. */
  private readonly wrong = new Map<string, { what: string; perhaps?: string }>()
  /** Of those, the ones that have not changed since. */
  private readonly broken = new Waiting()
  /** The clocks that the model has started in a page, such as that of a timed round, and whether it has seen one end. */
  private readonly clocks = new Map<string, PageClock>()

  constructor(private readonly cwd: string) {}

  /** A page that was not opened in one turn is still to be opened in the next: the first may have run out of requests. */
  startTurn(): void {
    this.waiting.startTurn()
    this.broken.startTurn()
    for (const page of this.wrong.keys()) this.mended(page)
    for (const page of this.unseenEnds) this.clocks.delete(page)
  }

  /** Notes what a tool call did. Returns the pages that have to be opened because of it, and did not before. */
  async after(input: Record<string, unknown>, display: ToolDisplay | undefined, started: number): Promise<string[]> {
    if (display?.kind === 'diff') return this.changed(display.path)
    if (display?.kind === 'command') return this.afterCommand(String(input['command']), started)
    if (display?.kind === 'page') {
      this.opened(display, display)
      // A script may follow a link. Then the window has shown that page, too.
      for (const page of display.then ?? []) this.opened(page, { ...display, scriptFailed: false, clock: undefined })
    }
    return []
  }

  private opened({ path, files, errors }: OpenedPage, { scriptFailed, typedNothing, clock, wantsMore }: { scriptFailed: boolean; typedNothing?: boolean; clock?: PageClock; wantsMore: boolean }): void {
    this.loaded.set(path, files)
    this.waiting.delete(path)
    this.mended(path)
    if (clock && this.clocks.get(path) !== 'passed') this.clocks.set(path, clock)
    const what = [errors && `it had ${errors} ${errors === 1 ? 'error' : 'errors'}`, scriptFailed && 'its script failed'].filter(Boolean).join(' and ')
    const perhaps = wantsMore ? 'its window cannot load what is outside the project' : scriptFailed && typedNothing && !errors ? 'the script made key events itself, which type nothing' : undefined
    if (what) this.wrong.set(path, { what, perhaps })
    // Without the internet, a page that is right can have errors, too.
    if (what && !wantsMore) this.broken.add(path)
  }

  private mended(page: string): void {
    this.wrong.delete(page)
    this.broken.delete(page)
  }

  get names(): string[] {
    return this.waiting.names
  }

  /** The pages that failed when the model last opened them, and that it has not changed since. */
  get failed(): string[] {
    return this.broken.names
  }

  /** What was wrong with these pages, as the model saw it itself. */
  whatFailed(pages: string[]): string {
    return pages
      .map((page) => {
        const { what, perhaps } = this.wrong.get(page)!
        return `When you last opened ${page}, ${what}${perhaps ? `, perhaps only because ${perhaps}` : ''}.`
      })
      .join(' ')
  }

  /**
   * What the user should know of the pages that were opened, once the turn is
   * over. A model that has seen its page fail may still call it done: ornith
   * took its own test for the fault (book/checking-the-work.md).
   */
  get faults(): string[] {
    return [...this.wrong]
      .filter(([page]) => !this.waiting.has(page))
      .map(([page, { what, perhaps }]) => `When the model last opened ${page}, ${what}, ${perhaps ? `perhaps only because ${perhaps}` : 'so it may not work'}.`)
  }

  /**
   * The pages that had a clock running when the model last looked. In two scored
   * runs the best game went wrong at the end of its timed round, and its model
   * had seen the first second of that (book/checking-the-work.md).
   */
  get unseenEnds(): string[] {
    return [...this.clocks].flatMap(([page, clock]) => (clock === 'runs' && !this.waiting.has(page) && !this.wrong.has(page) ? [page] : []))
  }

  /** The pages to have opened now that the model calls the work done. */
  toAskFor(): string[] {
    return this.waiting.toAskFor()
  }

  /** And those to have mended. */
  failedToAskFor(): string[] {
    return this.broken.toAskFor()
  }

  /** A file was written or changed: a page, or something that a page has asked for. */
  private async changed(file: string): Promise<string[]> {
    const pages = [...this.loaded].filter(([, files]) => files.includes(file)).map(([page]) => page)
    if (!pages.includes(file) && (await this.isPage(file))) pages.push(file)
    const added = pages.filter((page) => !this.waiting.has(page))
    for (const page of pages) {
      this.waiting.add(page)
      this.broken.delete(page)
      if (this.clocks.get(page) === 'passed') this.clocks.delete(page)
    }
    return added
  }

  /** A command may write files, too: looks at what the pages have asked for, and at the pages that the command names. */
  private async afterCommand(command: string, started: number): Promise<string[]> {
    const named = (command.match(/[^\s'"`;|&<>()]+\.html?\b/gi) ?? []).flatMap((name) => inProject(this.cwd, name) ?? [])
    const pages: string[] = []
    for (const file of new Set([...this.names, ...[...this.loaded.values()].flat(), ...named])) {
      const fate = await fateOf(this.cwd, file, started)
      if (fate === 'gone') {
        this.waiting.delete(file)
        this.loaded.delete(file)
        this.mended(file)
        this.clocks.delete(file)
      } else if (fate === 'changed') {
        pages.push(...(await this.changed(file)))
      }
    }
    return pages
  }

  /** Templates and parts of pages are HTML files, too, but nobody opens those by themselves. */
  private async isPage(file: string): Promise<boolean> {
    if (!/\.html?$/i.test(file)) return false
    return /<(!doctype|html|body|script)\b/i.test(await readFile(join(this.cwd, file), 'utf8').catch(() => ''))
  }
}
