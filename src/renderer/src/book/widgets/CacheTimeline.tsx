import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ORNITH } from '../data'
import { AXIS, ChartOrTable, DataTable, fmt, GRID, Legend, Note, SERIES, SURFACE, Tip } from '../kit'

// ornith-1.5:9b's last 28 requests: how much of each prompt Ollama reused,
// how much it read, and how long the reading took. Each dashed line is a
// trim just before that request.

const rows = ORNITH.requests
  .filter((r) => r.prompt != null && r.cached != null)
  .map((r) => ({ n: r.n, cached: r.cached!, read: r.prompt! - r.cached!, seconds: (r.readMs ?? 0) / 1000, trimmed: r.trimmedBefore }))
const trims = rows.filter((r) => r.trimmed)

function tip(active: boolean | undefined, payload: unknown) {
  const r = (payload as Array<{ payload: (typeof rows)[number] }> | undefined)?.[0]?.payload
  if (!active || !r) return null
  return (
    <Tip
      title={`Request ${r.n}${r.trimmed ? `, after a trim of ${r.trimmed}` : ''}`}
      rows={[
        { label: 'reused', value: fmt.int(r.cached), color: SERIES[1] },
        { label: 'read', value: fmt.int(r.read), color: SERIES[2] },
        { label: 'reading', value: `${r.seconds.toFixed(1)} s` }
      ]}
    />
  )
}

export default function CacheTimeline() {
  const lines = trims.map((t) => <ReferenceLine key={t.n} x={t.n} stroke="var(--c-muted)" strokeDasharray="3 3" />)
  return (
    <ChartOrTable
      label="ornith's prompts"
      legend={
        <Legend
          items={[
            { color: SERIES[1], label: 'Reused from the cache' },
            { color: SERIES[2], label: 'Read' },
            { color: 'var(--c-muted)', label: 'A trim', shape: 'dash' }
          ]}
        />
      }
      chart={
        <div className="flex flex-col gap-1">
          <div className="text-[12px] text-muted">Prompt tokens</div>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={rows} syncId="cache" margin={{ top: 6, right: 8, bottom: 0, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="n" {...AXIS} />
              <YAxis {...AXIS} tickFormatter={fmt.short} width={44} />
              <Tooltip cursor={{ fill: 'var(--c-hover)' }} content={({ active, payload }) => tip(active, payload)} />
              {lines}
              <Bar dataKey="cached" stackId="p" fill={SERIES[1]} stroke={SURFACE} strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
              <Bar dataKey="read" stackId="p" fill={SERIES[2]} stroke={SURFACE} strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
          <div className="mt-2 text-[12px] text-muted">Seconds spent reading</div>
          <ResponsiveContainer width="100%" height={130}>
            <BarChart data={rows} syncId="cache" margin={{ top: 6, right: 8, bottom: 0, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="n" {...AXIS} />
              <YAxis {...AXIS} width={44} />
              <Tooltip cursor={{ fill: 'var(--c-hover)' }} content={({ active, payload }) => tip(active, payload)} />
              {lines}
              <Bar dataKey="seconds" fill={SERIES[2]} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
          <Note>
            Every trim sent the cache back to the same {fmt.int(Math.min(...trims.map((t) => t.cached)))} tokens, and the request after it read
            everything else again.
          </Note>
        </div>
      }
      table={() => (
        <DataTable
          columns={['Request', 'Trimmed before', 'Reused', 'Read', 'Reading']}
          rows={rows.map((r) => [r.n, r.trimmed || '', fmt.int(r.cached), fmt.int(r.read), `${r.seconds.toFixed(1)} s`])}
        />
      )}
    />
  )
}
