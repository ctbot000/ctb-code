import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ORNITH } from '../data'
import { AXIS, Controls, fmt, GRID, Note, SERIES, Slider, Stat, Stats, Tip } from '../kit'

// Writing a token reads every weight from memory once, so memory bandwidth
// over the model's size is a ceiling on writing speed. Apple gives the
// M5's bandwidth as 153 GB/s; the run measured the rest.

const PARAMETERS = 9.0e9 + 0.456e9
const Q4_K_M = (6.6e9 * 8) / PARAMETERS

function measured() {
  let tokens = 0
  let ms = 0
  for (const r of ORNITH.requests) {
    if (r.output == null || !r.writeMs) continue
    tokens += r.output
    ms += r.writeMs
  }
  return tokens / (ms / 1000)
}

export default function SpeedLimit() {
  const [bandwidth, setBandwidth] = useState(153)
  const [bits, setBits] = useState(Q4_K_M)
  const size = (PARAMETERS * bits) / 8
  const ceiling = (bandwidth * 1e9) / size
  const got = measured()
  const rows = [
    { name: 'Ceiling', value: ceiling, color: SERIES[1] },
    { name: 'The run', value: got, color: SERIES[2] }
  ]
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Slider label="Memory bandwidth" value={bandwidth} min={50} max={800} step={1} onChange={setBandwidth} format={(v) => `${v} GB/s${v === 153 ? ' (M5)' : ''}`} className="w-56" />
        <Slider label="Bits a weight" value={bits} min={2} max={16} step={0.01} onChange={setBits} format={(v) => (Math.abs(v - Q4_K_M) < 0.01 ? `${v.toFixed(2)} (Q4_K_M)` : v.toFixed(2))} className="w-56" />
      </Controls>
      <Stats>
        <Stat label="Read per token" value={`${(size / 1e9).toFixed(1)} GB`} />
        <Stat label="At most" value={`${ceiling.toFixed(1)} tokens/s`} hint="bandwidth ÷ size" />
        <Stat label="The run wrote" value={`${got.toFixed(1)} tokens/s`} hint={`${fmt.pct(got / ceiling, 0)} of the ceiling`} />
      </Stats>
      <ResponsiveContainer width="100%" height={110}>
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 48, bottom: 4, left: 0 }}>
          <CartesianGrid horizontal={false} {...GRID} />
          <XAxis type="number" {...AXIS} domain={[0, Math.max(30, Math.ceil(ceiling / 10) * 10)]} />
          <YAxis type="category" dataKey="name" {...AXIS} width={64} />
          <Tooltip cursor={{ fill: 'var(--c-hover)' }} content={({ active, payload }) => (active && payload?.[0] ? <Tip title={String(payload[0].payload.name)} rows={[{ label: 'tokens a second', value: Number(payload[0].value).toFixed(1) }]} /> : null)} />
          <Bar dataKey="value" barSize={22} radius={[0, 4, 4, 0]} isAnimationActive={false} fill={SERIES[1]}>
            <LabelList dataKey="value" position="right" formatter={(v: unknown) => Number(v).toFixed(1)} style={{ fill: 'var(--c-text)', fontSize: 11 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <Note>
        The ceiling leaves out the KV cache, which is read for every token too, and the heat: a fanless laptop slows down as it warms. Fewer bits
        a weight mean less to read, which is one reason quantized models write faster.
      </Note>
    </div>
  )
}
