import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { kvBytes, kvBytesPerToken, ORNITH_KV, type KvShape } from '../logic/kv'
import { AXIS, ChartOrTable, Controls, DataTable, fmt, GRID, Legend, Note, SERIES, Segmented, Stat, Stats, SURFACE, Tip } from '../kit'

// What the KV cache holds, from ornith-1.5:9b's shape as Ollama shows it:
// 8 of 32 layers use full attention, each with 4 key/value heads of 256
// numbers. Pick the window and how many bytes a number takes.

const WINDOWS = [4096, 8192, 16384, 32768, 65536, 131072, 262144]
const GIB = 2 ** 30
/** The laptop in the run: 16 GB of memory, in GiB. */
const MEMORY = (16 * 1e9) / GIB
const MODEL_FILE = (6.6 * 1e9) / GIB

const label = (tokens: number) => `${tokens / 1024}K`

export default function KvCache() {
  const [at, setAt] = useState(3)
  const [bytes, setBytes] = useState<'2' | '1' | '0.5'>('2')
  const shape: KvShape = { ...ORNITH_KV, bytes: Number(bytes) }
  const all: KvShape = { ...shape, fullLayers: 32 }
  const window = WINDOWS[at]!
  const rows = useMemo(() => WINDOWS.map((w, i) => ({ i, w, hybrid: kvBytes(shape, w) / GIB, full: kvBytes(all, w) / GIB })), [bytes])
  const total = MODEL_FILE + kvBytes(shape, window) / GIB
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Window</span>
          <Segmented label="Window" options={WINDOWS.map((w, i) => ({ value: String(i), label: label(w) }))} value={String(at)} onChange={(v) => setAt(Number(v))} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Each number takes</span>
          <Segmented
            label="Bytes a number"
            options={[
              { value: '2', label: '16 bits' },
              { value: '1', label: '8 bits' },
              { value: '0.5', label: '4 bits' }
            ]}
            value={bytes}
            onChange={setBytes}
          />
        </div>
      </Controls>
      <Stats>
        <Stat label="Per token" value={fmt.bytes(kvBytesPerToken(shape))} hint="8 full-attention layers" />
        <Stat label={`At ${label(window)} tokens`} value={fmt.bytes(kvBytes(shape, window))} hint={`all 32 full: ${fmt.bytes(kvBytes(all, window))}`} />
        <Stat label="With the 6.6 GB model" value={`${total.toFixed(1)} GiB`} hint={total > MEMORY ? 'more than the laptop’s 16 GB' : `of ${MEMORY.toFixed(1)} GiB (16 GB)`} />
      </Stats>
      <ChartOrTable
        label="KV cache by window"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'ornith: 8 full-attention layers', shape: 'line' },
              { color: SERIES[2], label: 'If all 32 were full', shape: 'line' },
              { color: 'var(--c-muted)', label: 'The laptop’s memory', shape: 'dash' }
            ]}
          />
        }
        chart={
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="i" {...AXIS} type="number" domain={[0, WINDOWS.length - 1]} ticks={WINDOWS.map((_, i) => i)} tickFormatter={(i: number) => label(WINDOWS[i]!)} />
              <YAxis {...AXIS} width={44} tickFormatter={(v: number) => `${v} GiB`} domain={[0, 'auto']} />
              <ReferenceLine y={MEMORY} stroke="var(--c-muted)" strokeDasharray="4 4" />
              <Tooltip
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
                  if (!active || !r) return null
                  return (
                    <Tip
                      title={`${label(r.w)} tokens`}
                      rows={[
                        { label: '8 full layers', value: fmt.bytes(r.hybrid * GIB), color: SERIES[1] },
                        { label: 'all 32 full', value: fmt.bytes(r.full * GIB), color: SERIES[2] }
                      ]}
                    />
                  )
                }}
              />
              <Line dataKey="hybrid" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="full" stroke={SERIES[2]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <ReferenceDot x={at} y={rows[at]!.hybrid} r={5} fill={SERIES[1]} stroke={SURFACE} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        }
        table={() => <DataTable columns={['Window', '8 full layers', 'All 32 full']} rows={rows.map((r) => [label(r.w), fmt.bytes(r.hybrid * GIB), fmt.bytes(r.full * GIB)])} />}
      />
      <Note>
        Per token: 2 (a key and a value) × layers × 4 heads × 256 numbers × bytes a number. The window doubles at each step along the bottom, so
        the lines bend upward although the cache only grows in proportion. Ollama can keep the cache at 8 bits instead of 16, at some cost in
        accuracy.
      </Note>
    </div>
  )
}
