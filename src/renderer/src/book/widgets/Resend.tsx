import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { GLM } from '../data'
import { AXIS, ChartOrTable, DataTable, fmt, GRID, Legend, Note, SERIES, Segmented, SURFACE, Tip } from '../kit'

// Every request of GLM-5.4's turn sent the whole conversation again. The
// trace kept requests 8 to 40; for 1 to 7, only their sum is known, from
// the turn's total. Four responses were cut short in the trace, so their
// split between cached and fresh is not known.

export default function Resend() {
  const [view, setView] = useState<'each' | 'total'>('each')
  const known = GLM.requests.filter((r) => r.prompt != null)
  const knownSum = known.reduce((s, r) => s + r.prompt!, 0)
  const sent = GLM.turn.input + GLM.turn.cacheRead
  const early = sent - knownSum
  const firstKnown = known[0]!.n

  const rows = useMemo(
    () =>
      GLM.requests.map((r) => ({
        n: r.n,
        cached: r.prompt != null && r.cached != null ? r.cached : null,
        fresh: r.prompt != null && r.cached != null ? r.prompt - r.cached : null,
        unsplit: r.prompt != null && r.cached == null ? r.prompt : null,
        prompt: r.prompt
      })),
    []
  )
  const running = useMemo(() => {
    let total = early
    return rows
      .filter((r) => r.n >= firstKnown - 1)
      .map((r) => {
        if (r.n >= firstKnown) total += r.prompt ?? 0
        return { n: r.n, sent: total, length: r.n >= firstKnown ? r.prompt : null }
      })
  }, [rows, early, firstKnown])
  const last = known.at(-1)!

  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Show"
        options={[
          { value: 'each', label: 'Each request' },
          { value: 'total', label: 'Running total' }
        ]}
        value={view}
        onChange={setView}
      />
      {view === 'each' ? (
        <ChartOrTable
          label="Prompt of each request"
          legend={
            <Legend
              items={[
                { color: SERIES[1], label: 'From the cache' },
                { color: SERIES[2], label: 'Fresh' },
                { color: SERIES.other, label: 'Split not recorded' }
              ]}
            />
          }
          chart={
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} {...GRID} />
                <XAxis dataKey="n" {...AXIS} interval={4} />
                <YAxis {...AXIS} tickFormatter={fmt.short} width={44} />
                <Tooltip
                  cursor={{ fill: 'var(--c-hover)' }}
                  content={({ active, payload }) => {
                    const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
                    if (!active || !r) return null
                    if (r.prompt == null) return <Tip title={`Request ${r.n}`} rows={[{ label: 'not kept by the trace', value: '–' }]} />
                    return (
                      <Tip
                        title={`Request ${r.n}`}
                        rows={[
                          { label: 'tokens sent', value: fmt.int(r.prompt) },
                          ...(r.cached != null
                            ? [
                                { label: 'from the cache', value: fmt.int(r.cached), color: SERIES[1] },
                                { label: 'fresh', value: fmt.int(r.fresh!), color: SERIES[2] }
                              ]
                            : [{ label: 'split not recorded', value: '–' }])
                        ]}
                      />
                    )
                  }}
                />
                <Bar dataKey="cached" stackId="p" fill={SERIES[1]} stroke={SURFACE} strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
                <Bar dataKey="fresh" stackId="p" fill={SERIES[2]} stroke={SURFACE} strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                <Bar dataKey="unsplit" stackId="p" fill={SERIES.other} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          }
          table={() => (
            <DataTable
              columns={['Request', 'Sent', 'From the cache', 'Fresh']}
              rows={rows.map((r) => [r.n, r.prompt == null ? 'not kept' : fmt.int(r.prompt), r.cached == null ? '–' : fmt.int(r.cached), r.fresh == null ? '–' : fmt.int(r.fresh)])}
            />
          )}
        />
      ) : (
        <ChartOrTable
          label="Tokens sent so far"
          legend={
            <Legend
              items={[
                { color: SERIES[1], label: 'Sent so far', shape: 'line' },
                { color: SERIES[2], label: 'The conversation’s length', shape: 'line' }
              ]}
            />
          }
          chart={
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={running} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
                <CartesianGrid vertical={false} {...GRID} />
                <XAxis dataKey="n" {...AXIS} />
                <YAxis {...AXIS} tickFormatter={fmt.short} width={44} />
                <Tooltip
                  content={({ active, payload }) => {
                    const r = payload?.[0]?.payload as (typeof running)[number] | undefined
                    if (!active || !r) return null
                    return (
                      <Tip
                        title={`After request ${r.n}`}
                        rows={[
                          { label: 'sent so far', value: fmt.int(r.sent), color: SERIES[1] },
                          ...(r.length != null ? [{ label: 'long, this request', value: fmt.int(r.length), color: SERIES[2] }] : [])
                        ]}
                      />
                    )
                  }}
                />
                <Line dataKey="sent" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line dataKey="length" stroke={SERIES[2]} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          }
          table={() => <DataTable columns={['After request', 'Sent so far', 'Conversation']} rows={running.map((r) => [r.n, fmt.int(r.sent), r.length == null ? '–' : fmt.int(r.length)])} />}
        />
      )}
      <Note>
        GLM-5.4 sent {fmt.short(sent)} tokens over the turn for a conversation that ended {fmt.int(last.prompt!)} long. Requests 1 to {firstKnown - 1}{' '}
        are not in the trace; they sent {fmt.int(early)} together, the turn&apos;s total less the rest.
      </Note>
    </div>
  )
}
