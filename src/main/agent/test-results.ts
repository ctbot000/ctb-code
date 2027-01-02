import { TEST_FILE } from './test-runs'

// How the tests that a command ran came out.
//
// The exit code should say it. But a model likes to write `npm test | tail -20`,
// and that ends with the exit code of `tail`: of the ten failed runs in the
// recorded lanes, eight ended with 0. So what the tests have written counts,
// too (book/checking-the-work.md). In doubt a run has passed: an alarm that is
// false is worse than none.

export type TestResult = 'passed' | 'failed' | 'not run'

/** What a command can say of the tests in it. */
export interface Tells {
  /** Whether they have passed when its exit code is 0. */
  passed: boolean
  /** Whether they have failed when it is not. */
  failed: boolean
  /** Whether it ran several of them, one after the other, so that each counts, and not only the last. */
  each: boolean
  /** Whether its output ends with theirs. */
  last: boolean
}

/** The line of a test that passed, whatever its name says, and of npm about what it runs. */
const PASSED = /^\s*(?:[✓✔√]|ok \d|# Subtest|>|\$ |npm notice)|\bPASSED\b|\.\.\. ok\b/
/** A line that only counts: "ℹ fail 1", "Tests  1 failed | 3 passed (4)", "FAILED (failures=1)", "game.test: 22/23 passed". */
const COUNTS =
  /^(?=.*\d|\W*OK\W*$)(?:\S*(?:test|spec)\S*: )?(?:[\W\d_]|(?:tests?|files?|suites?|specs?|examples?|checks?|runs?|ran|assertions?|results?|total|pass(?:ed|ing)?|ok|fail(?:ed|ing|ures?)?|errors?|cancelled|skip(?:ped|s)?|todo|pending|ignored|measured|filtered|unexpected|executed|completed|finished|with|out|of|in|ms|s|seconds|min)(?![a-z]))+$/i
/** The failures in it, one way round or the other. */
const FAILURES = /(\d+)(?: ?(?:of|\/) ?\d+)?(?: [a-z]+(?:\(s\))?)? (?:fail(?:ed|ing|ures?)?|errors?)\b|\b(?:fail(?:ed|ures?)?|errors?|cancelled)[\s:=]+(\d+)/gi
/** "22/23 passed", "Passed: 22 / 23". */
const SOME_PASSED = /(\d+) ?\/ ?(\d+)(?: [a-z]+)? pass|\bpass(?:ed)?:? (\d+) ?\/ ?(\d+)/i
/** The line of a test that failed, or of a program that ended in an error or did not end. */
const FAILED = /^\s*(?:--- )?(?:FAIL(?:ED|URES?)?\b|[✖✗✘×❌](?! \d+ problems?)|not ok \d(?!.*# (?:TODO|SKIP)))|^(?:\*\* TEST|BUILD) FAILED|^Node\.js v\d|^\s+operator: '|^npm error Lifecycle|ELIFECYCLE/
/** What the last lines show when they are the end of an error. */
const ERROR = /^\s+at .+:\d+:\d+\)?$|^\w*(?:Error|Exception)\b|^error(?:\[\w+\])?: /m
/** Why no test ran at all. */
const NOT_RUN = /Missing script|no test specified|python\S*: (?:No module named|can't open file)|No tests? (?:files |modules )?found|no tests ran|Could not find '|Cannot find module '[^']*\.(?:test|spec)\.\w+'/i
/** The same, unless another program says it. */
const NOTHING_THERE = /command not found|: No such file or directory|\[no test files\]/i

/** The lines of an output. A very long one is a file's text, and no test runner's. */
const linesOf = (output: string): string[] => output.split('\n').filter((line) => line.length < 500)

/** Each sign in the output of how tests came out, first to last: a summary, or a line that says that one failed. */
export function signsIn(lines: string[]): ('passed' | 'failed')[] {
  const signs: { failed: boolean; passed: boolean }[] = []
  /** How the lines of the summary begin that is not at its end yet. */
  let heads: Set<string> | null = null
  for (const line of lines) {
    if (!COUNTS.test(line)) {
      if (FAILED.test(line) && !PASSED.test(line)) signs.push({ failed: true, passed: false })
      // Playwright lists what failed between its counts.
      if (line.trim() && !line.includes(' › ')) heads = null
      continue
    }
    // A line that begins as an earlier one did is of the next summary.
    const head = /[a-z][a-z ]*/i.exec(line)?.[0].trim().toLowerCase() ?? ''
    if (!heads || heads.has(head)) {
      signs.push({ failed: false, passed: false })
      heads = new Set()
    }
    heads.add(head)
    const sign = signs.at(-1)!
    const [, passed, of, passed2, of2] = SOME_PASSED.exec(line) ?? []
    const failures = [...line.matchAll(FAILURES)].map(([, before, after]) => Number(before ?? after))
    sign.failed ||= failures.some(Boolean) || Number(passed ?? passed2) < Number(of ?? of2)
    sign.passed ||= /\bpass/i.test(line) || /\bOK\b/.test(line) || (failures.length > 0 && !/cancelled/i.test(line))
    if (/\bin \d/.test(line)) heads = null
  }
  return signs.flatMap(({ failed, passed }) => (failed ? 'failed' : passed ? 'passed' : []))
}

export function resultOf(output: string, exitCode: number | null, tells: Tells): TestResult {
  if (output.endsWith('[interrupted by the user]')) return 'not run'
  const lines = linesOf(output)
  const signs = signsIn(lines)
  const text = lines.filter((line) => !PASSED.test(line)).join('\n')
  if ((exitCode === 127 && tells.failed) || (!signs.includes('passed') && NOT_RUN.test(text))) return 'not run'
  if (exitCode && tells.failed) return 'failed'
  // Even when it ended with 0: some scripts count their failures, and then end as if there were none.
  if (signs.length) return tells.each && signs.includes('failed') ? 'failed' : signs.at(-1)!
  if (exitCode === 0 && tells.passed) return 'passed'
  // It was still running when its time was up.
  if (exitCode === null && tells.failed) return 'failed'
  if (tells.last && ERROR.test(lines.slice(-6).join('\n'))) return 'failed'
  return NOTHING_THERE.test(text) ? 'not run' : 'passed'
}

/** Whether a test stopped because it needs a browser, which a command has none of. Then it says nothing of the code. */
export const needsBrowser = (output: string): boolean => /^(?:Uncaught )?ReferenceError: (?:window|document|HTMLElement|localStorage) is not defined/m.test(output)

/** Whether an output ends with the summary of tests that all passed, whoever ran them. */
export const saysPassed = (output: string): boolean => signsIn(linesOf(output)).at(-1) === 'passed'

/** The title of a test that failed: "✖ takes away (0.287ms)", "not ok 2 - takes away", "FAIL  a.test.js > sums > takes away". */
const TITLE = /^\s*(?:[✖✗✘×❌]|not ok \d+ -|FAIL(?:ED)?:?|\d+\)) +(?!failing tests:)(?:.* [>›] )?(.{4,}?)(?: \(?[\d.]+ ?m?s\)?)?$/

/** The titles of the tests that failed, as far as the output has them. */
export const titlesIn = (output: string): string[] => linesOf(output).flatMap((line) => TITLE.exec(line)?.[1] ?? [])

/** A file that is named as failed, or a place in it: "FAIL js/a.test.js", "at test/a.test.js:5:12", "tests/test_a.py::test_x". */
const PLACES = /(?<=^\s*(?:FAIL(?:ED)?|[✖✗✘×❯])\s+)[^\s:]+|[^\s('"[:]+(?=:\d|::|", line \d)/g

/** The tests on a line that says that one failed. A model's own loop may put the name last: "Node.js v26.11.0  js/a.test.js". */
const testsOn = (line: string): string[] => (FAILED.test(line) ? line.split(/\s+/).filter((word) => TEST_FILE.test(word)) : [])

/** Which of these tests the output blames. None, if it does not say. */
export function blamedIn(output: string, tests: string[]): string[] {
  const lines = linesOf(output).filter((line) => !PASSED.test(line))
  const named = lines.flatMap((line) => [...(line.match(PLACES) ?? []), ...testsOn(line)]).map((name) => `/${name.replace(/^\.\//, '')}`)
  const blamed = new Set(
    named.flatMap((name) => {
      // All of its path, where the longest that fits is meant, or the end of it.
      const whole = tests.filter((test) => name.endsWith(`/${test}`)).sort((a, b) => b.length - a.length)
      return whole.length ? whole.slice(0, 1) : tests.filter((test) => `/${test}`.endsWith(name))
    })
  )
  return tests.filter((test) => blamed.has(test))
}
