import { describe, expect, it } from 'vitest'
import { partsOf } from '../src/main/agent/commands'
import { blamedIn, resultOf, titlesIn } from '../src/main/agent/test-results'
import { testRun } from '../src/main/agent/test-runs'

// How the tests that a command ran came out. The outputs are what the runners
// wrote on a Mac, each for one good and one bad test, cut as `| tail` cuts them.

describe('a command', () => {
  it.each([
    ['cd js && npm test 2>&1 | tail -5; date', [['cd', 'js'], '&&', ['npm', 'test'], '|', ['tail', '-5'], ';', ['date'], '']],
    ['CI=1 timeout 60 npx vitest run &> out.log || true', [['vitest', 'run'], '||', ['true'], '']],
    ["perl -e 'alarm 60; exec @ARGV' node a.js", [['node', 'a.js'], '']],
    ['git commit -m "Mend it; npm test\npasses" # npm test', [['git', 'commit', '-m', 'Mend it; npm test\npasses'], '']],
    ["cat > a.js <<'EOF' && node a.js\nit's; npm test\nEOF\nls", [['cat'], '&&', ['node', 'a.js'], '\n', ['ls'], '']],
    ['for f in *.js; do\n  node "$f"\ndone', [['for', 'f', 'in', '*.js'], ';', ['node', '$f'], '\n', ['done'], '']],
    ['bash -lc "npm test; date" | cat', [['npm', 'test'], ';', ['date'], '|', ['cat'], '']],
    ['out=$(npm test | tail -3)\necho "$out"', [['npm', 'test'], '|', ['tail', '-3'], ';', ['echo', '$out'], '']],
    ['node --test $(ls test | grep -v e2e)', [['ls', 'test'], '|', ['grep', '-v', 'e2e'], ';', ['node', '--test', '$(ls test | grep -v e2e)'], '']],
    ['run() { npm test; }; run', [['npm', 'test'], ';', ['}'], ';', ['run'], '']],
    ["echo don't && ls", [['echo', "don't"], '&&', ['ls'], '']]
  ])('has parts: %s', (script, parts) => expect(partsOf(script).flatMap(({ words, then }) => [words, then])).toEqual(parts))
})

describe('a command that runs tests', () => {
  const FILES = ['js/a.test.js', 'js/b.test.js']
  const PIPED = { passed: false, failed: false, each: false, last: true }

  it.each([
    ['npm test', { passed: true, failed: true, each: false, last: true }],
    ['npm test 2>&1 | tail -20', PIPED],
    ['npm test; git status --short', PIPED],
    ['npm test; cat js/a.js', { ...PIPED, last: false }],
    ['npm test && echo fine', { ...PIPED, passed: true }],
    ['npx tsc; npm test', { passed: true, failed: true, each: false, last: true }],
    // Each of them counts, unless it is the same one again.
    ['node js/a.test.js; node js/b.test.js', { passed: false, failed: true, each: true, last: true }],
    ['for f in js/*.test.js; do node "$f" | tail -1; done', { ...PIPED, each: true, last: false }],
    ['node js/a.test.js; sed -n 1,9p js/a.js; node js/a.test.js', { passed: false, failed: true, each: false, last: true }]
  ])('tells by its exit code, or does not: %s', (command, tells) => expect(testRun(command, FILES)?.tells).toEqual(tells))

  it.each([
    ['cd js && node a.test.js 2>&1 | tail -5', 'js/a.test.js'],
    ['npm test 2>&1 | tail -20', '“npm test”'],
    ['npx tsc --noEmit && npm test', '“tsc --noEmit && npm test”'],
    ['git log | tail -1 && npm test', '“npm test”'],
    ['for f in js/*.test.js; do node "$f"; done', '“js/*.test.js”'],
    ['node --test --test-name-pattern="saves a game" js/a.test.js js/b.test.js js/c.js', '“node --test --test-name-pattern=saves a game js/a.test.js j…”']
  ])('has a name: %s', (command, name) => expect(testRun(command, FILES)?.name).toBe(name))

  it.each(['git stash -q; npm test | tail; git stash pop', 'cp /tmp/old.js js/a.js; npm test; cp $S/new.js js/a.js', "npm test; sed -i '' s/1/2/ js/a.js", 'npm test; rm test/try.test.js'])(
    'may put something back: %s',
    (command) => expect(testRun(command, FILES)?.undone).toBe(true)
  )

  it.each(['npm test; git stash list', 'npm test; git stash show -p | head', 'npm test; git status'])('puts nothing back: %s', (command) => expect(testRun(command, FILES)?.undone).toBe(false))

  it.each(['pgrep -f "node --test"', 'openapi-typescript api-test.json', 'node server.js test/data.json', 'ls js/*.test.js | xargs wc -l', 'T=js/a.test.js', 'npm run dev -- "how do I test this"'])(
    'is not one that only looks so: %s',
    (command) => expect(testRun(command, FILES)).toBeNull()
  )
})

describe('the result of a test run', () => {
  const PIPED = { passed: false, failed: false, each: false, last: true }
  const PLAIN = { passed: true, failed: true, each: false, last: true }

  it.each([
    ['node --test', '✖ takes away (0.287ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\nℹ cancelled 0\nℹ duration_ms 87.8', '✔ shows 2 failed games (0.06ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ cancelled 0'],
    // All that | tail -5 leaves of it.
    ['node --test, its end', "    expected: 1,\n    operator: '==',\n    diff: 'simple'\n  }\n", 'ℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 87.84225\n'],
    ['vitest', ' Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 3 passed (4)\n   Start at  22:07:20', ' Test Files  1 passed (1)\n      Tests  2 passed (2)\n   Start at  22:07:19'],
    ['vitest, a file that does not load', ' Test Files  1 failed | 1 passed (2)\n      Tests  3 passed (3)\n   Start at  22:07:20', ''],
    ['Playwright', '  1 failed\n    tests/bad.spec.ts:1:47 › takes away ────\n  1 passed (332ms)', '  ✓  1 tests/good.spec.ts:1:47 › adds (1ms)\n\n  1 passed (279ms)'],
    ['mocha', "  1 passing (2ms)\n  1 failing\n\n  1) sums\n       takes away:\n\n      AssertionError [ERR_ASSERTION]: 2 == 1", '    ✔ shows 2 failing games\n\n\n  2 passing (2ms)'],
    ['unittest', 'AssertionError: 2 != 1\n\n-----\nRan 2 tests in 0.000s\n\nFAILED (failures=1)', '.\n-----\nRan 1 test in 0.000s\n\nOK'],
    ['go', '    bad_test.go:3: 3-1 is 2\nFAIL\nFAIL\texample.com/sums/bad\t0.257s\nFAIL', 'ok  \texample.com/sums/good\t0.264s'],
    ['deno', 'takes away => ./bad_test.ts:1:6\n\nFAILED | 1 passed | 1 failed (20ms)\n\nerror: Test failed', 'adds ... ok (128µs)\n\nok | 1 passed | 0 failed (1ms)'],
    ['minitest', '1 runs, 1 assertions, 1 failures, 0 errors, 0 skips', '1 runs, 1 assertions, 0 failures, 0 errors, 0 skips'],
    ['swift', "Test Suite 'All tests' failed at 2026-12-29.\n\t Executed 2 tests, with 1 failure (0 unexpected) in 0.032 (0.033) seconds", '\t Executed 1 test, with 0 failures (0 unexpected) in 0.000 (0.001) seconds\n✔ Test run with 1 test in 0 suites passed after 0.001 seconds.'],
    ['a script that throws', "AssertionError [ERR_ASSERTION]: 2 == 3\n    at Object.<anonymous> (/work/js/bad.test.js:1:45)\n  operator: '=='\n}\n\nNode.js v26.11.0", 'good.test: passed'],
    ['such a script, its beginning', "      throw err;\n      ^\n\nReferenceError: window is not defined\n    at Object.<anonymous> (/work/js/bad.test.js:172:4)", ''],
    ['a script that counts', 'FAIL carry — got: 3, want: 4\naddspeed.test: 22/23 passed', 'addspeed.test: 23/23 passed']
  ])('is read from what the tests wrote, when the exit code is of tail: %s', (_, bad, good) => {
    expect(resultOf(bad, 0, PIPED)).toBe('failed')
    expect(resultOf(good, 0, PIPED)).toBe('passed')
  })

  it('is told by the exit code, when it is that of the tests', () => {
    expect(resultOf('(no output)\n[exit code 1]', 1, PLAIN)).toBe('failed')
    expect(resultOf('(no output)', 0, PLAIN)).toBe('passed')
    // The last line of a page of its own is no error of theirs.
    expect(resultOf('TypeError: shown to the player', 0, PLAIN)).toBe('passed')
    // grep ends with 1 when it finds nothing.
    expect(resultOf('(no output)\n[exit code 1]', 1, PIPED)).toBe('passed')
  })

  it('counts even when the script ends as if all were well', () => {
    // As the test that Qwen wrote in the fifth scored run would.
    expect(resultOf('FAIL: d1: a in range\naddspeed.test: 116 passed, 1 failed', 0, PLAIN)).toBe('failed')
    expect(resultOf('addspeed.test: 117 passed, 0 failed', 0, PLAIN)).toBe('passed')
  })

  it('is that of the last run, unless others came before it', () => {
    const twice = 'ℹ pass 0\nℹ fail 1\nℹ pass 1\nℹ fail 0'
    expect(resultOf(twice, 0, PIPED)).toBe('passed')
    expect(resultOf(twice, 0, { ...PIPED, each: true })).toBe('failed')
    const loop = 'PASS 23 / 23\nNode.js v26.11.0\nPASS 11 / 11'
    expect(resultOf(loop, 0, { ...PIPED, each: true })).toBe('failed')
    expect(resultOf('✖ two tests failed, once more\n✔ 1454 of 1454 tests passed, in 6 min 46 s', 0, PIPED)).toBe('passed')
  })

  it('is no failure by the words alone', () => {
    for (const text of ['✖ 3 problems (3 errors, 0 warnings)', '3 failed attempts lock the door', 'Attempt 2 failed, trying again', 'not ok 2 - later # TODO', '✓ FAIL is shown in red']) {
      expect(resultOf(text, 0, PIPED)).toBe('passed')
    }
  })

  it('is none, when they did not run', () => {
    for (const text of ['npm error Missing script: "test"', '/usr/bin/python3: No module named pytest', "Could not find 'test/none.test.mjs'", 'No test files found, exiting with code 1', 'bash: jest: command not found', "Error: Cannot find module '/work/js/none.test.js'\n\nNode.js v26.11.0"]) {
      expect(resultOf(text, 0, PIPED)).toBe('not run')
    }
    expect(resultOf('', 127, PLAIN)).toBe('not run')
    expect(resultOf('ℹ pass 3\n[interrupted by the user]', null, PLAIN)).toBe('not run')
    // Its time was up.
    expect(resultOf('(no output)\n[killed after 120000 ms timeout]', null, PLAIN)).toBe('failed')
    expect(resultOf('ℹ pass 3\nℹ fail 0\n[killed after 120000 ms timeout]', null, PLAIN)).toBe('passed')
  })

  it('names the tests that it blames', () => {
    const files = ['js/a.test.js', 'js/b.test.js', 'tests/test_c.py']
    expect(blamedIn(' FAIL  js/a.test.js > adds\n ❯ js/a.test.js:3:9\n ✓ js/b.test.js (2 tests)', files)).toEqual(['js/a.test.js'])
    expect(blamedIn('test at js/b.test.js:1:107\n      at file:///work/js/b.test.js:1:139', files)).toEqual(['js/b.test.js'])
    expect(blamedIn('FAILED tests/test_c.py::test_adds - assert 2 == 1', files)).toEqual(['tests/test_c.py'])
    expect(blamedIn('  File "/work/tests/test_c.py", line 4, in test_adds', files)).toEqual(['tests/test_c.py'])
    // The last line of each test, in a loop of the model's own.
    expect(blamedIn('PASS 74 / 74  js/a.test.js\nNode.js v26.11.0  js/b.test.js\noverall: PASS', files)).toEqual(['js/b.test.js'])
    expect(blamedIn('running 2 tests from ./js/a.test.js\nFAILED | 1 passed | 1 failed', files)).toEqual([])
    // A project with a test of that name in each of its packages.
    const packages = ['a.test.js', 'one/a.test.js', 'two/a.test.js']
    expect(blamedIn(' FAIL  one/a.test.js > adds', packages)).toEqual(['one/a.test.js'])
    expect(blamedIn('    at Object.<anonymous> (/work/two/a.test.js:1:45)', packages)).toEqual(['two/a.test.js'])
    expect(blamedIn(' FAIL  a.test.js > adds', packages.slice(1))).toEqual(['one/a.test.js', 'two/a.test.js'])
  })

  it('has the titles of the tests that failed', () => {
    expect(titlesIn('✔ adds (0.2ms)\n✖ takes away (0.287ms)\n✖ failing tests:\nnot ok 2 - takes away\n FAIL  js/a.test.js > sums > takes away\n   × takes away 11ms\n  1) tests/a.spec.ts:1:47 › takes away')).toEqual(
      Array(5).fill('takes away')
    )
  })
})
