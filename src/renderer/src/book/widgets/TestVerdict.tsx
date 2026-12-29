import clsx from 'clsx'
import { useState } from 'react'
import { read, RUNS, type Run } from '../logic/test-runs'
import { Controls, Note, Segmented } from '../kit'

// A test run, as a lane saw it: the command, its exit code and its output, all
// of which can be changed, and what CTB Code's own reading makes of them.

const VERDICTS = {
  passed: { text: '✓ passed', color: 'text-ok' },
  failed: { text: '✗ failed', color: 'text-bad' },
  'not run': { text: 'No test ran', color: 'text-muted' }
} as const

export default function TestVerdict() {
  const [run, setRun] = useState<Run>(RUNS[0]!)
  const reading = read(run)
  const change = (part: Partial<Run>) => setRun({ ...run, ...part })
  const heading = 'text-[11.5px] font-semibold tracking-wide text-muted uppercase'
  const field = 'w-full rounded-lg border border-line bg-panel p-2.5 font-mono text-[12px] text-ink outline-none focus:border-[var(--c-accent)]'
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {RUNS.map((r) => (
          <button
            key={r.label}
            type="button"
            onClick={() => setRun(r)}
            aria-pressed={run === r}
            className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink aria-pressed:border-[var(--c-accent)] aria-pressed:text-ink"
          >
            {r.label}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className={heading}>The command</span>
        <textarea value={run.command} onChange={(event) => change({ command: event.target.value })} rows={2} spellCheck={false} className={clsx(field, 'field-sizing-content')} />
      </label>
      <Controls>
        <Segmented
          label="Its exit code"
          options={[
            { value: '0', label: 'Exit code 0' },
            { value: '1', label: 'Exit code 1' }
          ]}
          value={run.exitCode ? '1' : '0'}
          onChange={(code) => change({ exitCode: Number(code) })}
        />
      </Controls>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className={heading}>What it wrote</span>
          <textarea value={run.output} onChange={(event) => change({ output: event.target.value })} rows={11} wrap="off" spellCheck={false} className={clsx(field, 'flex-1 resize-y')} />
        </label>
        <div className="flex min-w-0 flex-col gap-1">
          <span className={heading}>What CTB Code makes of it</span>
          <div className="flex flex-1 flex-col gap-2.5 rounded-lg border border-line bg-subtle p-2.5 text-[12.5px] text-ink" aria-live="polite">
            {!reading ? (
              'No test in this command.'
            ) : (
              <>
                <div>
                  Exit code {run.exitCode}: {reading.from ? `that of ${reading.from}, the last program. It says nothing of the tests.` : 'that of the tests.'}
                </div>
                <div>
                  {reading.signs.length ? 'In the output:' : reading.from && reading.result === 'failed' ? 'In the output: no line that sums up, but it ends in an error.' : 'In the output: no line that sums up.'}
                  {reading.signs.map((line, i) => (
                    <pre key={i} className="m-0 mt-1 overflow-x-auto font-mono text-[11.5px]">
                      {line.trim()}
                    </pre>
                  ))}
                  {reading.signs.some((line) => /^\s+operator:/.test(line)) && <div className="mt-1 text-muted">So ends the error of a check in Node that did not hold.</div>}
                </div>
                <div className={clsx('mt-auto text-[14px] font-semibold', VERDICTS[reading.result].color)}>{VERDICTS[reading.result].text}</div>
              </>
            )}
          </div>
        </div>
      </div>
      <Note>Change any of it. Without the pipe and what follows it, the exit code is that of the tests, and Node ends with 1 when one fails.</Note>
    </div>
  )
}
