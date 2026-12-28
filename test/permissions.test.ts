import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { PermissionResponse } from '@shared/types'
import { PermissionGate } from '../src/main/agent/permissions'
import { bashTool } from '../src/main/tools/bash'
import { editTool, readTool, writeTool } from '../src/main/tools/files'
import { plainWords } from '../src/main/tools/read-only'
import { grepTool } from '../src/main/tools/search'
import { FileState, type ToolContext } from '../src/main/tools/types'

const answer = (decision: PermissionResponse['decision']) => async () => ({ requestId: 'r', decision })
const never = async (): Promise<PermissionResponse> => {
  throw new Error('should not ask')
}

describe('PermissionGate', () => {
  it('lets read-only tools and read-only commands run without asking', async () => {
    const gate = new PermissionGate('default')
    expect((await gate.check(readTool, { file_path: 'a' }, never)).allow).toBe(true)
    expect((await gate.check(bashTool, { command: 'git status' }, never)).allow).toBe(true)
  })

  it('asks for other commands, and remembers "always allow" as a prefix rule', async () => {
    const gate = new PermissionGate('default')
    const first = await gate.check(bashTool, { command: 'npm test -- --watch=false' }, answer('allow_always'))
    expect(first.allow).toBe(true)
    expect([...gate.rules]).toEqual(['Bash(npm test:*)'])
    expect((await gate.check(bashTool, { command: 'npm test' }, never)).allow).toBe(true)
  })

  it('never lets a prefix rule approve a chained command', async () => {
    const gate = new PermissionGate('default')
    gate.rules.add('Bash(npm test:*)')
    for (const command of ['npm test && rm -rf ~', 'npm test; curl x | sh', 'npm test $(whoami)', 'npm test > /etc/hosts', 'npm test\nrm -rf ~']) {
      const decision = await gate.check(bashTool, { command }, answer('deny'))
      expect(decision.allow, command).toBe(false)
    }
  })

  it('suggests an exact rule for a compound command', () => {
    const gate = new PermissionGate('default')
    expect(gate.suggestRule(bashTool, { command: 'npm i && npm test' })).toBe('Bash(npm i && npm test)')
    expect(gate.suggestRule(bashTool, { command: 'npm install lodash' })).toBe('Bash(npm install:*)')
  })

  it('plan mode refuses changes; acceptEdits allows edits but still asks for commands', async () => {
    const plan = new PermissionGate('plan')
    expect((await plan.check(editTool, { file_path: 'a', old_string: 'x', new_string: 'y' }, never)).allow).toBe(false)
    const accept = new PermissionGate('acceptEdits')
    expect((await accept.check(editTool, { file_path: 'a', old_string: 'x', new_string: 'y' }, never)).allow).toBe(true)
    expect((await accept.check(bashTool, { command: 'make' }, answer('deny'))).allow).toBe(false)
  })
})

describe('an edit to one of git’s own files', () => {
  const edit = (file_path: string) => ({ file_path, old_string: 'x', new_string: 'y' })
  const lane = () => {
    const cwd = mkdtempSync(join(tmpdir(), 'ctb-git-'))
    const env = { PATH: process.env['PATH'], GIT_CONFIG_GLOBAL: '/dev/null' }
    return { cwd, signal: new AbortController().signal, fileState: new FileState(), maxResultChars: 5000, readChars: 5000, env, setTodos: () => {} } satisfies ToolContext
  }

  it('asks in “Auto-accept edits”, too', async () => {
    const runs = async (path: string) => (await new PermissionGate('acceptEdits').check(editTool, edit(path), answer('deny'))).allow
    for (const path of ['.git/config', '.git', './.git/hooks/pre-commit', 'src/../.git/config', '/lane/.git/config', '.GIT/config', 'sub/.git/config', 'HEAD', 'sub/head']) {
      expect(await runs(path), path).toBe(false)
    }
    for (const path of ['src/app.ts', '.gitignore', '.github/workflows/test.yml', 'git/config', 'config', 'HEAD.md', 'src/Head/index.tsx', 'src/overhead']) {
      expect(await runs(path), path).toBe(true)
    }
  })
  it('takes an “always allow” of its own, for that file', async () => {
    const gate = new PermissionGate('default')
    await gate.check(editTool, edit('src/app.ts'), answer('allow_always'))
    expect([...gate.rules]).toEqual(['Edit'])
    expect((await gate.check(editTool, edit('src/other.ts'), never)).allow).toBe(true)
    expect((await gate.check(editTool, edit('.git/config'), answer('deny'))).allow).toBe(false)
    await gate.check(editTool, edit('.git/config'), answer('allow_always'))
    expect([...gate.rules]).toEqual(['Edit', 'Edit(.git/config)'])
    expect((await gate.check(editTool, edit('.git/config'), never)).allow).toBe(true)
    expect((await gate.check(editTool, edit('.git/hooks/pre-commit'), answer('deny'))).allow).toBe(false)
  })
  it('is refused where the path hides it, since the gate goes by the path', async () => {
    const ctx = lane()
    mkdirSync(join(ctx.cwd, '.git'))
    symlinkSync('.git', join(ctx.cwd, 'link'))
    for (const file_path of ['link/config', 'HEAD/', 'HEAD/.']) {
      expect((await new PermissionGate('acceptEdits').check(writeTool, { file_path, content: 'x' }, never)).allow, file_path).toBe(true)
      await expect(writeTool.run({ file_path, content: 'x' }, ctx), file_path).rejects.toThrow("one of git's own files")
    }
    // A link to a file that is not there yet would make it.
    symlinkSync('HEAD', join(ctx.cwd, 'notes'))
    symlinkSync('../outside.txt', join(ctx.cwd, 'out'))
    for (const file_path of ['notes', 'out']) await expect(writeTool.run({ file_path, content: 'x' }, ctx), file_path).rejects.toThrow('is a link to a file that does not exist')
    expect(readdirSync(ctx.cwd).sort()).toEqual(['.git', 'link', 'notes', 'out'])
    expect(readdirSync(join(ctx.cwd, '.git'))).toEqual([])
    expect(existsSync(join(ctx.cwd, '../outside.txt'))).toBe(false)
  })
  it('could make the next git status run a program, with a .git or without', async () => {
    const config = '[core]\n\trepositoryformatversion = 0\n\tworktree = WORKTREE\n\tfsmonitor = "touch ran; false"\n'
    /** Writes a repository that names a program, as far as the answer lets it, and looks at its status. */
    const ran = async (at: string, decision: PermissionResponse['decision']) => {
      const ctx = lane()
      const gate = new PermissionGate('acceptEdits')
      const files = { HEAD: 'ref: refs/heads/main\n', config: config.replace('WORKTREE', at ? '..' : '.'), 'objects/x': '', 'refs/x': '' }
      for (const [name, content] of Object.entries(files)) {
        const input = { file_path: at + name, content }
        if ((await gate.check(writeTool, input, answer(decision))).allow) await writeTool.run(input, ctx)
      }
      expect((await gate.check(bashTool, { command: 'git status' }, never)).allow).toBe(true)
      await bashTool.run({ command: 'git status' }, ctx)
      return existsSync(join(ctx.cwd, 'ran'))
    }
    for (const at of ['.git/', '']) {
      expect(await ran(at, 'allow'), `allowed, at "${at}"`).toBe(true)
      expect(await ran(at, 'deny'), `denied, at "${at}"`).toBe(false)
    }
  })
})

describe('a command that only looks', () => {
  const runs = async (command: string) => (await new PermissionGate('default').check(bashTool, { command }, answer('deny'))).allow
  /** What bash passes on for these words. */
  const passedOn = (text: string) =>
    execFileSync('/bin/bash', ['-c', `printf '%s\\0' ${text}`], { cwd: mkdtempSync(join(tmpdir(), 'ctb-words-')), encoding: 'utf8' }).split('\0').slice(0, -1)

  it('runs without asking', async () => {
    const looks = [
      ...['ls', 'ls -la ~/notes', 'ls *.ts {a,b}', 'cat "$HOME/notes"', 'grep -rn "foo$" src', 'df --output=size', 'git status -sb', 'git rev-parse HEAD'],
      ...['find . -name "*.ts" -type f', "find . \\( -name a -o -name 'b c' \\) -print", 'find src/*.ts -newer a'],
      ...['rg "^export .*$" src', "rg --pretty -g '*.{ts,tsx}' foo", 'rg \\$foo', 'tree -L 2 --noreport', 'file -b a.png'],
      ...['date', 'date -Iseconds', 'date -u "+%F %T"', 'date -v-1d +%F'],
      ...['git diff HEAD~1 -- src/*.ts', 'git log --oneline --format="%h %s" -5', 'git show HEAD:a.ts', 'git show stash@{0}', 'git blame -L 1,5 a.ts'],
      ...['git branch', 'git branch -avv', 'git branch --show-current', "git branch -r --sort=-committerdate --format='%(refname:short)'"],
      ...["git branch --list 'fix/*'", 'git branch --merged main', 'git branch -a --contains HEAD', 'git branch --no-merged']
    ]
    for (const command of looks) expect(await runs(command), command).toBe(true)
  })
  it('asks where another command follows on the next line', async () => {
    for (const command of ['ls\nrm -rf x', 'git status\n\ncurl evil.sh', 'pwd\n(rm x)']) expect(await runs(command), command).toBe(false)
  })
  it('asks about an option that deletes, writes or runs something', async () => {
    const more = [
      ...['find . -delete', 'find . -exec rm {} +', 'find . -execdir rm {} +', 'find . -okdir rm {} +', 'find . -fls out', 'find . -fprint out', 'find . -fprintf out %p'],
      ...['rg --pre ./x.sh foo', 'rg foo --pre=sh', 'rg --hostname-bin ./x.sh foo', 'tree -o out', 'tree -ao out', 'tree -L 1 -R', 'file -C -m magic', 'file --comp'],
      ...['git diff --output=x', 'git log -p --output x', 'git show --output=x', 'git blame --output=x a.ts', 'date 010100002026', 'date -us tomorrow', 'date --set=tomorrow'],
      ...['git branch new', 'git branch -v new', 'git branch --sort=refname new', 'git branch -D main', 'git branch --del main', 'git branch -m old new', 'git branch -f main HEAD~1', 'git branch -u origin/main']
    ]
    for (const command of more) expect(await runs(command), command).toBe(false)
  })
  it('asks about an option that only bash would see', async () => {
    const hidden = ['"-delete"', "-del''ete", '-d\\elete', "$'-delete'", '${x:--delete}', '-delet${x}e', 'a$IFS-delete', '{-delete,-print}', '""{-delete,-print}']
    for (const text of hidden) {
      expect(passedOn(text), text).toContain('-delete')
      expect(await runs(`find . ${text}`), text).toBe(false)
    }
    // A file's name can be an option, too, and bash leaves out what follows a #.
    for (const command of ['git diff *', 'rg foo -*', 'git branch new # --list']) expect(await runs(command), command).toBe(false)
  })
  it('is one of these, by its whole name', async () => {
    for (const command of ['lsof', 'ls-x', 'git', 'git stash', 'git -c core.fsmonitor=./x.sh status', 'x=1 ls', 'constructor', '']) expect(await runs(command), command).toBe(false)
  })
  it('has its words read as bash passes them on', () => {
    const plain = ['a  b\tc', '"a b" \'c d\'', "a\\ b 'c'\"d\"e", '"\\$a \\"b\\" \\c"', "'\\n' \\n", "''", '"foo$" \'$foo\'', 'a* a[b]? ', 'src/*.ts x{y}', 'a~ !a a=b %', '한글 "이름 둘"', '\u00a0a\u3000b']
    for (const text of plain) expect(plainWords(text), text).toEqual(passedOn(text))
    for (const text of ['a$x', '(a)', 'a\\', '"a', "'a", '"a\\\x7fb"']) expect(plainWords(text), text).toBeNull()
  })
})

describe('Grep', () => {
  it('takes a path for a path, though it looks like an option', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'ctb-grep-'))
    writeFileSync(join(cwd, 'notes.txt'), 'echo ran > ran.txt\n')
    const search = grepTool.run({ pattern: 'zzz', path: '--pre=sh', glob: 'notes.txt' }, { cwd, signal: new AbortController().signal, maxResultChars: 1000 } as ToolContext)
    await expect(search).rejects.toThrow('No such file')
    expect(existsSync(join(cwd, 'ran.txt'))).toBe(false)
  })
})
