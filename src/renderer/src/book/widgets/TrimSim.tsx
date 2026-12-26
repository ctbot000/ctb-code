import { useMemo, useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { maxReadChars, maxResultChars } from '@shared/loop-limits'
import { LOCAL_RUNS } from '../data'
import { calibrate, firstChanges, nowRules, runRules, secondChanges, simulateRun } from '../logic/run'
import type { Rules } from '../logic/trim'
import { AXIS, ChartOrTable, Controls, DataTable, fmt, GRID, Legend, Note, SERIES, Segmented, Stat, Stats, SURFACE, Tip } from '../kit'

// ornith's turn in a scored run, replayed under other rules. The answers
// and calls stay as the model made them; the loop's trimming is done again
// with the rules chosen, and what the server would have read follows from
// what the run measured: its prompts (fitted from the characters sent), the
// point its cache went back to after a trim, and its reading speed.

// Both runs had a window of 32K, so the presets hold for each.
const W = LOCAL_RUNS[0]!.lane.window
const RUN = runRules(W)

const PRESETS = {
  run: { label: 'As in the run', rules: RUN },
  first: { label: 'After the first run', rules: firstChanges(W) },
  second: { label: 'After the second', rules: secondChanges(W) },
  now: { label: 'CTB Code now', rules: nowRules(W) }
} as const

const ESTIMATES: ReadonlyArray<{ value: Rules['estimate']; label: string }> = [
  { value: 'all', label: 'All it wrote, at 3.5 characters a token' },
  { value: 'sent', label: 'Only what is sent, at 3.5' },
  { value: 'count', label: 'The server’s last count' }
]

export default function TrimSim() {
  const [at, setAt] = useState(0)
  const calibration = useMemo(() => calibrate(LOCAL_RUNS[at]!.lane), [at])
  const [rules, setRules] = useState<Rules>(RUN)
  const result = useMemo(() => simulateRun(calibration, rules), [calibration, rules])
  const baseline = useMemo(() => simulateRun(calibration, RUN), [calibration])
  const preset = (Object.keys(PRESETS) as Array<keyof typeof PRESETS>).find((key) => JSON.stringify(PRESETS[key].rules) === JSON.stringify(rules))
  const set = (next: Partial<Rules>) => setRules((r) => ({ ...r, ...next }))
  const rows = result.steps.map((s) => ({ ...s, reused: s.cached }))
  const delta = result.seconds - baseline.seconds
  const largest = Math.max(...result.steps.map((s) => s.prompt))
  // The first request has nothing before it to estimate from.
  const off = result.steps.slice(1).reduce((sum, s) => sum + Math.abs(s.estimate - s.prompt) / s.prompt, 0) / (result.steps.length - 1)
  const largestInRun = Math.max(...baseline.steps.map((s) => s.prompt))
  const top = Math.max(W, largest)
  return (
    <div className="flex flex-col gap-3">
      <Segmented label="Run" options={LOCAL_RUNS.map((run, i) => ({ value: String(i), label: run.title }))} value={String(at)} onChange={(v) => setAt(Number(v))} />
      <Segmented
        label="Rules"
        options={(Object.keys(PRESETS) as Array<keyof typeof PRESETS>).map((key) => ({ value: key, label: PRESETS[key].label }))}
        value={preset ?? ('' as keyof typeof PRESETS)}
        onChange={(key) => setRules(PRESETS[key].rules)}
      />
      <Controls>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Trim down to</span>
          <Segmented
            label="Trim down to"
            options={[
              { value: '0.5', label: '50% of the window' },
              { value: '0.3', label: '30%' }
            ]}
            value={String(rules.trimTo)}
            onChange={(v) => set({ trimTo: Number(v) })}
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">A Read returns at most</span>
          <Segmented
            label="Read cap"
            options={[
              { value: String(maxResultChars(W)), label: `${fmt.int(maxResultChars(W))} characters` },
              { value: String(maxReadChars(W)), label: fmt.int(maxReadChars(W)) }
            ]}
            value={String(rules.readCap)}
            onChange={(v) => set({ readCap: Number(v) })}
          />
        </div>
        <label className="flex items-center gap-2 pb-1 text-[12.5px] text-ink">
          <input type="checkbox" checked={rules.shareRoom} onChange={(e) => set({ shareRoom: e.target.checked })} className="accent-[var(--c-accent)]" />
          One answer’s results share half the window
        </label>
      </Controls>
      <Controls>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">A trim leaves alone the results of</span>
          <Segmented
            label="A trim leaves alone the results of"
            options={[
              { value: '2', label: 'the last two answers' },
              { value: '1', label: 'the last' }
            ]}
            value={String(rules.spare)}
            onChange={(v) => set({ spare: Number(v) })}
          />
        </div>
        <label className="flex items-center gap-2 pb-1 text-[12.5px] text-ink">
          <input type="checkbox" checked={rules.notes} onChange={(e) => set({ notes: e.target.checked })} className="accent-[var(--c-accent)]" />
          It waits one request, for the model to say what it learned
        </label>
      </Controls>
      <Controls>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">The loop estimates the prompt from</span>
          <Segmented label="The estimate" options={ESTIMATES} value={rules.estimate} onChange={(estimate) => set({ estimate })} />
        </div>
      </Controls>
      <Stats>
        <Stat label="Trims" value={result.trims} hint={`the run: ${baseline.trims}`} />
        <Stat label="Tokens read" value={fmt.short(result.read)} hint={`the run: ${fmt.short(baseline.read)}`} />
        <Stat
          label="Time reading"
          value={fmt.minutes(result.seconds * 1000)}
          hint={Math.abs(delta) < 1 ? 'same as the run' : `${delta < 0 ? '−' : '+'}${fmt.minutes(Math.abs(delta) * 1000)} against the run`}
        />
        <Stat label="Largest prompt" value={fmt.pct(largest / W, 0)} hint={`of the window; the run: ${fmt.pct(largestInRun / W, 0)}`} />
        <Stat label="Estimate off by" value={fmt.pct(off, off < 0.1 ? 1 : 0)} hint="on average" />
      </Stats>
      <ChartOrTable
        label="The replayed turn"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'Reused' },
              { color: SERIES[2], label: 'Read' },
              { color: SERIES[3], label: 'The loop’s estimate', shape: 'line' },
              { color: 'var(--c-muted)', label: `Trim at ${fmt.pct(rules.trimAt, 0)}, down to ${fmt.pct(rules.trimTo, 0)}`, shape: 'dash' },
              ...(largest > W ? [{ color: 'var(--c-text)', label: 'The window', shape: 'dash' as const }] : [])
            ]}
          />
        }
        chart={
          <ResponsiveContainer width="100%" height={250}>
            <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="n" {...AXIS} interval={4} />
              <YAxis {...AXIS} tickFormatter={fmt.short} width={44} domain={[0, top]} />
              {largest > W && <ReferenceLine y={W} stroke="var(--c-text)" strokeDasharray="4 4" />}
              <ReferenceLine y={W * rules.trimAt} stroke="var(--c-muted)" strokeDasharray="4 4" />
              <ReferenceLine y={W * rules.trimTo} stroke="var(--c-muted)" strokeDasharray="4 4" />
              <Tooltip
                cursor={{ fill: 'var(--c-hover)' }}
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
                  if (!active || !r) return null
                  return (
                    <Tip
                      title={`Request ${r.n}${r.trimmed ? `, after trimming ${r.trimmed} results` : ''}`}
                      rows={[
                        { label: 'reused', value: fmt.int(r.cached), color: SERIES[1] },
                        { label: 'read', value: fmt.int(r.read), color: SERIES[2] },
                        { label: 'the loop’s estimate', value: fmt.int(r.estimate), color: SERIES[3] }
                      ]}
                    />
                  )
                }}
              />
              <Bar dataKey="reused" stackId="p" fill={SERIES[1]} stroke={SURFACE} strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
              <Bar dataKey="read" stackId="p" fill={SERIES[2]} stroke={SURFACE} strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              <Line dataKey="estimate" stroke={SERIES[3]} strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        }
        table={() => (
          <DataTable
            columns={['Request', 'Trimmed', 'Estimate', 'Prompt', 'Reused', 'Read']}
            rows={result.steps.map((s) => [s.n, s.trimmed || '', fmt.int(s.estimate), fmt.int(s.prompt), fmt.int(s.cached), fmt.int(s.read)])}
          />
        )}
      />
      <Note>
        A replay, not a new run: the model would have read and answered differently. Under the run&apos;s own rules it trims where the run did. The
        prompts come from the characters sent, at {calibration.fit.perToken.toFixed(2)} a token plus {fmt.int(calibration.fit.base)} (within{' '}
        {fmt.pct(calibration.fit.meanError)} of the run&apos;s on average); after a trim the server goes back to {fmt.int(calibration.restore)} tokens,
        the earliest point it went back to in the run, and it reads {Math.round(calibration.speed)} tokens a second, as it did after the run&apos;s
        trims.
        {largest > W && (
          <>
            {' '}
            The largest prompts are more than the window holds: Ollama would read only the newest messages that fit, and the system prompt.
          </>
        )}
        {rules.estimate === 'count' && (
          <>
            {' '}
            The server&apos;s counts are worked out here too, so an estimate from them looks better than it was against the real ones: the table
            below has those.
          </>
        )}
      </Note>
    </div>
  )
}
