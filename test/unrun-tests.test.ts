import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WRAP_UP_LEFT } from '@shared/loop-limits'
import type { PermissionMode, SessionSnapshot } from '@shared/types'
import { AgentLoop } from '../src/main/agent/loop'
import { PermissionGate } from '../src/main/agent/permissions'
import { testsRunBy, UnrunTests } from '../src/main/agent/tests'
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
    /** The test files that each lane wrote and left without a run. */
    const left = (name: string) =>
      recorded(name).lanes.map(({ items }) => {
        const waiting = new Set<string>()
        for (const item of items) {
          if (item.kind !== 'tool' || item.isError) continue
          const { file_path, command } = item.input as { file_path?: string; command?: string }
          if (/^(Write|Edit)$/.test(item.name) && /\.test\.js$/.test(file_path!)) waiting.add(file_path!.replace(/^.*\/(\w+\/)/, '$1'))
          if (command) for (const file of testsRunBy(command, [...waiting])) waiting.delete(file)
        }
        return [...waiting]
      })
    // Haiku ran its own at once, and so did GLM. Qwen did not.
    expect(left('2026-12-28-addition-speed-game')).toEqual([[], [], [], ['js/addspeed.test.js'], []])
    expect(left('2026-12-16-daily-reward')).toEqual([[], []])
  })
})

describe('the tests that nobody has run', () => {
  let cwd: string
  let tests: UnrunTests
  const write = (file: string) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true })
    writeFileSync(join(cwd, file), 'assert(1)')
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
    expect(await wrote(...files, 'a.js', 'test.html', 'latest.js', 'contest.py', 'tests/data.json', 'test/helpers.js', 'a.test.js.snap')).toEqual(files)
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
    await wrote('js/a.test.js', 'js/b.test.js')
    await tests.after({}, { kind: 'page', path: 'test.html', files: ['test.html', 'js/a.test.js'], errors: 0, scriptFailed: false, wantsMore: false }, 0)
    expect(tests.names).toEqual(['js/b.test.js'])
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
    expect(sent[2]).toContain('[CTB Code: You have not run a.test.js since you last changed it. Do that before you call the work done: run it with Bash, and fix what fails.')
    expect(sent[3]).toContain('2 passed')
    expect(notices).toEqual(['The model called its work done, but nobody has run a.test.js since the last change: asked it to see to that first.'])
    expect(stats).toMatchObject({ steps: 4, stopReason: 'stop' })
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
