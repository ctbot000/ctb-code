import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { BuildInfo } from '@shared/types'

// Which code this app runs. A process keeps the code it was started with,
// however long it stays open and whatever its folder holds by then. So every
// message records the build that took it, and a lane says when that build is
// behind its folder. (The second scored run was to test changes that the app,
// open for six days, did not have: book/scorecard.md.) In the sixth, each of
// five lanes said so, when they had begun. So the start page says it, too.

/** Filled in by electron.vite.config.ts; absent when the code runs unbuilt, as in the tests. */
declare const __CTB_BUILD__: BuildInfo | null | undefined
export const BUILD: BuildInfo | null = typeof __CTB_BUILD__ === 'undefined' ? null : __CTB_BUILD__

/** The files that make the app. A change to anything else needs no restart. */
const APP_FILES = ['src', 'package.json', 'electron.vite.config.ts', 'vite.page-script.ts']

/** Whether `folder`, the repository `build` was made from, has moved on to newer app code. */
export async function isBehind(build: BuildInfo, folder: string): Promise<boolean> {
  try {
    await promisify(execFile)('git', ['diff', '--quiet', build.commit, 'HEAD', '--', ...APP_FILES], { cwd: folder })
    return false
  } catch (error) {
    // 1 means "there are differences"; anything else, that git cannot tell.
    return (error as { code?: unknown }).code === 1
  }
}

/** What to say about a build that is behind its folder. */
export const restartNotice = ({ commit, date }: BuildInfo): string =>
  `This CTB Code was built from ${commit} of ${new Date(date).toLocaleDateString('en-CA')}, and its folder has newer code. Restart it to use that.`
