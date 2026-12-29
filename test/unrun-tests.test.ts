import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WRAP_UP_LEFT } from '@shared/loop-limits'
import type { PermissionMode, SessionSnapshot } from '@shared/types'
import { AgentLoop } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { testsOf, testsRunBy, UnrunTests } from '../src/main/agent/tests'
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
      await tests.after({}, { kind: 'diff', path, patch: '', added: 1, removed: 0 }, 0)
    }
    return tests.names
  }
  const ran = async (command: string, { started = Date.now() + 60_000, exitCode = 0 } = {}) => {
    await tests.after({ command }, { kind: 'command', exitCode, durationMs: 1 }, started)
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
    await tests.after({}, { kind: 'page', path: 'test.html', files: ['test.html', 'js/a.test.js'], errors: 0, scriptFailed: false, wantsMore: false, then }, 0)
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
})
