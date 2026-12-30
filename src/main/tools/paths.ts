import { lstatSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { isGitFile } from './git-files'
import { ToolError } from './types'

// The model writes paths; the agent decides whether to honour them. A path is
// accepted only if it stays inside the lane's working directory, after
// resolving `..` and following symlinks (a link inside the workspace could
// otherwise point anywhere).

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}

function realpathOfNearest(path: string): string {
  let current = path
  for (;;) {
    try {
      const real = realpathSync(current)
      return current === path ? real : resolve(real, relative(current, path))
    } catch {
      // Writing to a link that leads to no file yet would make that file, wherever it is.
      if (isLink(current)) throw new ToolError(`${path} is a link to a file that does not exist.`)
      const parent = dirname(current)
      if (parent === current) return path
      current = parent
    }
  }
}

function inside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}

export function resolveInside(cwd: string, path: string): string {
  if (!path || typeof path !== 'string') throw new ToolError('A file path is required.')
  const root = realpathOfNearest(cwd)
  const asked = resolve(cwd, path)
  // The directory may itself be behind a link. Then `pwd` gives its real path, and so does Claude Code.
  const target = !inside(cwd, asked) && inside(root, asked) ? resolve(cwd, relative(root, asked)) : asked
  if (!inside(cwd, target) || !inside(root, realpathOfNearest(target))) {
    throw new ToolError(`${path} is outside the working directory (${cwd}). Only files inside it can be used.`)
  }
  return target
}

/**
 * The same for a file to change. The gate has asked about git's own files, but
 * it goes by the path as the model wrote it. So that path must not lead to one
 * by another name: a link to .git, or `HEAD/`.
 */
export function resolveForEdit(cwd: string, path: string): string {
  const target = resolveInside(cwd, path)
  const real = relative(realpathOfNearest(cwd), realpathOfNearest(target))
  if (isGitFile(real) && !isGitFile(path)) throw new ToolError(`${path} is ${real}, one of git's own files. To change it, give that path.`)
  return target
}

export function displayPath(cwd: string, absolute: string): string {
  const rel = relative(cwd, absolute)
  return rel === '' ? '.' : rel
}
