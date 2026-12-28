import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { PROTOCOL, type ProtocolMessage } from '../data'
import { jsonLines } from '../logic/json-lines'
import { purpose, roundsOf } from '../logic/protocol'
import { Controls, fmt, Legend, Note, Segmented, SERIES, Slider, Stat, Stats, tint } from '../kit'

// Every message between Claude Code and the SDK in one recorded turn, a round
// at a time. A message that is picked shows what it is for, and what was in it.

const FROM = {
  sdk: { color: SERIES[1], label: 'To Claude Code', Icon: ArrowRight },
  claude: { color: SERIES[2], label: 'From Claude Code', Icon: ArrowLeft }
}
type View = 'start' | 'round' | 'end'

/** The one to show first: the tool that the round was about, where there is one. */
const telling = (messages: readonly ProtocolMessage[]) => Math.max(0, messages.findIndex(({ type }) => type === 'control_request / hook_callback'))

export default function ClaudeCodeProtocol() {
  const { start, rounds, end } = useMemo(() => roundsOf(PROTOCOL.messages), [])
  const [view, setView] = useState<View>('round')
  const [n, setN] = useState(1)
  const [picked, setPicked] = useState(() => telling(rounds[0]!))
  const shown = view === 'start' ? start : view === 'end' ? end : rounds[n - 1]!
  const message = shown[Math.min(picked, shown.length - 1)]!
  const count = (of: readonly ProtocolMessage[]) => of.reduce((sum, m) => sum + m.count, 0)
  const show = (next: View, round = n) => {
    setView(next)
    setN(round)
    setPicked(next === 'round' ? telling(rounds[round - 1]!) : 0)
  }
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented
          label="Part of the turn"
          options={[
            { value: 'start', label: 'The start' },
            { value: 'round', label: 'A round' },
            { value: 'end', label: 'The end' }
          ]}
          value={view}
          onChange={(next) => show(next)}
        />
        <Slider label="Round" value={n} min={1} max={rounds.length} onChange={(round) => show('round', round)} format={(v) => `${v} of ${rounds.length}`} className="w-52" />
      </Controls>
      <Legend items={Object.values(FROM)} />
      <div className="grid gap-3 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
          {shown.map((m, i) => {
            const { color, label, Icon } = FROM[m.from]
            return (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => setPicked(i)}
                  aria-pressed={m === message}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-hover"
                  style={m === message ? { background: tint(color, 16), boxShadow: `inset 3px 0 0 ${color}` } : undefined}
                >
                  <Icon size={14} className="shrink-0" style={{ color }} aria-label={label} />
                  <span className="min-w-0 flex-1 font-mono text-[11.5px] break-words text-ink">
                    {m.type}
                    {m.count > 1 && <span className="text-muted"> × {m.count}</span>}
                  </span>
                  <span className="shrink-0 text-[11.5px] text-muted tabular-nums">{(m.at / 1000).toFixed(2)} s</span>
                </button>
              </li>
            )
          })}
        </ol>
        <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-subtle p-2.5" aria-live="polite">
          <div className="text-[12.5px] text-ink">{purpose(message)}</div>
          <div className="max-h-72 overflow-auto font-mono text-[11px] leading-[1.6] text-ink">
            {jsonLines(message.data, 52).map((line, i) => (
              <div key={i} className="break-words whitespace-pre-wrap" style={{ paddingLeft: `${line.depth * 1.1 + 1.1}em`, textIndent: '-1.1em' }}>
                {line.text}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Stats>
        <Stat label="Messages in the turn" value={fmt.int(count(PROTOCOL.messages))} hint={`${count(PROTOCOL.messages.filter((m) => m.type.endsWith('thinking_tokens')))} only count thinking`} />
        <Stat label="To Claude Code" value={count(PROTOCOL.messages.filter((m) => m.from === 'sdk'))} hint={`${rounds.filter((r) => r.some((m) => m.type.endsWith('hook_callback'))).length} answer the hook`} />
        <Stat label="Requests to the model" value={rounds.length} hint="none of them to be seen" />
      </Stats>
      <Note>
        Haiku&apos;s turn of 28 December, with Claude Code {PROTOCOL.version}. The time is from the first message. The lane ran in “Bypass permissions”, so it was never asked with can_use_tool. Only the fields that
        say what a message is for are here, with long texts cut. The stream events are counted in the Trace tab, and not kept.
      </Note>
    </div>
  )
}
