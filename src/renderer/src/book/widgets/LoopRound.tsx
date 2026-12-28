import { useMemo, useState, type ReactNode } from 'react'
import { ORNITH_5, QWEN_5, TOOLS, type RunLane, type RunRequest } from '../data'
import { toolMs, whoseTime } from '../logic/turn'
import { Controls, fmt, Legend, Note, Segmented, SERIES, Slider, Stat, Stats } from '../kit'

// One round of CTB Code's loop, as a run recorded it: what each of the seven
// steps did for one request, and how long the ones that take time took.

const LANES = {
  ornith: { title: 'ornith-1.5:9b', lane: ORNITH_5 },
  qwen: { title: 'Qwen4-35B-A3B', lane: QWEN_5 }
} satisfies Record<string, { title: string; lane: RunLane }>
type Key = keyof typeof LANES

const MODEL = SERIES[2]
const TOOL = SERIES[1]

export default function LoopRound() {
  const [key, setKey] = useState<Key>('ornith')
  const [n, setN] = useState(1)
  const { lane } = LANES[key]
  const request = lane.requests[n - 1]!
  const time = useMemo(() => whoseTime(lane), [lane])
  const share = (ms: number) => fmt.pct(ms / lane.turn.ms, ms / lane.turn.ms > 0.99 ? 1 : 2)
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented label="Lane" options={(Object.keys(LANES) as Key[]).map((value) => ({ value, label: LANES[value].title }))} value={key} onChange={setKey} />
        <Slider label="Request of the turn" value={n} min={1} max={lane.requests.length} onChange={setN} format={(v) => `${v} of ${lane.requests.length}`} className="w-60" />
      </Controls>
      <ol className="m-0 flex list-none flex-col gap-0 p-0" aria-live="polite">
        {steps(request, n === lane.requests.length).map((step, i) => (
          <li key={step.name} className="grid grid-cols-[88px_minmax(0,1fr)] items-baseline gap-x-3 border-t border-line py-1.5 first:border-t-0 sm:grid-cols-[88px_minmax(0,1fr)_200px]">
            <span className="text-[12.5px] font-medium text-ink">
              {i + 1}. {step.name}
            </span>
            <span className="min-w-0 text-[12.5px] break-words text-ink">{step.did}</span>
            <span className="col-start-2 flex items-center gap-2 text-[12px] text-muted tabular-nums sm:col-start-3">
              {step.ms != null && (
                <>
                  <span className="relative h-2.5 flex-1">
                    <span
                      className="absolute inset-y-0 left-0 rounded-r-[4px]"
                      style={{ width: `max(2px, ${(step.ms / ((request.ms ?? 0) + toolMs(request))) * 100}%)`, background: step.by === 'tool' ? TOOL : MODEL }}
                    />
                  </span>
                  <span className="w-14 text-right">{step.ms < 1000 ? `${Math.round(step.ms)} ms` : fmt.seconds(step.ms)}</span>
                </>
              )}
              {step.untimed}
            </span>
          </li>
        ))}
      </ol>
      <Legend
        items={[
          { color: MODEL, label: 'Time of the model' },
          { color: TOOL, label: 'Time of the tools' }
        ]}
      />
      <Stats>
        <Stat label="The model, all turn" value={fmt.minutes(time.model)} hint={share(time.model)} />
        <Stat label="The tools" value={fmt.seconds(time.tools)} hint={share(time.tools)} />
        <Stat label="The loop itself" value={fmt.seconds(time.loop)} hint={share(time.loop)} />
      </Stats>
      <Note>
        From the run of 28 December. The bars are on one scale, the round&apos;s own. The steps without one are the loop&apos;s, and too short to have been timed one by one: together, over all{' '}
        {lane.requests.length} rounds, they are what is left of the turn when the model and the tools are taken off.
      </Note>
    </div>
  )
}

interface Step {
  name: string
  did: ReactNode
  ms?: number
  by?: 'model' | 'tool'
  /** In place of a time, where there is none. */
  untimed?: string
}

function steps(request: RunRequest, last: boolean): Step[] {
  const { sent, tools } = request
  const first = request.firstTokenMs ?? 0
  const said = [
    request.said.thinking && 'thinking',
    request.said.text && 'words for you',
    tools.length && (tools.length === 1 ? 'a call' : `${tools.length} calls`)
  ].filter(Boolean)
  const chars = tools.reduce((sum, tool) => sum + tool.chars, 0)
  const why = new Map(tools.map((tool) => [tool.name, tool.why ?? 'not asked: it never ran']))
  return [
    {
      name: 'Compose',
      did: (
        <>
          {fmt.int(request.prompt ?? 0)} tokens: {sent!.messages} messages and the schemas of {TOOLS.length} tools
          {request.trimmedBefore > 0 && `, after ${request.trimmedBefore} old results had to go`}
        </>
      )
    },
    { name: 'Request', did: 'Sent, and then it waits: the model reads the prompt', ms: first, by: 'model' },
    { name: 'Stream', did: `${fmt.int(request.output ?? 0)} tokens arrive, one by one: ${said.join(', ')}`, ms: (request.ms ?? 0) - first, by: 'model' },
    { name: 'Parse', did: tools.length ? `The answer asks for ${tools.map((tool) => tool.name).join(', ')}` : 'No call in it, so the turn ends here' },
    { name: 'Permit', did: tools.length ? [...why].map(([name, reason]) => `${name}: ${reason}`).join('; ') : last ? '–' : 'Nothing to permit' },
    {
      name: 'Execute',
      did: tools.length ? (
        <span className="font-mono text-[11.5px]">
          {tools.map((tool, i) => (
            <span key={i} className="block break-words">
              {tool.name} <span className="text-muted">{tool.label}</span>
              {tool.error && <span className="text-bad"> (error)</span>}
            </span>
          ))}
        </span>
      ) : (
        '–'
      ),
      ...(tools.some((tool) => tool.ms != null) ? { ms: toolMs(request), by: 'tool' as const } : tools.length ? { untimed: 'failed, and not timed' } : {})
    },
    { name: 'Append', did: tools.length ? `${fmt.int(chars)} characters of results, for request ${request.n + 1}` : '–' }
  ]
}
