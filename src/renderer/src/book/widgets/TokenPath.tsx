import { useMemo, useState } from 'react'
import { GLM, HAIKU_5, ORNITH_5, QWEN_5 } from '../data'
import { FLUSH_MS, messagesOf, writingSpeed } from '../logic/batches'
import { Button, Controls, Legend, Note, SERIES, Slider, Stat, Stats, tint } from '../kit'

// One second of an answer on its way from the main process to the page: the
// tokens as they arrive, and the messages that carry them over. The merging
// is CTB Code's own; the tokens come evenly here, at a speed to choose.

const PIECES = ORNITH_5.stream!.chunks.map(({ text }) => text)
const SECOND = 1000
const FASTEST = 400
const SPEEDS = [
  { name: 'ornith', speed: writingSpeed(ORNITH_5) },
  { name: 'Qwen', speed: writingSpeed(QWEN_5) },
  { name: 'GLM', speed: writingSpeed(GLM) },
  { name: 'Haiku', speed: writingSpeed(HAIKU_5) }
].map(({ name, speed }) => ({ name, speed: Math.round(speed) }))

const TOKEN = SERIES[2]
const MESSAGE = SERIES[1]

export default function TokenPath() {
  const [speed, setSpeed] = useState(SPEEDS.at(-1)!.speed)
  const [merged, setMerged] = useState(true)
  const [picked, setPicked] = useState(0)
  const tokens = useMemo(() => Array.from({ length: speed }, (_, i) => PIECES[i % PIECES.length]!), [speed])
  const messages = useMemo(() => messagesOf(tokens, speed, merged ? FLUSH_MS : 0), [tokens, speed, merged])
  const message = messages[Math.min(picked, messages.length - 1)]!
  const left = (ms: number) => `${(ms / (SECOND + FLUSH_MS)) * 100}%`
  const event = message.events[0]!
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Slider label="Tokens a second" value={speed} min={2} max={FASTEST} onChange={setSpeed} className="w-56" />
        <div className="flex flex-wrap gap-1.5">
          {SPEEDS.map(({ name, speed: its }) => (
            <Button key={name} onClick={() => setSpeed(its)} title={`${its} tokens a second`}>
              {name}, {its}
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 pb-1 text-[12.5px] text-ink">
          <input type="checkbox" checked={merged} onChange={(change) => setMerged(change.target.checked)} className="accent-[var(--c-accent)]" />
          wait {FLUSH_MS} ms and merge
        </label>
      </Controls>
      <Stats>
        <Stat label="Tokens" value={tokens.length} hint="in this second" />
        <Stat label="Messages to the page" value={messages.length} hint="and as many times it draws" />
        <Stat label="Tokens in a message" value={(tokens.length / messages.length).toFixed(1)} hint="on average" />
      </Stats>
      <Legend
        items={[
          { color: TOKEN, label: 'A token arrives' },
          { color: MESSAGE, label: merged ? 'A message waits, then goes' : 'A message goes' }
        ]}
      />
      <div>
        <div className="relative h-6" aria-hidden>
          {tokens.map((_, i) => (
            <span
              key={i}
              className="absolute inset-y-0 w-px"
              style={{ left: left((i * SECOND) / speed), background: TOKEN, opacity: i >= message.first && i <= message.last ? 1 : 0.55, width: i >= message.first && i <= message.last ? 2 : 1 }}
            />
          ))}
        </div>
        <div className="relative mt-1 h-7">
          {messages.map((m, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setPicked(i)}
              aria-label={`Message ${i + 1}: ${m.last - m.first + 1} tokens`}
              aria-pressed={m === message}
              className="absolute inset-y-0 min-w-[2px] rounded-r-[3px] border-r-2"
              style={{
                left: left((m.first * SECOND) / speed),
                width: merged ? `calc(${left(FLUSH_MS)} - 1px)` : 3,
                borderColor: MESSAGE,
                background: tint(MESSAGE, m === message ? 60 : 22)
              }}
            />
          ))}
        </div>
        <div className="relative mt-1 h-4 text-[11px] text-muted tabular-nums">
          <span className="absolute left-0">0</span>
          <span className="absolute -translate-x-1/2" style={{ left: left(SECOND / 2) }}>
            half a second
          </span>
          <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: left(SECOND) }}>
            1 s
          </span>
        </div>
      </div>
      <div className="min-h-24 rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]" aria-live="polite">
        <div className="mb-1 font-medium text-ink">
          Message {messages.indexOf(message) + 1}: {message.last - message.first + 1 === 1 ? 'one token' : `${message.last - message.first + 1} tokens in one event`}
        </div>
        <div className="font-mono text-[11.5px] break-words whitespace-pre-wrap text-ink">
          {JSON.stringify({ ...(event.from ? { from: event.from } : {}), seq: event.seq, body: event.body })}
        </div>
      </div>
      <Note>
        Simulated: in truth tokens do not come this evenly. The speeds on the buttons are from the runs, each the median of the longer answers; Haiku&apos;s has the wait for the first token in it. Pick a message to see
        it. Its numbers, <code>from</code> and <code>seq</code>, tell the page whether it has missed any. The text is the end of ornith&apos;s turn of 28 December.
      </Note>
    </div>
  )
}
