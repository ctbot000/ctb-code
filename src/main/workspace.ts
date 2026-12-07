import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { FolderInfo, Isolation } from '@shared/types'

// Where each lane works.
//
// Agents that edit the same folder at the same time trip over each other, and
// you could not tell whose change is whose. So by default every lane gets its
// own git worktree: a second checkout of the same repository, on its own
// branch, sharing the .git object store (cheap: no copy of history). This is
// what Claude Desktop does for its Code sessions, too.
//
// For a folder that is not a git repository, a lane gets a plain copy, and we
// make that copy a fresh git repository with one "baseline" commit, so its
// changes can be shown as a diff the same way.

const run = promisify(execFile)

/** Workspaces live under ~/.ctb-code: a path without spaces, which shell commands handle better. */
export function workspacesRoot(): string {
  return process.env['CTB_CODE_HOME'] ? join(process.env['CTB_CODE_HOME'], 'workspaces') : join(homedir(), '.ctb-code', 'workspaces')
}

async function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await run('git', args, {
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    maxBuffer: 64 * 1024 * 1024
  })
  return stdout
}

export async function folderInfo(path: string): Promise<FolderInfo> {
  try {
    const top = (await git(path, ['rev-parse', '--show-toplevel'])).trim()
    if (!top) return { path, isGitRepo: false }
    const branch = (await git(path, ['branch', '--show-current']).catch(() => '')).trim() || undefined
    const dirty = (await git(path, ['status', '--porcelain']).catch(() => '')).trim().length > 0
    return { path, isGitRepo: true, branch, dirty }
  } catch {
    return { path, isGitRepo: false }
  }
}

export interface Workdir {
  path: string
  isolation: Isolation
  isGitRepo: boolean
  branch?: string
  /** The commit the lane started from; its diff is measured against this. */
  baseCommit?: string
  /** Root of the worktree or copy we created (removed with the session). */
  ownedRoot?: string
  /** The repository the worktree belongs to. */
  repoRoot?: string
}

const SKIP_IN_COPY = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.next', 'dist', 'build', 'out', 'target', '.DS_Store'])

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'lane'
}

const BASELINE_ENV = {
  GIT_AUTHOR_NAME: 'CTB Code',
  GIT_AUTHOR_EMAIL: 'ctb-code@localhost',
  GIT_COMMITTER_NAME: 'CTB Code',
  GIT_COMMITTER_EMAIL: 'ctb-code@localhost'
}

export async function createWorkdir(options: {
  folder: string
  isolation: Isolation
  sessionId: string
  laneId: string
  label: string
}): Promise<Workdir> {
  const info = await folderInfo(options.folder)
  if (options.isolation === 'shared') {
    const baseCommit = info.isGitRepo ? (await git(options.folder, ['rev-parse', 'HEAD']).catch(() => '')).trim() || undefined : undefined
    return { path: options.folder, isolation: 'shared', isGitRepo: info.isGitRepo, branch: info.branch, baseCommit }
  }

  const root = join(workspacesRoot(), options.sessionId.slice(0, 8), `${slug(options.label)}-${options.laneId.slice(0, 6)}`)
  await mkdir(join(root, '..'), { recursive: true })

  if (options.isolation === 'worktree') {
    if (!info.isGitRepo) throw new Error('Worktrees need a git repository. Choose "copy" for this folder.')
    const repoRoot = (await git(options.folder, ['rev-parse', '--show-toplevel'])).trim()
    const baseCommit = (await git(repoRoot, ['rev-parse', 'HEAD'])).trim()
    const branch = `ctb/${options.sessionId.slice(0, 6)}-${slug(options.label)}-${options.laneId.slice(0, 4)}`
    await git(repoRoot, ['worktree', 'add', '-b', branch, root, baseCommit])
    // If you opened a subfolder of the repository, work in the same subfolder.
    // (Ask git for it: comparing paths breaks on symlinks such as macOS's
    // /var -> /private/var.)
    const sub = (await git(options.folder, ['rev-parse', '--show-prefix'])).trim().replace(/\/+$/, '')
    return { path: sub ? join(root, sub) : root, isolation: 'worktree', isGitRepo: true, branch, baseCommit, ownedRoot: root, repoRoot }
  }

  // copy
  await cp(options.folder, root, {
    recursive: true,
    filter: (source) => !SKIP_IN_COPY.has(source.split('/').pop() ?? '')
  })
  await git(root, ['init', '-q', '-b', 'main'])
  await git(root, ['add', '-A'])
  await git(root, ['commit', '-q', '--allow-empty', '-m', 'Baseline (copied by CTB Code)'], BASELINE_ENV)
  const baseCommit = (await git(root, ['rev-parse', 'HEAD'])).trim()
  return { path: root, isolation: 'copy', isGitRepo: true, branch: 'main', baseCommit, ownedRoot: root }
}

/**
 * Everything the lane changed since it started — commits and uncommitted
 * edits, new files included — without touching the lane's own git index
 * (we stage into a throwaway index file instead).
 */
export async function workdirDiff(workdir: Workdir): Promise<{ stat: string; patch: string }> {
  if (!workdir.isGitRepo || !workdir.baseCommit) return { stat: '', patch: '' }
  const top = (await git(workdir.path, ['rev-parse', '--show-toplevel'])).trim()
  const scratch = await mkdtemp(join(tmpdir(), 'ctb-index-'))
  const env = { GIT_INDEX_FILE: join(scratch, 'index') }
  try {
    await git(top, ['read-tree', 'HEAD'], env)
    await git(top, ['add', '-A'], env)
    const stat = await git(top, ['diff', '--cached', '--stat', workdir.baseCommit], env)
    const patch = await git(top, ['diff', '--cached', workdir.baseCommit], env)
    return { stat, patch }
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

/** Remove a worktree or copy we made. A branch with commits on it is kept. */
export async function removeWorkdir(workdir: Workdir): Promise<string | null> {
  if (!workdir.ownedRoot) return null
  if (workdir.isolation === 'worktree' && workdir.repoRoot) {
    await git(workdir.repoRoot, ['worktree', 'remove', '--force', workdir.ownedRoot]).catch(() => undefined)
    await rm(workdir.ownedRoot, { recursive: true, force: true })
    await git(workdir.repoRoot, ['worktree', 'prune']).catch(() => undefined)
    if (workdir.branch) {
      const tip = (await git(workdir.repoRoot, ['rev-parse', workdir.branch]).catch(() => '')).trim()
      if (tip && tip === workdir.baseCommit) {
        await git(workdir.repoRoot, ['branch', '-D', workdir.branch]).catch(() => undefined)
      } else if (tip) {
        return `Kept branch ${workdir.branch}: it has commits.`
      }
    }
    return null
  }
  await rm(workdir.ownedRoot, { recursive: true, force: true })
  return null
}

export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}
