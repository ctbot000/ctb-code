// How a test run came out, read by CTB Code's own code (Checking an agent's
// work): test-runs.ts finds the tests in a command, and test-results.ts what
// their output says.

import { partsOf } from '../../../../main/agent/commands'
import { resultOf, signsIn, type TestResult } from '../../../../main/agent/test-results'
import { testRun } from '../../../../main/agent/test-runs'

export interface Run {
  command: string
  exitCode: number
  output: string
}

/** From the recorded sessions. Left out is what came before the tests in a command, and the beginning of a long output. */
export const RUNS: ReadonlyArray<Run & { label: string; session: string }> = [
  {
    label: 'GLM',
    session: '2026-12-16-daily-reward',
    exitCode: 0,
    command: `node --test test/daily.test.js 2>&1 | tail -40`,
    output: `      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19)
      at Test.run (node:internal/test_runner/test:1467:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: 50,
    expected: 40,
    operator: 'deepStrictEqual',
    diff: 'simple'
  }`
  },
  {
    label: 'GLM, again',
    session: '2026-12-16-daily-reward',
    exitCode: 0,
    command: `node --test test/daily.test.js 2>&1 | grep -E "^ℹ (pass|fail)|✖|Error|!=="`,
    output: `✖ the reward grows with the days in a row, with a bonus every seventh day (0.409792ms)
ℹ pass 6
ℹ fail 1
✖ failing tests:
✖ the reward grows with the days in a row, with a bonus every seventh day (0.409792ms)
  AssertionError [ERR_ASSERTION]: however long the run
  50 !== 20`
  },
  {
    label: 'GLM, mended',
    session: '2026-12-16-daily-reward',
    exitCode: 0,
    command: `node --test test/daily.test.js 2>&1 | grep -E "^ℹ (pass|fail)|✖|Error|!=="`,
    output: `ℹ pass 7
ℹ fail 0`
  },
  {
    label: 'ornith',
    session: '2026-12-22-streak-stickers',
    exitCode: 0,
    command: `node --test test/daily.test.js test/levels.test.js test/rope.test.js test/ranking.test.js 2>&1 | tail -40`,
    output: `✔ taking up a rope puts down the hoop you had going, and the other way round (9.364583ms)
✔ your best in a row is one number, the better of two on a merge, with stickers at 10 and 100 for it (1.401041ms)
ℹ tests 33
ℹ suites 0
ℹ pass 32
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1668.938208

✖ failing tests:

test at test/ranking.test.js:1:1
✖ test/ranking.test.js (131.112125ms)
  'test failed'`
  },
  {
    label: 'Haiku',
    session: '2026-12-28-addition-speed-game',
    exitCode: 0,
    command: `node js/korean-number.test.js 2>&1 | head -8; rm -f /tmp/kn_head_test.js /tmp/korean-number.js`,
    output: `~/.ctb-code/workspaces/6eee5a48/claude-code-haiku-5-5-a93783/js/korean-number.test.js:172
})(window);
   ^

ReferenceError: window is not defined
    at Object.<anonymous> (~/.ctb-code/workspaces/6eee5a48/claude-code-haiku-5-5-a93783/js/korean-number.test.js:172:4)
    at Module._compile (node:internal/modules/cjs/loader:1968:14)
    at Object..js (node:internal/modules/cjs/loader:2108:10)`
  },
  {
    label: 'Muse',
    session: '2026-12-29-addition-speed-game',
    exitCode: 1,
    command: `node js/addspeed.test.js`,
    output: `FAIL 올림 빠뜨림 진단 — 실제: calc, 기대: noCarry
addspeed.test: 22/23 passed`
  },
  {
    label: 'Muse, all tests',
    session: '2027-01-02-addition-speed-game',
    exitCode: 0,
    command: `fail=0; for f in js/*.test.js; do out=$(node "$f" 2>&1 | tail -1); echo "$out  $f"; case "$out" in FAIL*) fail=1;; esac; done; echo "overall: $([ $fail = 0 ] && echo PASS || echo FAIL)"`,
    output: `PASS 46 / 46  js/flight.test.js
PASS 15 / 15  js/fraceq.test.js
Node.js v26.11.0  js/korean-number.test.js
PASS 23 / 23  js/laws.test.js
PASS 19 / 19  js/lentime.test.js
PASS 11 / 11  js/mulword.test.js
PASS 31 / 31  js/near.test.js
PASS 29 / 29  js/overlap.test.js
PASS 22 / 22  js/perimeter.test.js
PASS  js/progress.test.js
PASS 12 / 12  js/quiz.test.js
PASS 24 / 24  js/quotient.test.js
PASS 21 / 21  js/remain.test.js
PASS 27 / 27  js/riddle.test.js
PASS 16 / 16  js/spacing.test.js
PASS 96 / 96  js/speed.test.js
PASS 56 / 56  js/stack.test.js
PASS 14 / 14  js/stairs.test.js
PASS 50 / 50  js/sumdiff.test.js
PASS 16 / 16  js/tape.test.js
PASS 12 / 12  js/unitrel.test.js
PASS 19 / 19  js/wrongcalc.test.js
overall: PASS`
  }
]

export interface Reading {
  /** The program that the exit code is from, when it is not the tests' own. */
  from: string | null
  /** The lines that say how the tests came out, as far as they fit the result. */
  signs: string[]
  result: TestResult
}

/** What CTB Code makes of a run. Null: no test is in the command. */
export function read({ command, exitCode, output }: Run): Reading | null {
  const run = testRun(command, [])
  if (!run) return null
  const result = resultOf(output, exitCode, run.tells)
  const own = exitCode ? run.tells.failed : run.tells.passed
  return {
    from: own ? null : partsOf(command).at(-1)!.words[0]!,
    signs: output.split('\n').filter((line) => signsIn([line])[0] === result),
    result
  }
}
