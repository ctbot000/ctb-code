import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { displayPath, resolveInside } from '../tools/paths'

// What pages.ts and tests.ts have in common: files that wait to be checked,
// and how to tell what a command did to a file.

/** How often a turn may be asked about them when it calls the work done. */
export const ASKS = 3

/** Files that the model has changed, and that wait for someone to look whether they work. */
export class Waiting {
  private readonly files = new Set<string>()
  /** Those the model was asked about, and that have not changed since. */
  private readonly asked = new Set<string>()
  private asks = 0

  startTurn(): void {
    this.asks = 0
  }

  /** The last one changed comes last. */
  add(file: string): void {
    this.files.delete(file)
    this.files.add(file)
    this.asked.delete(file)
  }

  delete(file: string): void {
    this.files.delete(file)
  }

  has(file: string): boolean {
    return this.files.has(file)
  }

  get names(): string[] {
    return [...this.files]
  }

  /** The files to ask about now that the model calls the work done. Each is asked about once, until it changes again. */
  toAskFor(): string[] {
    const files = this.names.filter((file) => !this.asked.has(file))
    if (!files.length || this.asks === ASKS) return []
    this.asks++
    for (const file of files) this.asked.add(file)
    return files
  }
}

/** A file as the project names it, or null when it is not in the project. */
export function inProject(cwd: string, name: string): string | null {
  try {
    return displayPath(cwd, resolveInside(cwd, name))
  } catch {
    return null
  }
}

/** What became of a file since `started`, when a command began. */
export async function fateOf(cwd: string, file: string, started: number): Promise<'same' | 'changed' | 'gone'> {
  const found = await stat(join(cwd, file)).catch(() => null)
  if (!found) return 'gone'
  // ctime, because a file that was moved keeps the time its text was written.
  return found.ctimeMs >= started ? 'changed' : 'same'
}
