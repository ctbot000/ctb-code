import { Pause, Play, RotateCcw, StepForward } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { GLM, ORNITH, type RunLane } from '../data'
import { Button, Controls, Legend, Note, SERIES, Segmented, showToken, tint } from '../kit'

// Each lane's last answer of the run, replayed chunk by chunk as it
// streamed in: thinking, words and the tool call, one piece at a time.

const KIND = {
  thinking: { color: SERIES.other, label: 'Thinking' },
  text: { color: SERIES[1], label: 'Words' },
  call: { color: SERIES[3], label: 'Tool call' }
} as const

/** Tokens a second the lane wrote, over the whole run. */
function writeRate(lane: RunLane): number {
  let tokens = 0
  let ms = 0
  for (const r of lane.requests) {
    if (r.output == null) continue
    const writing = r.writeMs ?? (r.ms != null && r.firstByteMs != null ? r.ms - r.firstByteMs : null)
    if (writing == null || writing <= 0) continue
    tokens += r.output
    ms += writing
  }
  return ms ? tokens / (ms / 1000) : 10
}

export default function TokenStream() {
  const [which, setWhich] = useState<'glm' | 'ornith'>('glm')
  const lane = which === 'glm' ? GLM : ORNITH
  const chunks = lane.stream?.chunks ?? []
  const rate = useMemo(() => writeRate(lane), [lane])
  const [shown, setShown] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    setShown(0)
    setPlaying(false)
  }, [which])

  useEffect(() => {
    if (!playing) return
    if (shown >= chunks.length) {
      setPlaying(false)
      return
    }
    const timer = setTimeout(() => setShown((n) => n + 1), 1000 / rate)
    return () => clearTimeout(timer)
  }, [playing, shown, chunks.length, rate])

  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented
          label="Lane"
          options={[
            { value: 'glm', label: 'GLM-5.4' },
            { value: 'ornith', label: 'ornith-1.5:9b' }
          ]}
          value={which}
          onChange={setWhich}
        />
        <div className="flex gap-2">
          <Button primary onClick={() => (shown >= chunks.length ? (setShown(0), setPlaying(true)) : setPlaying(!playing))}>
            {playing ? <Pause size={13} /> : <Play size={13} />}
            {playing ? 'Pause' : 'Play'}
          </Button>
          <Button onClick={() => setShown((n) => Math.min(n + 1, chunks.length))} disabled={playing || shown >= chunks.length} title="One chunk">
            <StepForward size={13} />
            Step
          </Button>
          <Button onClick={() => (setShown(0), setPlaying(false))} title="Start over">
            <RotateCcw size={13} />
          </Button>
        </div>
        <Legend items={Object.values(KIND).map((k) => ({ color: k.color, label: k.label }))} />
      </Controls>
      <div className="min-h-28 rounded-lg border border-line bg-subtle p-2.5 font-mono text-[12px] leading-[1.9]" aria-live="polite">
        {chunks.slice(0, shown).map((chunk, i) => (
          <span
            key={i}
            className="mr-[3px] rounded-[4px] px-[3px] py-[1px] whitespace-pre-wrap text-ink"
            style={{ background: tint(KIND[chunk.kind].color, 22), boxShadow: `inset 0 -2px 0 ${KIND[chunk.kind].color}` }}
            title={`Chunk ${i + 1}: ${KIND[chunk.kind].label.toLowerCase()}`}
          >
            {showToken(chunk.text)}
          </span>
        ))}
        {shown < chunks.length && <span className="animate-pulse text-faint">▍</span>}
      </div>
      <Note>
        Chunk {shown} of {chunks.length}, from request {lane.stream?.step} of the run. Played at {rate.toFixed(1)} chunks a second, the
        lane's average writing speed over the run: the stream kept the order of the chunks, not their times.
      </Note>
    </div>
  )
}
