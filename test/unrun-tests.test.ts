import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WRAP_UP_LEFT } from '@shared/loop-limits'
import type { PermissionMode, SessionSnapshot } from '@shared/types'
import { AgentLoop } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { testsRunBy } from '../src/main/agent/test-runs'
import { FailedTests, testsOf, UnrunTests } from '../src/main/agent/tests'
import { OpenAIProvider } from '../src/main/providers/openai'
import { TOOLS } from '../src/main/tools'
import { recordingHost } from './helpers/loop-host'
import { startMockOpenAI, type MockAnswer, type MockServer } from './helpers/mock-openai'

// Tests are run before the work on them is called done: which commands run
// them, and when the loop asks.

const FILES = ['js/game.test.js', 'tests/test_score.py']
const recorded = (name: string) => (JSON.parse(readFileSync(join(__dirname, `../docs/sessions/${name}.json`), 'utf8')) as { session: SessionSnapshot }).session

describe('the tests that a command runs', () => {
  it.each([
    'npm test',
    'npm run test:unit -- --silent 2>&1 | tail -20',
    'npx vitest run',
    'node --test',
    'cd js && node --test *.test.js',
    'for f in js/*.test.js; do node "$f" || exit 1; done',
    'ls js/*.test.js | xargs -n1 node',
    'CI=1 timeout 60 pytest -q',
    'python -m pytest',
    './scripts/run-tests.sh',
    'make check',
    'npm install && npm test'
  ])('are all of them: %s', (command) => expect(testsRunBy(command, FILES)).toEqual(FILES))

  it.each([
    'node js/game.test.js',
    'node ./js/game.test.js 2>&1 | tail -5',
    'cd js && node "game.test.js"',
    'npx vitest run js/game.test.js',
    'node --test js/',
    "cat > js/game.test.js <<'EOF'\nassert(1)\nEOF\nnode js/game.test.js",
    'sed -i "" s/1/2/ js/game.test.js; node js/game.test.js',
    `node -e "require('./js/game.test.js')"`
  ])('is the one that it names: %s', (command) => expect(testsRunBy(command, FILES)).toEqual(['js/game.test.js']))

  it.each([
    'cat js/game.test.js',
    'cat js/game.test.js 2>&1 | head -40',
    'wc -l js/*.test.js && git status --short',
    'git add js/game.test.js && git commit -m "Add tests"',
    'test -f js/game.test.js && echo there',
    'for f in js/*.test.js; do wc -l "$f"; done',
    'node --check js/game.test.js',
    'npx eslint js/game.test.js',
    'npm install --save-dev vitest',
    'node js/other.test.js',
    'node server.js',
    "cat > js/game.test.js <<'EOF'\nnpm test\nEOF",
    "python3 - <<'EOF'\np = 'js/game.test.js'\nEOF"
  ])('are none: %s', (command) => expect(testsRunBy(command, FILES)).toEqual([]))

  it('are found in what the models of the scored runs did', () => {
    /** The tests that each lane left without a run since it changed them, or what they test. */
    const left = (name: string) =>
      recorded(name).lanes.map(({ items }) => {
        // Those of the project, too, as far as some tool has shown their names.
        const shown = items.flatMap((item) => (item.kind === 'tool' && item.result) || []).join('\n')
        const known = [...new Set(shown.match(/\b(js|test)\/[\w-]+\.test\.js\b/g))]
        const waiting = new Set<string>()
        for (const item of items) {
          if (item.kind !== 'tool' || item.isError) continue
          const { file_path, command } = item.input as { file_path?: string; command?: string }
          const file = /^(Write|Edit)$/.test(item.name) && file_path!.replace(/^.*\/(\w+\/)/, '$1')
          if (file) for (const test of /\.test\.js$/.test(file) ? [file] : testsOf(file, known)) waiting.add(test)
          if (command) for (const test of testsRunBy(command, [...waiting])) waiting.delete(test)
        }
        return [...waiting]
      })
    // Haiku ran its own at once, and so did GLM. Qwen did not.
    expect(left('2026-12-28-addition-speed-game')).toEqual([[], [], [], ['js/addspeed.test.js'], []])
    expect(left('2026-12-16-daily-reward')).toEqual([[], []])
    // Muse ran its own, and left the project's test of a file that it had changed. It fails.
    expect(left('2026-12-29-addition-speed-game')).toEqual([[], [], [], ['js/progress.test.js'], []])
  })
})

describe('the tests of a file', () => {
  it.each([
    ['js/progress.js', ['js/progress.test.js']],
    ['src/main/settings.ts', ['test/settings.test.ts']],
    ['src/ui/Button.tsx', ['src/ui/__tests__/Button.js', 'src/ui/Button.spec.tsx']],
    ['src/App.vue', ['tests/unit/App.spec.js']],
    ['game/score.py', ['tests/test_score.py']],
    ['server/files.go', ['server/files_test.go']],
    ['src/main/java/org/Game.java', ['src/test/java/org/GameTests.java']],
    ['app/models/user.rb', ['spec/models/user_spec.rb']]
  ])('are named after it, and beside it or where its tests are: %s', (file, tests) => {
    const others = ['css/progress.css', 'js/progress-bar.test.js', 'src/lab/Button.test.tsx', 'spec/requests/user_spec.rb', 'tests/test_score.txt', 'src/test/java/com/GameTests.java']
    expect(testsOf(file, [file, ...others, ...tests])).toEqual(tests)
  })

  it('are none in doubt', () => {
    expect(testsOf('css/progress.css', ['css/progress.css', 'js/progress.test.js'])).toEqual([])
    // It is the test of the file that is closer to it…
    expect(testsOf('src/ui/index.ts', ['src/index.ts', 'src/index.test.ts', 'src/ui/index.ts'])).toEqual([])
    expect(testsOf('src/index.ts', ['src/index.ts', 'src/index.test.ts', 'src/ui/index.ts'])).toEqual(['src/index.test.ts'])
    // …and here of either.
    expect(testsOf('src/ui/index.ts', ['src/ui/index.ts', 'src/api/index.ts', 'test/index.test.ts'])).toEqual([])
    // The same file once more, as it was built.
    expect(testsOf('src/index.ts', ['src/index.ts', 'src/index.js', 'src/index.test.ts'])).toEqual(['src/index.test.ts'])
  })
})

describe('the tests that nobody has run', () => {
  let cwd: string
  let tests: UnrunTests
  const write = (...files: string[]) => {
    for (const file of files) {
      mkdirSync(dirname(join(cwd, file)), { recursive: true })
      writeFileSync(join(cwd, file), 'assert(1)')
    }
  }
  const wrote = async (...files: string[]) => {
    for (const path of files) {
      write(path)
      await tests.after({}, { content: '', display: { kind: 'diff', path, patch: '', added: 1, removed: 0 } }, 0)
    }
    return tests.names
  }
  const ran = async (command: string, { started = Date.now() + 60_000, exitCode = 0, says = '' } = {}) => {
    await tests.after({ command }, { content: says, display: { kind: 'command', exitCode, durationMs: 1 } }, started)
    return tests.names
  }

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'ctb-unrun-'))
    tests = new UnrunTests(cwd)
  })
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))

  it('are told by their names', async () => {
    const files = ['a.test.js', 'b.spec.tsx', 'c_test.go', 'test_d.py', 'src/ETest.java', 'FTests.swift', 'g_spec.rb', '__tests__/h.js', 'tests/i.rs']
    expect(await wrote(...files, 'z.js', 'test.html', 'latest.js', 'contest.py', 'tests/data.json', 'test/helpers.js', 'a.test.js.snap')).toEqual(files)
  })

  it('wait until they are run, and again when they change', async () => {
    await wrote('js/a.test.js')
    expect(await ran('cat js/a.test.js')).toEqual(['js/a.test.js'])
    // A test that fails has been run. One for which there is no program has not.
    expect(await ran('pytest', { exitCode: 127 })).toEqual(['js/a.test.js'])
    expect(await ran('node js/a.test.js', { exitCode: 1 })).toEqual([])
    expect(await ran('sed -i "" s/1/2/ js/a.test.js', { started: 0 })).toEqual(['js/a.test.js'])
    expect(await ran('sed -i "" s/2/1/ js/a.test.js; npm test', { started: 0 })).toEqual([])
    write('b.test.js')
    expect(await ran("cat > b.test.js <<'EOF'\nassert(1)\nEOF", { started: 0 })).toEqual(['b.test.js'])
    rmSync(join(cwd, 'b.test.js'))
    expect(await ran('rm b.test.js')).toEqual([])
  })

  it('have been run when a page loads them', async () => {
    await wrote('js/a.test.js', 'js/b.test.js', 'js/c.test.js')
    const then = [{ path: 'more.html', files: ['more.html', 'js/b.test.js'], errors: 0 }]
    await tests.after({}, { content: '', display: { kind: 'page', path: 'test.html', files: ['test.html', 'js/a.test.js'], errors: 0, scriptFailed: false, wantsMore: false, then } }, 0)
    expect(tests.names).toEqual(['js/c.test.js'])
  })

  it('wait when what they test has changed, whoever wrote them', async () => {
    write('js/[id].test.js', 'js/progress.test.js', 'node_modules/x/progress.test.js')
    expect(await wrote('js/game.js', 'js/progress.js')).toEqual(['js/progress.test.js'])
    expect(await ran('node js/progress.test.js')).toEqual([])
    expect(await ran('cat js/progress.js')).toEqual([])
    expect(await ran('sed -i "" s/1/2/ js/progress.js', { started: 0 })).toEqual(['js/progress.test.js'])
    expect(await ran('sed -i "" s/2/1/ js/progress.js && node js/progress.test.js', { started: 0 })).toEqual([])
    expect(await wrote('js/[id].js')).toEqual(['js/[id].test.js'])
    // One that git ignores is not the project's.
    write('js/levels.test.js', '.ignore')
    writeFileSync(join(cwd, '.ignore'), 'js/levels.test.js')
    expect(await wrote('js/levels.js')).toEqual(['js/[id].test.js'])
  })
})

describe('the tests that failed', () => {
  let cwd: string
  let tests: FailedTests
  const ran = async (command: string, says: string, exitCode = 0) => {
    await tests.after(command, exitCode, says)
    return tests.names
  }
  const FAIL = 'ℹ pass 1\nℹ fail 1'
  const PASS = 'ℹ pass 2\nℹ fail 0'

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'ctb-failed-'))
    mkdirSync(join(cwd, 'js'))
    for (const name of ['a', 'b', 'c']) writeFileSync(join(cwd, `js/${name}.test.js`), '')
    tests = new FailedTests(cwd)
  })
  afterEach(() => rmSync(cwd, { recursive: true, force: true }))

  it('are those of the last run', async () => {
    expect(await ran('node js/a.test.js | tail -5', FAIL)).toEqual(['js/a.test.js'])
    expect(await ran('cat js/a.test.js', 'FAIL')).toEqual(['js/a.test.js'])
    expect(await ran('node js/b.test.js', PASS)).toEqual(['js/a.test.js'])
    expect(await ran('jest', 'bash: jest: command not found', 127)).toEqual(['js/a.test.js'])
    expect(await ran('node js/a.test.js | tail -5', PASS)).toEqual([])
    await ran('node js/a.test.js | tail -5', '\u001b[31mℹ fail 1\u001b[39m')
    expect(await ran('npm test', PASS)).toEqual([])
    await ran('node js/a.test.js', '', 1)
    tests.startTurn()
    expect(tests.names).toEqual([])
  })

  it('go by the command, as long as it is not clear which of its tests it was', async () => {
    expect(await ran('npm test 2>&1 | tail -5', `✖ js/b.test.js (2ms)\n${FAIL}`)).toEqual(['js/b.test.js'])
    expect(await ran('npm test 2>&1 | tail -5', ` FAIL  js/a.test.js > adds\n FAIL  js/c.test.js > adds\n${FAIL}`)).toEqual(['js/a.test.js', 'js/c.test.js'])
    expect(await ran('npm test 2>&1 | tail -5', FAIL)).toEqual(['“npm test”'])
    // Any of the three. Once all have passed, it is none.
    expect(await ran('node js/a.test.js', PASS)).toEqual(['“npm test”'])
    expect(await ran('node --test js/b.test.js js/c.test.js', PASS)).toEqual([])
  })

  it('are found by their titles, too, which may be all that is left of the output', async () => {
    writeFileSync(join(cwd, 'js/b.test.js'), "test('saves a game', () => {})")
    expect(await ran('npm test 2>&1 | grep -E "✖|fail"', '✖ saves a game (3.1ms)\nℹ fail 1\n✖ failing tests:\n✖ saves a game (3.1ms)')).toEqual(['js/b.test.js'])
    expect(await ran('node js/b.test.js', PASS)).toEqual([])
  })

  it('may pass where the command does not say so: in the hook of a push, or in a log', async () => {
    await ran('npm test | tail -5', FAIL)
    expect(await ran('git push 2>&1 | tail -4', 'To github.com:me/game.git\n   1a2b3c4..5d6e7f8  main -> main')).toEqual(['“npm test”'])
    expect(await ran('git push 2>&1 | tail -4', '✔ 145 of 145 tests passed, in 12 s\nTo github.com:me/game.git')).toEqual([])
    await ran('npm test | tail -5', FAIL)
    expect(await ran('tail -3 tests.log', 'ℹ pass 145\nℹ fail 0\nℹ duration_ms 1200')).toEqual([])
  })

  it('may pass after a change, until they are run again', async () => {
    await ran('npm test | tail -5', FAIL)
    expect(tests.outdated).toEqual([])
    tests.changed()
    expect(await ran('node js/b.test.js | tail -5', FAIL)).toEqual(['“npm test”', 'js/b.test.js'])
    expect(tests.outdated).toEqual(['“npm test”'])
    expect(await ran('npm test | tail -5', FAIL)).toEqual(['“npm test”'])
    expect(tests.outdated).toEqual([])
  })

  it('are none that need a browser, unless the model has to do with them', async () => {
    const none = 'js/a.test.js:172\n})(window);\n\nReferenceError: window is not defined\n    at js/a.test.js:172:4\n\nNode.js v26.11.0'
    // As Muse ran them all, in the ninth scored run. It looked into the one that failed, and at what it had stashed.
    const all = 'for f in js/*.test.js; do out=$(node "$f" 2>&1 | tail -1); echo "$out  $f"; done; echo "overall: PASS"'
    expect(await ran(all, 'Node.js v26.11.0  js/a.test.js\nPASS 74 / 74  js/b.test.js\nPASS 12 / 12  js/c.test.js\noverall: PASS')).toEqual(['js/a.test.js'])
    expect(tests.elsewhere).toEqual(['js/a.test.js'])
    expect(await ran('node js/a.test.js 2>&1 | head -20; git stash list | head -2', none)).toEqual([])
    expect(await ran('node js/a.test.js', none, 1)).toEqual([])
    // What lacks something else is broken.
    expect(await ran('node js/a.test.js', none.replace('window is', 'josa is'), 1)).toEqual(['js/a.test.js'])
    expect(await ran('node js/a.test.js', none, 1)).toEqual([])
    // Others may have failed beside it.
    expect(await ran('npm test | tail -20', `${FAIL}\n${none}`)).toEqual(['js/a.test.js'])
    tests.changed(['js/a.test.js'])
    expect(await ran('node js/a.test.js', none, 1)).toEqual(['js/a.test.js'])
    expect(tests.elsewhere).toEqual([])
    tests.startTurn()
    expect(await ran('node js/a.test.js', none, 1)).toEqual([])
  })

  it('are of another’s doing, when the model has changed neither them nor what they test', async () => {
    tests.changed(['js/b.test.js'])
    await ran('node js/a.test.js | tail -5', FAIL)
    await ran('node js/b.test.js | tail -5', FAIL)
    expect(tests.elsewhere).toEqual(['js/a.test.js'])
    // It may be either of them.
    await ran('npm test | tail -5', PASS)
    await ran('npm test | tail -5', FAIL)
    expect(tests.elsewhere).toEqual([])
  })

  it('are none in a copy of the project that is inside it', async () => {
    const copy = '.claude/worktrees/try'
    mkdirSync(join(cwd, copy, 'js'), { recursive: true })
    for (const name of ['a', 'b', 'c']) writeFileSync(join(cwd, `${copy}/js/${name}.test.js`), '')
    expect(await ran('npm test 2>&1 | tail -5', `✖ js/b.test.js (2ms)\n${FAIL}`)).toEqual(['js/b.test.js'])
    expect(await ran('node js/b.test.js', PASS)).toEqual([])
  })

  it('are none that failed elsewhere, or on purpose', async () => {
    expect(await ran('cd /tmp && npm test', FAIL)).toEqual([])
    expect(await ran('cd "$OLD" && npm test', FAIL)).toEqual([])
    expect(await ran('git stash -q; node js/a.test.js | tail -3; git stash pop', FAIL)).toEqual([])
    expect(await ran(`cd ${cwd}/js && node a.test.js | tail -3`, FAIL)).toEqual(['js/a.test.js'])
    // One that was written only to try something, and is gone.
    rmSync(join(cwd, 'js/a.test.js'))
    expect(tests.names).toEqual([])
  })

  it('are found in what the models of the scored runs did', async () => {
    const left: string[] = []
    for (const name of readdirSync(join(__dirname, '../docs/sessions'))) {
      for (const { items, workdir } of recorded(name.replace(/\.json$/, '')).lanes) {
        // The project's tests, as far as some tool has shown their names.
        const shown = items.flatMap((item) => (item.kind === 'tool' && `${item.result} ${JSON.stringify(item.input)}`) || []).join('\n')
        for (const test of shown.match(/\b(js|test)\/[\w-]+\.test\.js\b/g) ?? []) {
          mkdirSync(dirname(join(cwd, test)), { recursive: true })
          writeFileSync(join(cwd, test), '')
        }
        tests = new FailedTests(cwd)
        for (const item of items) {
          if (item.kind !== 'tool' || item.name !== 'Bash' || item.status === 'denied') continue
          const result = item.result ?? ''
          const exitCode = item.display?.kind === 'command' ? item.display.exitCode : Number(item.isError && /^Exit code (\d+)/.exec(result)?.[1])
          await ran((item.input as { command: string }).command.replaceAll(workdir, cwd), result, exitCode ?? undefined)
        }
        left.push(...tests.names.map((test) => `${name.slice(0, 10)} ${test}`))
        rmSync(cwd, { recursive: true })
        mkdirSync(cwd)
      }
    }
    expect(left).toEqual([
      // It needed a package that was missing.
      '2026-12-16 test/e2e.test.js',
      // It runs in a browser only. Muse ran it with all the others, and never by itself, which would have told.
      '2026-12-30 js/korean-number.test.js',
      // Muse was cut off right after it had mended the cause, and Qwen before it had found it.
      '2026-12-30 js/addspeed.test.js',
      '2026-12-30 js/fastadd.test.js'
    ])
  })
})

describe('the loop asks for the tests to be run', () => {
  let mock: MockServer
  let dir: string
  let answers: MockAnswer[] = []
  let first = 0

  const write: MockAnswer = { text: 'Writing.', call: { name: 'Write', args: { file_path: 'a.test.js', content: 'console.log("2 passed")' } } }
  const run: MockAnswer = { text: 'Running.', call: { name: 'Bash', args: { command: 'node a.test.js' } } }
  const read: MockAnswer = { text: 'Reading.', call: { name: 'Glob', args: { pattern: '*' } } }
  const done: MockAnswer = { text: 'It is done and works.' }

  beforeAll(async () => {
    mock = await startMockOpenAI((_, n) => answers[n - first - 1] ?? done, 1)
  })
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'ctb-unrun-'))))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  afterAll(() => mock.close())

  async function turn(script: MockAnswer[], { maxSteps = 20, mode = 'bypassPermissions' as PermissionMode, answer = 'allow' as 'allow' | 'deny' } = {}) {
    answers = script
    first = mock.requests.length
    const { host, notices } = recordingHost(answer)
    const loop = new AgentLoop(
      {
        provider: new OpenAIProvider('mock-model', { baseURL: mock.url, apiKey: '', flavor: 'generic' }),
        tools: TOOLS,
        cwd: dir,
        system: () => 'You are a test agent.',
        gate: new PermissionGate(mode),
        maxSteps,
        maxTokens: 1000,
        contextWindow: 32768,
        env: process.env,
        canTrimHistory: true
      },
      host
    )
    const stats = await loop.runTurn('Make a game.', new AbortController().signal)
    const sent = mock.requests.slice(first).map((request) => JSON.stringify(request['messages']))
    return { stats, sent, last: sent.at(-1)!, notices: notices() }
  }

  it('once, before the turn ends', async () => {
    const { sent, notices, stats } = await turn([write, done, run, done])
    expect(sent[2]).toContain('[CTB Code: You have not run a.test.js since you last changed it or what it tests. Do that before you call the work done: run it with Bash, and fix what fails.')
    expect(sent[3]).toContain('2 passed')
    expect(notices).toEqual(['The model called its work done, but nobody has run a.test.js since the last change: asked it to see to that first.'])
    expect(stats).toMatchObject({ steps: 4, stopReason: 'stop' })
  })

  it('those of the project, too, when what they test has changed', async () => {
    const start = () => ['a', 'b'].forEach((name) => writeFileSync(join(dir, `${name}.test.js`), 'console.log("1 passed")'))
    const change = (name: string): MockAnswer => ({ text: 'Changing.', call: { name: 'Bash', args: { command: `echo 'go()' > ${name}.js` } } })
    start()
    const { sent, notices, stats } = await turn([change('a'), change('b'), done, { text: 'Running.', call: { name: 'Bash', args: { command: 'node a.test.js && node b.test.js' } } }, done])
    expect(sent[3]).toContain('[CTB Code: You have not run a.test.js and b.test.js since you last changed them or what they test. Do that before you call the work done: run them with Bash, and fix what fails. If they cannot run here, say so in your answer.]')
    expect(notices).toEqual(['The model called its work done, but nobody has run a.test.js and b.test.js since the last change: asked it to see to that first.'])
    expect(stats.steps).toBe(5)
  })

  it('and tells the user when it still did not', async () => {
    const { notices, stats } = await turn([write, done, { text: 'It needs a browser.' }])
    expect(notices.at(-1)).toBe('Nobody has run a.test.js since the last change, so it may not pass.')
    expect(stats.steps).toBe(3)
  })

  it('but not when it ran them, or when you did not let it', async () => {
    expect((await turn([write, run, done])).notices).toEqual([])
    const denied = await turn([write, run, done], { mode: 'acceptEdits', answer: 'deny' })
    expect(denied.notices).toEqual([])
    expect(denied.stats.steps).toBe(3)
  })

  it('names them when few requests are left', async () => {
    const { sent, last, notices } = await turn([write, read, read, read, read, read], { maxSteps: WRAP_UP_LEFT + 1 })
    expect(sent[1]).toContain(`${WRAP_UP_LEFT} model requests are left in this turn`)
    expect(sent[1]).toContain('Nobody has run a.test.js since the last change. Before anything else that is left, run a.test.js with Bash, and fix what fails. Then end with a short summary')
    expect(notices).toContain(`${WRAP_UP_LEFT} requests left in this turn: asked the model to run a.test.js, fix what does not work and sum up.`)
    expect(last).toContain('Say, too, that nobody has run a.test.js since the last change.')
  })

  describe('and to pass', () => {
    // As a small model does it: the exit code is that of tail.
    const runPiped: MockAnswer = { text: 'Running.', call: { name: 'Bash', args: { command: 'node a.test.js 2>&1 | tail -20' } } }
    const writes = (content: string): MockAnswer => ({ text: 'Writing.', call: { name: 'Write', args: { file_path: 'a.test.js', content } } })
    const wrong = writes("require('node:assert').equal(1 + 1, 3)")
    const right = writes("require('node:assert').equal(1 + 1, 2)")
    const FAILED = 'When the model last ran a.test.js, it failed, so something may not work.'
    const ASKED = 'The model called its work done, but a.test.js failed when last run: asked it to see to that first.'

    it('once, and all is well when it does', async () => {
      const { sent, notices, stats } = await turn([wrong, runPiped, done, right, runPiped, done])
      expect(sent[2]).toContain('AssertionError')
      expect(sent[3]).toContain(
        '[CTB Code: When you last ran a.test.js, it failed. Find the cause, fix it, and run it again with Bash before you call the work done. If your changes have nothing to do with it, say so in your answer.]'
      )
      expect(notices).toEqual([ASKED])
      expect(stats.steps).toBe(6)
    })

    it('and tells the user when it still does not', async () => {
      const { notices, stats } = await turn([wrong, runPiped, done, runPiped, done])
      expect(notices).toEqual([ASKED, FAILED])
      expect(stats.steps).toBe(5)
    })

    it('and tells the user when it may have mended it, and nobody has looked', async () => {
      const OUTDATED = 'Nobody has run a.test.js since the last change. Before that it failed, so it may still not pass.'
      // The turn is over with the change, as Muse's was in the eighth scored run.
      expect((await turn([wrong, runPiped, right], { maxSteps: 3 })).notices.slice(-1)).toEqual([OUTDATED])
      // So it is after a change to a file that no test is named after.
      const other: MockAnswer = { text: 'Writing.', call: { name: 'Write', args: { file_path: 'helpers.js', content: 'go()' } } }
      rmSync(join(dir, 'a.test.js'))
      expect((await turn([wrong, runPiped, other], { maxSteps: 3 })).notices.slice(-1)).toEqual([OUTDATED])
      rmSync(join(dir, 'a.test.js'))
      expect((await turn([wrong, runPiped, right, runPiped, done])).notices).toEqual([])
    })

    it('but asks for no repairs in a turn that has changed nothing', async () => {
      writeFileSync(join(dir, 'a.test.js'), 'process.exit(1)')
      const { notices, stats } = await turn([run, { text: 'It fails.' }])
      expect(notices).toEqual(['When the model last ran a.test.js, it failed. In this turn it has changed neither it nor what it tests, so it may have failed before, too.'])
      expect(stats.steps).toBe(2)
    })

    it('and says what failed when few requests are left', async () => {
      const { sent, last, notices } = await turn([wrong, runPiped, read, read, read, read], { maxSteps: WRAP_UP_LEFT + 2 })
      expect(sent[2]).toContain('When you last ran a.test.js, it failed. Before anything else that is left, find out why a.test.js failed, fix that, and run it again. Then end with a short summary')
      expect(notices).toContain(`${WRAP_UP_LEFT} requests left in this turn: asked the model to see why a.test.js failed, fix what does not work and sum up.`)
      expect(last).toContain('Say, too, that a.test.js failed when last run.')
      expect(notices.at(-1)).toBe(FAILED)
    })
  })
})
