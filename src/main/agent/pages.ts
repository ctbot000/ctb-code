import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ToolDisplay } from '@shared/types'
import { displayPath, resolveInside } from '../tools/paths'

// Pages that the model has written or changed, and that nobody has opened since.
//
// Three models built the same game page, and none of them opened it. Two of
// the pages did not work: one stopped at an error as it loaded, the other took
// an answer and did nothing (book/checking-the-work.md). So the loop keeps
// track, and asks (AgentLoop.askToOpen).

/** How often a turn may be asked to open its pages when it calls the work done. */
const ASKS = 3

export class UnopenedPages {
  /** The files each page asked for when it was last opened, itself included. */
  private readonly loaded = new Map<string, string[]>()
  private readonly waiting = new Set<string>()
  /** Pages the model was asked to open, and has not changed since. */
  private readonly asked = new Set<string>()
  private asks = 0
  /** What went wrong in each page when the model last opened it, in this turn. */
  private readonly wrong = new Map<string, string>()

  constructor(private readonly cwd: string) {}

  /** A page that was not opened in one turn is still to be opened in the next: the first may have run out of requests. */
  startTurn(): void {
    this.asks = 0
    this.wrong.clear()
  }

  /** Notes what a tool call did. Returns the pages that have to be opened because of it, and did not before. */
  async after(input: Record<string, unknown>, display: ToolDisplay | undefined, started: number): Promise<string[]> {
    if (display?.kind === 'diff') return this.changed(display.path)
    if (display?.kind === 'command') return this.afterCommand(String(input['command']), started)
    if (display?.kind === 'page') {
      const { path, files, errors, scriptFailed, wantsMore } = display
      this.loaded.set(path, files)
      this.waiting.delete(path)
      this.wrong.delete(path)
      const what = [errors && `it had ${errors} ${errors === 1 ? 'error' : 'errors'}`, scriptFailed && 'its script failed'].filter(Boolean)
      const so = wantsMore ? 'perhaps only because its window cannot load what is outside the project' : 'so it may not work'
      if (what.length) this.wrong.set(path, `${what.join(' and ')}, ${so}`)
    }
    return []
  }

  get names(): string[] {
    return [...this.waiting]
  }

  /**
   * What the user should know of the pages that were opened, once the turn is
   * over. A model that has seen its page fail may still call it done: ornith
   * took its own test for the fault (book/checking-the-work.md).
   */
  get faults(): string[] {
    return [...this.wrong].filter(([page]) => !this.waiting.has(page)).map(([page, what]) => `When the model last opened ${page}, ${what}.`)
  }

  /** The pages to ask for now that the model calls the work done. Each is asked for once, until it changes again. */
  toAskFor(): string[] {
    const pages = this.names.filter((page) => !this.asked.has(page))
    if (!pages.length || this.asks === ASKS) return []
    this.asks++
    for (const page of pages) this.asked.add(page)
    return pages
  }

  /** A file was written or changed: a page, or something that a page has asked for. */
  private async changed(file: string): Promise<string[]> {
    const pages = [...this.loaded].filter(([, files]) => files.includes(file)).map(([page]) => page)
    if (!pages.includes(file) && (await this.isPage(file))) pages.push(file)
    const added = pages.filter((page) => !this.waiting.has(page))
    for (const page of pages) {
      // The last one changed comes last.
      this.waiting.delete(page)
      this.waiting.add(page)
      this.asked.delete(page)
    }
    return added
  }

  /** A command may write files, too: looks at what the pages have asked for, and at the pages that the command names. */
  private async afterCommand(command: string, started: number): Promise<string[]> {
    const named = (command.match(/[^\s'"`;|&<>()]+\.html?\b/gi) ?? []).flatMap((name) => this.inside(name) ?? [])
    const pages: string[] = []
    for (const file of new Set([...this.waiting, ...[...this.loaded.values()].flat(), ...named])) {
      const found = await stat(join(this.cwd, file)).catch(() => null)
      if (!found) {
        this.waiting.delete(file)
        this.loaded.delete(file)
        this.wrong.delete(file)
      } else if (found.ctimeMs >= started) {
        // ctime, because a file that was moved keeps the time its text was written.
        pages.push(...(await this.changed(file)))
      }
    }
    return pages
  }

  private inside(name: string): string | null {
    try {
      return displayPath(this.cwd, resolveInside(this.cwd, name))
    } catch {
      return null
    }
  }

  /** Templates and parts of pages are HTML files, too, but nobody opens those by themselves. */
  private async isPage(file: string): Promise<boolean> {
    if (!/\.html?$/i.test(file)) return false
    return /<(!doctype|html|body|script)\b/i.test(await readFile(join(this.cwd, file), 'utf8').catch(() => ''))
  }
}
