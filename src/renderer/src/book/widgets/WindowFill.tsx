import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { TRIM_AT } from '@shared/loop-limits'
import { GLM, ORNITH_5, QWEN_5, type RunLane } from '../data'
import { filled, type Filled, type Part } from '../logic/window'
import { AXIS, ChartOrTable, Controls, DataTable, fmt, GRID, Legend, Note, Segmented, SERIES, Stat, Stats, SURFACE, Tip } from '../kit'

// What each request of a turn held, from the requests as the trace has them:
// in a window that never fills, in one that filled twice, and in one that was
// full nearly all the time.

interface Shown {
  title: string
  lane: RunLane
  window: string
  /** The request from which on the lane had this window, and cut what went beyond (null: never). */
  cutsFrom: number | null
  note: string
}
const LANES = {
  glm: { title: 'GLM-5.4', lane: GLM, window: 'tokens', cutsFrom: null, note: 'From the run of 16 December. The trace begins with request 9.' },
  ornith: { title: 'ornith-1.5:9b', lane: ORNITH_5, window: 'tokens', cutsFrom: 1, note: 'From the run of 28 December.' },
  qwen: {
    title: 'Qwen4-35B-A3B',
    lane: QWEN_5,
    window: 'tokens, of the 66K it asked for',
    cutsFrom: 7,
    note: 'From the run of 28 December. The server ran short of memory at request 3 and again at request 7, and the lane went on with what was left.'
  }
} satisfies Record<string, Shown>
type Key = keyof typeof LANES

const PARTS: Array<{ part: Part; color: string; label: string }> = [
  { part: 'fixed', color: SERIES.other, label: 'Instructions and tools' },
  { part: 'said', color: SERIES[3], label: 'You, and the loop’s reminders' },
  { part: 'model', color: SERIES[2], label: 'What the model wrote' },
  { part: 'results', color: SERIES[1], label: 'Tool results' }
]

export default function WindowFill() {
  const [key, setKey] = useState<Key>('ornith')
  const { lane, window, cutsFrom, note }: Shown = LANES[key]
  const all = useMemo(() => filled(lane), [lane])
  const fullest = all.reduce((most, r) => (r.prompt > most.prompt ? r : most))
  const last = all.at(-1)!
  const trims = all.filter((r) => r.trimmed)
  const limit = lane.window * TRIM_AT
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented label="Model" options={(Object.keys(LANES) as Key[]).map((value) => ({ value, label: LANES[value].title }))} value={key} onChange={setKey} />
      </Controls>
      <Stats>
        <Stat label="The window" value={fmt.short(lane.window)} hint={window} />
        <Stat label="Longest prompt" value={fmt.short(fullest.prompt)} hint={`request ${fullest.n}`} />
        <Stat label="Old results cut" value={trims.length ? `${trims.length} times` : 'never'} hint={trims.length ? `first before request ${trims[0]!.n}` : 'there was room'} />
        <Stat label="Your own words" value={fmt.pct(last.task / last.chars, 2)} hint={`${last.task} characters, in the last prompt`} />
      </Stats>
      <ChartOrTable
        label="What each request held"
        legend={<Legend items={PARTS} />}
        chart={
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={all} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="n" {...AXIS} interval={4} />
              <YAxis {...AXIS} tickFormatter={fmt.short} width={44} />
              <Tooltip cursor={{ fill: 'var(--c-hover)' }} content={({ active, payload }) => (active && payload?.[0] ? <Held request={payload[0].payload as Filled} /> : null)} />
              {PARTS.map(({ part, color }, i) => (
                <Bar
                  key={part}
                  dataKey={`tokens.${part}`}
                  stackId="p"
                  fill={color}
                  stroke={SURFACE}
                  strokeWidth={1}
                  radius={i === PARTS.length - 1 ? [4, 4, 0, 0] : undefined}
                  maxBarSize={24}
                  isAnimationActive={false}
                />
              ))}
              {cutsFrom && (
                <ReferenceLine
                  segment={[
                    { x: cutsFrom, y: limit },
                    { x: last.n, y: limit }
                  ]}
                  stroke="var(--c-muted)"
                  strokeDasharray="4 4"
                />
              )}
            </BarChart>
          </ResponsiveContainer>
        }
        table={() => <DataTable columns={['Request', ...PARTS.map(({ label }) => label), 'In all']} rows={all.map((r) => [r.n, ...PARTS.map(({ part }) => fmt.int(r.tokens[part])), fmt.int(r.prompt)])} />}
      />
      <Note>
        {note} {cutsFrom && `The dashed line is at ${fmt.pct(TRIM_AT, 0)} of the window: when the next prompt would go beyond it, old results go first. `}
        The heights are the server&apos;s counts. What the instructions and the tools take is known from a first request, and the rest is shared out by characters.
      </Note>
    </div>
  )
}

function Held({ request: { n, prompt, tokens, stubs, trimmed } }: { request: Filled }) {
  return (
    <Tip
      title={`Request ${n}${trimmed ? `, after ${trimmed === 1 ? 'an old result' : `${trimmed} old results`} went` : ''}`}
      rows={[
        { label: 'tokens in all', value: fmt.int(prompt) },
        ...PARTS.toReversed().map(({ part, color, label }) => ({ label: label.toLowerCase(), value: fmt.int(tokens[part]), color })),
        { label: 'earlier results left as a note', value: stubs }
      ]}
    />
  )
}
