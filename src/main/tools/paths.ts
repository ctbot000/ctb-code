import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { ToolError } from './types'

// The model writes paths; the agent decides whether to honour them. A path is
// accepted only if it stays inside the lane's working directory, after
// resolving `..` and following symlinks (a link inside the workspace could
// otherwise point anywhere).

function realpathOfNearest(path: string): string {
  let current = path
  for (;;) {
    try {
      const real = realpathSync(current)
      return current === path ? real : resolve(real, relative(current, path))
    } catch {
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
  const target = resolve(cwd, path)
  const root = realpathOfNearest(cwd)
  if (!inside(cwd, target) || !inside(root, realpathOfNearest(target))) {
    throw new ToolError(`${path} is outside the working directory (${cwd}). Only files inside it can be used.`)
  }
  return target
}

export function displayPath(cwd: string, absolute: string): string {
  const rel = relative(cwd, absolute)
  return rel === '' ? '.' : rel
}
