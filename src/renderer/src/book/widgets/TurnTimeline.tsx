import { useState } from 'react'
import { GLM, ORNITH, type RunLane } from '../data'
import { kindOf, type Kind } from '../logic/reminders'
import { fmt, Legend, Note, SERIES, Segmented } from '../kit'

// Both lanes' 40 requests, each as wide as it took, colored by what its
// tool calls did. Hover a request for its calls.

const KINDS: Record<Kind, { color: string; label: string }> = {
  read: { color: SERIES[1], label: 'Read or searched' },
  run: { color: SERIES[2], label: 'Ran a command' },
  change: { color: SERIES[3], label: 'Changed a file' },
  other: { color: SERIES.other, label: 'Other, or no call' }
}

const LANES: Array<{ name: string; lane: RunLane }> = [
  { name: 'GLM-5.4', lane: GLM },
  { name: 'ornith-1.5:9b', lane: ORNITH }
]

export default function TurnTimeline() {
  const [scale, setScale] = useState<'own' | 'same'>('own')
  const [hover, setHover] = useState<{ lane: string; n: number } | null>(null)
  const longest = Math.max(...LANES.map(({ lane }) => lane.requests.reduce((s, r) => s + (r.ms ?? 0), 0)))
  const shown = hover && LANES.find((l) => l.name === hover.lane)?.lane.requests[hover.n - 1]
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Time scale"
        options={[
          { value: 'own', label: 'Each turn its own width' },
          { value: 'same', label: 'Same scale' }
        ]}
        value={scale}
        onChange={setScale}
      />
      <div className="flex flex-col gap-2.5">
        {LANES.map(({ name, lane }) => {
          const total = lane.requests.reduce((s, r) => s + (r.ms ?? 0), 0)
          return (
            <div key={name}>
              <div className="mb-1 flex justify-between text-[12px]">
                <span className="font-medium text-ink">{name}</span>
                <span className="text-muted">
                  {lane.requests.length} requests, {fmt.minutes(total)} of model time
                </span>
              </div>
              <div className="flex h-7 gap-[2px]" style={{ width: scale === 'same' ? `${(total / longest) * 100}%` : '100%' }}>
                {lane.requests.map((r) => {
                  const kind = kindOf(r.tools)
                  const on = hover?.lane === name && hover.n === r.n
                  return (
                    <div
                      key={r.n}
                      onMouseEnter={() => setHover({ lane: name, n: r.n })}
                      onMouseLeave={() => setHover(null)}
                      className="min-w-[2px] first:rounded-l-[4px] last:rounded-r-[4px]"
                      style={{ flexGrow: r.ms ?? 1, flexBasis: 0, background: KINDS[kind].color, opacity: hover && !on ? 0.55 : 1, outline: on ? '2px solid var(--c-text)' : undefined }}
                      aria-label={`Request ${r.n}: ${KINDS[kind].label.toLowerCase()}`}
                    />
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <Legend items={(Object.keys(KINDS) as Kind[]).map((k) => ({ color: KINDS[k].color, label: KINDS[k].label }))} />
      <div className="min-h-16 rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]">
        {shown ? (
          <>
            <div className="mb-1 font-medium text-ink">
              {hover!.lane}, request {shown.n} · {fmt.seconds(shown.ms ?? 0)}
              {shown.prompt != null && <span className="font-normal text-muted"> · prompt {fmt.int(shown.prompt)} tokens</span>}
            </div>
            {shown.tools.length ? (
              shown.tools.map((t, i) => (
                <div key={i} className="truncate font-mono text-[11.5px] text-ink">
                  {t.name} <span className="text-muted">{t.label}</span>
                </div>
              ))
            ) : (
              <div className="text-muted">No tool call: an answer in words.</div>
            )}
          </>
        ) : (
          <span className="text-faint">Hover a request to see its calls.</span>
        )}
      </div>
      <Note>Widths are each request&apos;s own time with the model, from sending it to the end of its answer; tool runs fall between them.</Note>
    </div>
  )
}
