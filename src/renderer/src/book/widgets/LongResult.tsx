import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { HAIKU_8, MUSE_8 } from '../data'
import { HAIKU_PAGE, MUSE_PAGE, pricesWith, waitsWith, type Priced, type Waited } from '../logic/long-result'
import { AXIS, ChartOrTable, Controls, DataTable, fmt, GRID, Legend, Note, Segmented, SERIES, Slider, Stat, Stats, SURFACE, Tip } from '../kit'

// Two turns that opened the project's test page, request by request: what each
// request cost Haiku, and how long each took Muse. The slider cuts the page's text.

const LANES = [
  { value: 'haiku', label: 'Haiku 5.5: what it costs' },
  { value: 'muse', label: 'Muse: how long it takes' }
] as const
type Lane = (typeof LANES)[number]['value']

const COSTS = [
  { part: 'cached', color: SERIES.other, label: 'Prompt from the cache' },
  { part: 'fresh', color: SERIES[1], label: 'New in the prompt' },
  { part: 'answer', color: SERIES[2], label: 'The answer' },
  { part: 'long', color: SERIES[3], label: 'More for a prompt over 100,000 tokens' }
] as const
const TIMES = [
  { part: 'reading', color: SERIES[1], label: 'Until the first token: reading' },
  { part: 'writing', color: SERIES[2], label: 'Writing' }
] as const

const STEP = 500
const add = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0)
const cents = (usd: number) => `$${usd.toFixed(3)}`
/** 280,158 ms → 4 min 40 s. */
const clock = (ms: number) => {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`
}

export default function LongResult() {
  const [lane, setLane] = useState<Lane>('haiku')
  const [cut, setCut] = useState(Infinity)
  const page = lane === 'haiku' ? HAIKU_PAGE : MUSE_PAGE
  const most = Math.ceil(page.chars / STEP) * STEP
  const chars = Math.min(cut, page.chars)
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented<Lane> label="Lane" options={LANES} value={lane} onChange={setLane} />
        <Slider
          label="Characters of the page’s text"
          value={Math.min(cut, most)}
          min={STEP}
          max={most}
          step={STEP}
          onChange={(value) => setCut(value === most ? Infinity : value)}
          format={() => (chars === page.chars ? `${fmt.int(chars)}, as it was` : fmt.int(chars))}
          className="w-72"
        />
      </Controls>
      {lane === 'haiku' ? <Costs chars={chars} /> : <Times chars={chars} />}
    </div>
  )
}

/** Even steps up to the highest bar as it was, so that the axis stays when the text gets shorter. */
const ticksOver = (values: number[], step: number) => Array.from({ length: Math.ceil(Math.max(...values) / step) + 1 }, (_, i) => i * step)
const COST_TICKS = ticksOver(pricesWith(Infinity).map(({ total }) => total), 0.01)
const TIME_TICKS = ticksOver(waitsWith(Infinity).map(({ reading, writing }) => reading + writing), 120_000)
const tokensOf = (page: typeof HAIKU_PAGE, chars: number) => `${fmt.int((page.tokens * chars) / page.chars)} tokens`

function Costs({ chars }: { chars: number }) {
  const rows = pricesWith(chars)
  const hit = rows.find(({ n }) => n === HAIKU_PAGE.request)!
  const all = add(rows.map(({ total }) => total))
  return (
    <>
      <Stats>
        <Stat label="The page’s text" value={tokensOf(HAIKU_PAGE, chars)} />
        <Stat label="The request that got it" value={cents(hit.total)} hint={`${fmt.int(hit.prompt)} tokens${hit.long ? ', at 5 times the price' : ''}`} />
        <Stat label="The whole turn" value={cents(all)} hint={`${HAIKU_8.requests.length} requests`} />
        <Stat label="That request’s share" value={fmt.pct(hit.total / all, 0)} />
      </Stats>
      <ChartOrTable
        label="What each request cost"
        legend={<Legend items={COSTS} />}
        chart={
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="n" {...AXIS} interval={4} />
              <YAxis domain={[0, COST_TICKS.at(-1)!]} ticks={COST_TICKS} {...AXIS} tickFormatter={(v: number) => `$${v.toFixed(2)}`} width={44} />
              <Tooltip
                cursor={{ fill: 'var(--c-hover)' }}
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as Priced | undefined
                  if (!active || !r) return null
                  return (
                    <Tip
                      title={`Request ${r.n}: $${r.total.toFixed(4)}`}
                      rows={[
                        ...COSTS.filter(({ part }) => part !== 'long' || r.long)
                          .toReversed()
                          .map(({ part, color, label }) => ({ label: label.toLowerCase(), value: `$${r[part].toFixed(4)}`, color })),
                        { label: 'tokens in the prompt', value: fmt.int(r.prompt) }
                      ]}
                    />
                  )
                }}
              />
              {COSTS.map(({ part, color }) => (
                <Bar key={part} dataKey={part} stackId="c" fill={color} stroke={SURFACE} strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        }
        table={() => (
          <DataTable
            columns={['Request', 'Prompt, tokens', ...COSTS.map(({ label }) => label), 'In all']}
            rows={rows.map((r) => [r.n, fmt.int(r.prompt), ...COSTS.map(({ part }) => (r[part] ? `$${r[part].toFixed(4)}` : '–')), `$${r.total.toFixed(4)}`])}
          />
        )}
      />
      <Note>By Anthropic&apos;s list price and the tokens of each request. It adds up to what Claude Code gave for the turn.</Note>
    </>
  )
}

function Times({ chars }: { chars: number }) {
  const rows = waitsWith(chars)
  const hit = rows.find(({ n }) => n === MUSE_PAGE.request)!
  const [now, was] = [rows, waitsWith(Infinity)].map((all) => add(all.map(({ reading, writing }) => reading + writing))) as [number, number]
  return (
    <>
      <Stats>
        <Stat label="The page’s text" value={tokensOf(MUSE_PAGE, chars)} />
        <Stat label="Read before the next answer" value={clock(hit.reading)} hint={`request ${hit.n}, a prompt of ${fmt.int(hit.prompt)} tokens`} />
        <Stat label="The whole turn" value={clock(MUSE_8.turn.ms - was + now)} hint={`${MUSE_8.requests.length} requests`} />
      </Stats>
      <ChartOrTable
        label="How long each request took"
        legend={<Legend items={TIMES} />}
        chart={
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap={2}>
              <CartesianGrid vertical={false} {...GRID} />
              <XAxis dataKey="n" {...AXIS} interval={4} />
              <YAxis domain={[0, TIME_TICKS.at(-1)!]} ticks={TIME_TICKS} {...AXIS} tickFormatter={(v: number) => `${Math.round(v / 60_000)} min`} width={48} />
              <Tooltip
                cursor={{ fill: 'var(--c-hover)' }}
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as Waited | undefined
                  if (!active || !r) return null
                  return (
                    <Tip
                      title={`Request ${r.n}: ${clock(r.reading + r.writing)}`}
                      rows={[
                        ...TIMES.toReversed().map(({ part, color, label }) => ({ label: label.toLowerCase(), value: clock(r[part]), color })),
                        { label: 'tokens in the prompt', value: fmt.int(r.prompt) }
                      ]}
                    />
                  )
                }}
              />
              {TIMES.map(({ part, color }) => (
                <Bar key={part} dataKey={part} stackId="t" fill={color} stroke={SURFACE} strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        }
        table={() => (
          <DataTable
            columns={['Request', 'Prompt, tokens', ...TIMES.map(({ label }) => label), 'In all']}
            rows={rows.map((r) => [r.n, fmt.int(r.prompt), clock(r.reading), clock(r.writing), clock(r.reading + r.writing)])}
          />
        )}
      />
      <Note>The longest bar, at request 7, is a thought: the plan for the game. The blue bars before it are the project&apos;s files. At 17 the loop had trimmed, and most of the prompt had to be read anew.</Note>
    </>
  )
}
