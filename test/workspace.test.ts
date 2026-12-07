import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createWorkdir, removeWorkdir, workdirDiff } from '../src/main/workspace'

// Lane workspaces: a git worktree per lane (or a copy), and the diff of
// everything a lane changed.

const IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']
let root: string
let repo: string
let savedHome: string | undefined

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8' })
}

beforeAll(() => {
  // On macOS tmpdir() is under /var, a symlink to /private/var: exactly the
  // case that broke subfolder detection once.
  root = mkdtempSync(join(tmpdir(), 'ctb-ws-'))
  savedHome = process.env['CTB_CODE_HOME']
  process.env['CTB_CODE_HOME'] = join(root, 'home')
  repo = join(root, 'repo')
  mkdirSync(join(repo, 'app'), { recursive: true })
  writeFileSync(join(repo, 'app', 'math.js'), 'export const add = (a, b) => a - b\n')
  git(root, 'init', '-q', '-b', 'main', repo)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'init')
})

afterAll(() => {
  if (savedHome === undefined) delete process.env['CTB_CODE_HOME']
  else process.env['CTB_CODE_HOME'] = savedHome
  rmSync(root, { recursive: true, force: true })
})

describe('worktree lanes', () => {
  it('open the same subfolder, on a branch of their own', async () => {
    const workdir = await createWorkdir({ folder: join(repo, 'app'), isolation: 'worktree', sessionId: 'session-1234', laneId: 'lane-abcd', label: 'GLM-5.4 · Z.ai' })
    expect(workdir.path.endsWith('/app')).toBe(true)
    expect(readFileSync(join(workdir.path, 'math.js'), 'utf8')).toContain('a - b')
    expect(workdir.branch).toMatch(/^ctb\/sessio-glm-5-4-z-ai-lane$/)
    expect(workdir.baseCommit).toBe(git(repo, 'rev-parse', 'HEAD').trim())
    expect(await removeWorkdir(workdir)).toBeNull()
  })

  it('report every change, new files included, without touching the lane’s index', async () => {
    const workdir = await createWorkdir({ folder: repo, isolation: 'worktree', sessionId: 'session-5678', laneId: 'lane-efgh', label: 'local' })
    writeFileSync(join(workdir.path, 'app', 'math.js'), 'export const add = (a, b) => a + b\n')
    writeFileSync(join(workdir.path, 'NOTES.md'), 'fixed add\n')
    const before = git(workdir.path, 'status', '--porcelain')
    const diff = await workdirDiff(workdir)
    expect(diff.patch).toContain('+export const add = (a, b) => a + b')
    expect(diff.patch).toContain('+++ b/NOTES.md')
    expect(diff.stat).toContain('2 files changed')
    expect(git(workdir.path, 'status', '--porcelain')).toBe(before)
    expect(await removeWorkdir(workdir)).toBeNull()
    expect(existsSync(workdir.ownedRoot!)).toBe(false)
  })

  it('keep a branch the agent committed to', async () => {
    const workdir = await createWorkdir({ folder: repo, isolation: 'worktree', sessionId: 'session-9999', laneId: 'lane-ijkl', label: 'claude' })
    writeFileSync(join(workdir.path, 'app', 'math.js'), 'export const add = (a, b) => b + a\n')
    git(workdir.path, 'commit', '-q', '-am', 'fix add')
    const note = await removeWorkdir(workdir)
    expect(note).toContain(workdir.branch!)
    expect(git(repo, 'branch', '--list', workdir.branch!)).toContain(workdir.branch!)
  })
})

describe('copy lanes', () => {
  it('copy the folder without heavy directories and diff against a baseline commit', async () => {
    const plain = join(root, 'plain')
    mkdirSync(join(plain, 'node_modules', 'left-pad'), { recursive: true })
    writeFileSync(join(plain, 'node_modules', 'left-pad', 'index.js'), 'module.exports = 1\n')
    writeFileSync(join(plain, 'index.js'), 'console.log(1)\n')
    const workdir = await createWorkdir({ folder: plain, isolation: 'copy', sessionId: 'session-copy', laneId: 'lane-mnop', label: 'copy' })
    expect(existsSync(join(workdir.path, 'index.js'))).toBe(true)
    expect(existsSync(join(workdir.path, 'node_modules'))).toBe(false)
    writeFileSync(join(workdir.path, 'index.js'), 'console.log(2)\n')
    const diff = await workdirDiff(workdir)
    expect(diff.patch).toContain('+console.log(2)')
    await removeWorkdir(workdir)
    expect(existsSync(workdir.path)).toBe(false)
  })
})
