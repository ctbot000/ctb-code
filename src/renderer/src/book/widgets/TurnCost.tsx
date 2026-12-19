import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { GLM, GLM_PRICE } from '../data'
import { AXIS, ChartOrTable, Controls, DataTable, fmt, GRID, Legend, Note, SERIES, Slider, Stat, Stats, SURFACE, Tip } from '../kit'

// What a turn costs at GLM-5.4's prices, in a simple model: each request
// sends the whole conversation, which grows by the same amount each time;
// with the cache, each token is fresh once and cached in every request
// after. The defaults are fitted to the run: its 40 requests sent 2.17M
// tokens and the last one was 79,332 long.

const RUN_REQUESTS = GLM.turn.requests
const LAST = GLM.requests.findLast((r) => r.prompt != null)!.prompt!
const SENT = GLM.turn.input + GLM.turn.cacheRead
// p(i) = start + (i - 1) * added: the last is LAST and the sum is SENT.
const ADDED = Math.round((RUN_REQUESTS * LAST - SENT) / ((RUN_REQUESTS * (RUN_REQUESTS - 1)) / 2))
const START = LAST - (RUN_REQUESTS - 1) * ADDED
const WRITTEN = Math.round(GLM.turn.output / RUN_REQUESTS)

function costOf(requests: number, start: number, added: number, written: number, cache: boolean) {
  const last = start + (requests - 1) * added
  const sent = requests * start + added * ((requests * (requests - 1)) / 2)
  const fresh = cache ? last : sent
  const cached = sent - fresh
  const parts = { cached: (cached * GLM_PRICE.cached) / 1e6, fresh: (fresh * GLM_PRICE.fresh) / 1e6, written: (requests * written * GLM_PRICE.output) / 1e6 }
  return { ...parts, total: parts.cached + parts.fresh + parts.written, sent, last }
}

export default function TurnCost() {
  const [requests, setRequests] = useState(RUN_REQUESTS)
  const [added, setAdded] = useState(ADDED)
  const [cache, setCache] = useState(true)
  const now = costOf(requests, START, added, WRITTEN, cache)
  const twice = costOf(requests * 2, START, added, WRITTEN, cache)
  const curve = useMemo(
    () => Array.from({ length: 50 }, (_, i) => (i + 1) * 2).map((n) => ({ n, withCache: costOf(n, START, added, WRITTEN, true).total, without: costOf(n, START, added, WRITTEN, false).total })),
    [added]
  )
  const share = (x: number) => fmt.pct(x / now.total, 0)
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Slider label="Requests in the turn" value={requests} min={2} max={100} onChange={setRequests} />
        <Slider label="Tokens each request adds" value={added} min={200} max={5000} step={50} onChange={setAdded} format={fmt.int} />
        <label className="flex items-center gap-2 text-[12.5px] text-ink">
          <input type="checkbox" checked={cache} onChange={(e) => setCache(e.target.checked)} className="accent-[var(--c-accent)]" />
          Prefix cache
        </label>
      </Controls>
      <Stats>
        <Stat label="The turn costs" value={fmt.usd(now.total)} hint={`${fmt.short(now.sent)} tokens sent`} />
        <Stat label="Cached" value={fmt.usd(now.cached)} hint={cache ? share(now.cached) : 'no cache'} />
        <Stat label="Fresh" value={fmt.usd(now.fresh)} hint={share(now.fresh)} />
        <Stat label="Written" value={fmt.usd(now.written)} hint={share(now.written)} />
        <Stat label={`Twice as long, ${requests * 2} requests`} value={fmt.usd(twice.total)} hint={`×${(twice.total / now.total).toFixed(1)}`} />
      </Stats>
      <ChartOrTable
        label="Cost by length of turn"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'With the prefix cache', shape: 'line' },
              { color: SERIES[2], label: 'Without', shape: 'line' }
            ]}
          />
        }
        chart={
          <ResponsiveContainer width="100%" height={220}>
            <LineChart data={curve} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="n" {...AXIS} type="number" domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} />
              <YAxis {...AXIS} tickFormatter={(v: number) => `$${v}`} width={44} />
              <Tooltip
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as (typeof curve)[number] | undefined
                  if (!active || !r) return null
                  return (
                    <Tip
                      title={`${r.n} requests`}
                      rows={[
                        { label: 'with the cache', value: fmt.usd(r.withCache), color: SERIES[1] },
                        { label: 'without', value: fmt.usd(r.without), color: SERIES[2] }
                      ]}
                    />
                  )
                }}
              />
              <Line dataKey="withCache" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="without" stroke={SERIES[2]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <ReferenceDot x={requests} y={now.total} r={5} fill={cache ? SERIES[1] : SERIES[2]} stroke={SURFACE} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        }
        table={() => <DataTable columns={['Requests', 'With the cache', 'Without']} rows={curve.filter((r) => r.n % 10 === 0).map((r) => [r.n, fmt.usd(r.withCache), fmt.usd(r.without)])} />}
      />
      <Note>
        At {RUN_REQUESTS} requests adding {fmt.int(ADDED)} tokens each, from {fmt.int(START)}, the model sends {fmt.short(SENT)} tokens and costs{' '}
        {fmt.usd(costOf(RUN_REQUESTS, START, ADDED, WRITTEN, true).total)}: the run&apos;s own totals. Prices: {fmt.usd(GLM_PRICE.cached)} a million
        cached, {fmt.usd(GLM_PRICE.fresh)} fresh, {fmt.usd(GLM_PRICE.output)} written, {fmt.int(WRITTEN)} tokens written a request.
      </Note>
    </div>
  )
}
