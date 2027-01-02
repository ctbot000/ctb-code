import { SLOW } from '@shared/writing-speed'
import { useState } from 'react'
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { MUSE_9_LANES, MUSE_LANES } from '../data'
import { AXIS, ChartOrTable, Controls, DataTable, fmt, GRID, Legend, Note, Segmented, SERIES, Slider, Stat, Stats, Tip } from '../kit'
import { judgeAnswers, middleOne, readSlowly, type Answer } from '../logic/speed'

// Two lanes on one computer, answer by answer: how fast it wrote, and where the
// rule for a slow one would speak up. In the sixth run the computer was slow for
// two hours, and in the ninth it never was.

const LANES = [
  { label: 'CTB Code’s loop', color: SERIES[1] },
  { label: 'Claude Code', color: SERIES[2] }
]
const COUNTS = ['1', '2', '3'] as const
const COMPUTERS = [
  { value: 'sixth', label: 'The sixth run', lanes: MUSE_LANES },
  { value: 'ninth', label: 'The ninth run', lanes: MUSE_9_LANES }
] as const
const USUAL = [
  { value: 'all', label: 'Eight answers together', of: SLOW.usual },
  { value: 'middle', label: 'The middle one of eight', of: middleOne }
] as const

const perSecond = (speed: number | null) => (speed === null ? '–' : speed.toFixed(speed < 10 ? 1 : 0))
const nameOf = (a: Answer) => `${LANES[a.lane]!.label}, request ${a.n}`

function tip(active: boolean | undefined, payload: unknown) {
  const a = (payload as Array<{ payload: Answer }> | undefined)?.[0]?.payload
  if (!active || !a) return null
  return (
    <Tip
      title={nameOf(a)}
      rows={[
        { label: 'tokens a second, writing', value: perSecond(a.speed), color: LANES[a.lane]!.color },
        { label: 'usual before it', value: perSecond(a.usual) },
        ...(a.read === null ? [] : [{ label: 'tokens a second, reading', value: perSecond(a.read) }])
      ]}
    />
  )
}

export default function SlowComputer() {
  const [share, setShare] = useState(SLOW.share)
  const [inARow, setInARow] = useState(String(SLOW.inARow))
  const [run, setRun] = useState<(typeof COMPUTERS)[number]['value']>('sixth')
  const [usual, setUsual] = useState<(typeof USUAL)[number]['value']>('all')
  const { lanes } = COMPUTERS.find(({ value }) => value === run)!
  const answers = judgeAnswers(lanes.map((lane) => lane.requests), { share, inARow: Number(inARow), usual: USUAL.find(({ value }) => value === usual)!.of })
  const rows = answers.map((a) => ({ ...a, limit: a.usual === null ? null : a.usual * share }))
  const warnings = answers.filter((a) => a.warn)
  const wrong = warnings.filter((a) => !readSlowly(a))
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented label="The run" options={COMPUTERS} value={run} onChange={setRun} />
      </Controls>
      <Controls>
        <Slider label="Slow is under" value={share} min={0.2} max={0.9} step={0.05} onChange={setShare} format={(v) => `${fmt.pct(v, 0)} of the usual speed`} className="w-64" />
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">So many times in a row</span>
          <Segmented label="So many times in a row" options={COUNTS.map((value) => ({ value, label: value }))} value={inARow} onChange={setInARow} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">The usual speed is that of</span>
          <Segmented label="The usual speed" options={USUAL} value={usual} onChange={setUsual} />
        </div>
      </Controls>
      <Stats>
        <Stat label="Warnings" value={warnings.length} hint={warnings.length > 4 ? 'see the table' : warnings.map((a) => `${a.lane ? 'Claude Code' : 'the loop'} #${a.n}`).join(', ') || 'none'} />
        <Stat label="Of these, false" value={wrong.length} hint="it read as fast as ever" />
      </Stats>
      <ChartOrTable
        label="How fast it wrote"
        legend={
          <Legend
            items={[
              ...LANES,
              { color: 'var(--c-text)', label: 'Slow is below this', shape: 'dash' },
              { color: 'var(--c-warn)', label: 'A warning', shape: 'line' }
            ]}
          />
        }
        chart={
          <div className="flex flex-col gap-1">
            <div className="text-[12px] text-muted">Tokens a second, for each answer in turn</div>
            <ResponsiveContainer width="100%" height={210}>
              <ComposedChart data={rows} margin={{ top: 18, right: 8, bottom: 0, left: 0 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} {...GRID} />
                <XAxis dataKey="at" {...AXIS} interval={9} />
                <YAxis {...AXIS} width={32} />
                <Tooltip cursor={{ fill: 'var(--c-hover)' }} content={({ active, payload }) => tip(active, payload)} />
                <Bar dataKey="speed" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                  {rows.map((a) => (
                    <Cell key={a.at} fill={LANES[a.lane]!.color} />
                  ))}
                </Bar>
                <Line dataKey="limit" type="step" stroke="var(--c-text)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} activeDot={false} isAnimationActive={false} />
                {warnings.map((a) => (
                  <ReferenceLine key={a.at} x={a.at} stroke="var(--c-warn)" strokeWidth={2} label={{ value: '⚠', position: 'top', fill: 'var(--c-warn)', fontSize: 13 }} />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        }
        table={() => (
          <DataTable
            columns={['Answer', 'Tokens', 'Reading, tokens/s', 'Writing, tokens/s', 'Usual before', '']}
            rows={answers.map((a) => [nameOf(a), fmt.int(a.tokens), perSecond(a.read), perSecond(a.speed), perSecond(a.usual), a.warn ? 'warning' : a.slow ? 'slow' : ''])}
          />
        )}
      />
      <Note>
        Answers of under 50 tokens, or a second, are left out. The rule starts as the app has it: under {fmt.pct(SLOW.share, 0)}, {SLOW.inARow} times in a row. Until the ninth run, the usual speed was the middle one of eight.
      </Note>
    </div>
  )
}
