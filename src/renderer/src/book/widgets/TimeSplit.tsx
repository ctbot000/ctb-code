import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { GLM, ORNITH } from '../data'
import { AXIS, ChartOrTable, DataTable, GRID, Legend, Note, SERIES, SURFACE, Tip } from '../kit'

// Where each lane's turn went, in minutes, from the requests the trace
// kept: for ornith, Ollama's own times for reading and writing; for GLM,
// the wait for the first byte of each answer and the streaming after it.

const sum = (xs: Array<number | null>) => xs.reduce<number>((s, x) => s + (x ?? 0), 0) / 60000

const ornithRead = sum(ORNITH.requests.map((r) => r.readMs))
const ornithWrite = sum(ORNITH.requests.map((r) => r.writeMs))
const glmWait = sum(GLM.requests.map((r) => r.firstByteMs))
const glmStream = sum(GLM.requests.map((r) => (r.ms != null && r.firstByteMs != null ? r.ms - r.firstByteMs : null)))

const rows = [
  { lane: 'ornith-1.5:9b', first: ornithRead, second: ornithWrite, rest: ORNITH.turn.ms / 60000 - ornithRead - ornithWrite },
  { lane: 'GLM-5.4', first: glmWait, second: glmStream, rest: GLM.turn.ms / 60000 - glmWait - glmStream }
]

export default function TimeSplit() {
  return (
    <ChartOrTable
      label="Where the time went"
      legend={
        <Legend
          items={[
            { color: SERIES[1], label: 'Reading the prompt (GLM: wait for the first token)' },
            { color: SERIES[2], label: 'Writing the answer' },
            { color: SERIES.other, label: 'Everything else' }
          ]}
        />
      }
      chart={
        <div>
          <ResponsiveContainer width="100%" height={120}>
            <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid horizontal={false} {...GRID} />
              <XAxis type="number" {...AXIS} tickFormatter={(v: number) => `${v} min`} />
              <YAxis type="category" dataKey="lane" {...AXIS} width={96} />
              <Tooltip
                cursor={{ fill: 'var(--c-hover)' }}
                content={({ active, payload }) => {
                  const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
                  if (!active || !r) return null
                  return (
                    <Tip
                      title={`${r.lane}: ${(r.first + r.second + r.rest).toFixed(1)} min`}
                      rows={[
                        { label: r.lane.startsWith('GLM') ? 'waiting for the first token' : 'reading prompts', value: `${r.first.toFixed(1)} min`, color: SERIES[1] },
                        { label: 'writing', value: `${r.second.toFixed(1)} min`, color: SERIES[2] },
                        { label: 'everything else', value: `${r.rest.toFixed(1)} min`, color: SERIES.other }
                      ]}
                    />
                  )
                }}
              />
              <Bar dataKey="first" stackId="t" fill={SERIES[1]} stroke={SURFACE} strokeWidth={2} barSize={22} isAnimationActive={false} />
              <Bar dataKey="second" stackId="t" fill={SERIES[2]} stroke={SURFACE} strokeWidth={2} barSize={22} isAnimationActive={false} />
              <Bar dataKey="rest" stackId="t" fill={SERIES.other} stroke={SURFACE} strokeWidth={2} barSize={22} radius={[0, 4, 4, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
          <Note>
            ornith&apos;s reading and writing are for the 28 requests the trace kept; its first 12 count as everything else, with the tools and CTB
            Code. GLM&apos;s are for requests 8 to 40.
          </Note>
        </div>
      }
      table={() => (
        <DataTable
          columns={['Lane', 'Reading (GLM: first token)', 'Writing', 'Everything else', 'Turn']}
          rows={rows.map((r) => [r.lane, `${r.first.toFixed(1)} min`, `${r.second.toFixed(1)} min`, `${r.rest.toFixed(1)} min`, `${(r.first + r.second + r.rest).toFixed(1)} min`])}
        />
      )}
    />
  )
}
