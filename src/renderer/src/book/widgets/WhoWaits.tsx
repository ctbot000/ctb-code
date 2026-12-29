import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ABSENCES, ASKED, inWords, outcome, spanOf, type Outcome } from '../logic/away'
import { AXIS, ChartOrTable, Controls, DataTable, GRID, Legend, Note, Segmented, SERIES, Slider, Stat, Stats, SURFACE, Tip } from '../kit'

// A computer that sleeps for some minutes, and a lane that asks for it: five
// absences, each from the moment the lane lost its server, against how long the
// lane keeps asking.

const MINUTES = 10
const WHO = [
  { value: 'loop', label: 'CTB Code’s loop' },
  { value: 'claudeCode', label: 'Claude Code' },
  { value: 'begin', label: 'A lane that begins' }
] as const
const OUTCOMES: Record<Outcome, { text: string; color: string }> = {
  'goes on': { text: '✓ the lane goes on', color: 'var(--c-ok)' },
  'gives up': { text: '✗ the lane gives up', color: 'var(--c-bad)' },
  'cannot tell': { text: '? cannot tell', color: 'var(--c-muted)' }
}

const rows = ABSENCES.map((absence) => {
  const { gone, back } = spanOf(absence)
  return { absence, name: `${absence.day}, ${absence.lost.slice(0, 5)}`, gone, back, sure: gone / 60, open: (back ?? MINUTES * 60) / 60 - gone / 60 }
})
type Row = (typeof rows)[number]

/** Between which two moments it came back. */
const cameBack = ({ gone, back }: Row) => (back === null ? `after ${inWords(gone)} at the earliest` : back - gone < 10 ? `after ${inWords(back)}` : `between ${inWords(gone)} and ${inWords(back)}`)

export default function WhoWaits() {
  const [asks, setAsks] = useState<number>(ASKED.loop)
  const who = WHO.find(({ value }) => ASKED[value] === asks)?.value
  const outcomes = rows.map(({ absence }) => outcome(absence, asks))
  const count = (what: Outcome) => outcomes.filter((o) => o === what).length
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Slider label="A lane keeps asking for" value={asks} min={0} max={MINUTES * 60} onChange={setAsks} format={inWords} className="w-64" />
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">As on 30 December</span>
          <Segmented<(typeof WHO)[number]['value'] | ''> label="As on 30 December" options={WHO} value={who ?? ''} onChange={(next) => next && setAsks(ASKED[next])} />
        </div>
      </Controls>
      <Stats>
        <Stat label="Lanes that go on" value={`${count('goes on')} of ${rows.length}`} />
        <Stat label="Lanes that give up" value={count('gives up')} />
        <Stat label="Cannot tell" value={count('cannot tell')} />
      </Stats>
      <ChartOrTable
        label="How long the computer was gone"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'The computer is gone' },
              { color: SERIES.other, label: 'It came back in here, or nobody asked any more' },
              { color: 'var(--c-text)', label: 'The lane asks until here', shape: 'dash' }
            ]}
          />
        }
        chart={
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid horizontal={false} {...GRID} />
              <XAxis type="number" domain={[0, MINUTES]} ticks={[0, 2, 4, 6, 8, 10]} {...AXIS} tickFormatter={(v: number) => `${v} min`} />
              <YAxis
                type="category"
                dataKey="name"
                {...AXIS}
                width={116}
                tick={({ x, y, index }) => (
                  <text x={x} y={y} textAnchor="end" fontSize={11}>
                    <tspan x={x} dy="-0.2em" fill="var(--c-text)">
                      {rows[index]!.name}
                    </tspan>
                    <tspan x={x} dy="1.25em" fill={OUTCOMES[outcomes[index]!].color} fontWeight={600}>
                      {OUTCOMES[outcomes[index]!].text}
                    </tspan>
                  </text>
                )}
              />
              <Tooltip
                cursor={{ fill: 'var(--c-hover)' }}
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as Row | undefined
                  if (!active || !r) return null
                  return (
                    <Tip
                      title={`${r.name} KST, the computer with ${r.absence.model}`}
                      rows={[
                        { label: 'gone for sure', value: inWords(r.gone), color: SERIES[1] },
                        { label: 'it came back', value: cameBack(r) }
                      ]}
                    />
                  )
                }}
              />
              <Bar dataKey="sure" stackId="t" fill={SERIES[1]} stroke={SURFACE} strokeWidth={2} barSize={18} isAnimationActive={false} />
              <Bar dataKey="open" stackId="t" fill={SERIES.other} stroke={SURFACE} strokeWidth={2} barSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false} />
              <ReferenceLine x={asks / 60} stroke="var(--c-text)" strokeWidth={1.5} strokeDasharray="4 3" />
            </BarChart>
          </ResponsiveContainer>
        }
        table={() => (
          <DataTable
            columns={['Lost at (KST)', 'Computer', 'It came back', 'The lane']}
            rows={rows.map((r, i) => [r.name, `with ${r.absence.model}`, cameBack(r), OUTCOMES[outcomes[i]!].text])}
          />
        )}
      />
      <Note>Four of the five are the same computer. When the fourth came back, its server&apos;s own counters say.</Note>
    </div>
  )
}
