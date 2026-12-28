import { ArrowDownUp, ArrowLeft, ArrowRight } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { HAIKU_5, ORNITH_5, SONNET, type RunLane } from '../data'
import { doneBy, exchanges, type Act, type Exchange } from '../logic/turn'
import { Button, Controls, fmt, Note, Segmented, SERIES, Slider, Stat, Stats, tint } from '../kit'

// A whole turn of a run, one exchange at a time: who sends what to whom. The
// model only ever gets text and gives text; the agent does the rest.

const TURNS = {
  sonnet: { title: 'Sonnet 5.5', agent: 'Claude Code', lane: SONNET, task: 'The Study Desk’s Spelling workbook has only 40 words. Give it 200 more. …' },
  haiku: { title: 'Haiku 5.5', agent: 'Claude Code', lane: HAIKU_5, task: 'Add a speed game for addition.' },
  ornith: { title: 'ornith-1.5:9b', agent: 'CTB Code’s loop', lane: ORNITH_5, task: 'Add a speed game for addition.' }
} satisfies Record<string, { title: string; agent: string; lane: RunLane; task: string }>
type Key = keyof typeof TURNS

const AGENT = SERIES[1]
const MODEL = SERIES[2]

export default function WhoDoesWhat() {
  const [key, setKey] = useState<Key>('sonnet')
  const [at, setAt] = useState(0)
  const turn = TURNS[key]
  const all = useMemo(() => exchanges(turn.lane), [turn])
  const now = all[at]!
  const done = doneBy(all, at)
  const last = at === all.length - 1
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented
          label="Turn"
          options={(Object.keys(TURNS) as Key[]).map((value) => ({ value, label: TURNS[value].title }))}
          value={key}
          onChange={(next) => {
            setKey(next)
            setAt(0)
          }}
        />
        <Slider label="Step of the turn" value={at + 1} min={1} max={all.length} onChange={(n) => setAt(n - 1)} format={(n) => `${n} of ${all.length}`} className="w-52" />
        <Button primary={!last} onClick={() => setAt(last ? 0 : at + 1)}>
          {last ? 'Start over' : 'Next'}
        </Button>
      </Controls>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(28px,1fr)_minmax(0,3fr)_minmax(28px,1fr)_minmax(0,3fr)] items-center gap-y-1 text-center">
        <Box on={now.act === 'ask' || now.act === 'tell'} title="You" />
        <Arrow acts={['ask', 'tell']} now={now.act} />
        <Box on color={AGENT} title="The agent" says={turn.agent} />
        <Arrow acts={['send', 'answer']} now={now.act} />
        <Box on={now.act === 'send' || now.act === 'answer'} color={MODEL} title="The model" says={turn.title} />
        <div className="col-start-3 flex justify-center py-0.5">
          <ArrowDownUp size={18} className={now.act === 'run' ? 'text-ink' : 'text-faint opacity-40'} aria-hidden />
        </div>
        <div className="col-start-3">
          <Box on={now.act === 'run'} title="Your computer" says="files, shell, git" />
        </div>
      </div>
      <div className="min-h-28 rounded-lg border border-line bg-subtle px-3 py-2 text-[12.5px]" aria-live="polite">
        <What exchange={now} task={turn.task} />
      </div>
      <Stats>
        <Stat label="The model, so far" value={`${fmt.short(done.read)} read, ${fmt.short(done.written)} written`} hint="tokens of text, and nothing else" />
        <Stat label="The agent, so far" value={`${done.requests} sent, ${done.calls} run`} hint="requests to the model, and tool calls" />
      </Stats>
      <Note>
        Recorded turns: Sonnet&apos;s on 24 December, the other two on 28 December. The tokens read count every request in full, since each sends the whole conversation again.
      </Note>
    </div>
  )
}

function Box({ title, says, on, color = SERIES.other }: { title: string; says?: string; on: boolean; color?: string }) {
  return (
    <div className="rounded-lg border px-1.5 py-2" style={{ borderColor: on ? color : 'var(--c-border)', background: on ? tint(color, 16) : undefined }}>
      <div className="text-[12.5px] font-medium text-ink">{title}</div>
      {says && <div className="text-[11.5px] text-muted">{says}</div>}
    </div>
  )
}

/** Between two boxes: to the right for the first of `acts`, back for the second. */
function Arrow({ acts, now }: { acts: [Act, Act]; now: Act }) {
  const Icon = now === acts[1] ? ArrowLeft : ArrowRight
  return (
    <div className="flex justify-center">
      <Icon size={18} className={acts.includes(now) ? 'text-ink' : 'text-faint opacity-40'} aria-hidden />
    </div>
  )
}

function What({ exchange: { act, request }, task }: { exchange: Exchange; task: string }) {
  const says = (title: string, text: ReactNode) => (
    <>
      <div className="mb-1 font-medium text-ink">{title}</div>
      <div className="text-ink">{text}</div>
    </>
  )
  const calls = (
    <ul className="m-0 mt-1 list-none p-0 font-mono text-[11.5px] break-words text-muted">
      {request.tools.map((tool, i) => (
        <li key={i}>
          <span className="text-ink">{tool.name}</span> {tool.label}
        </li>
      ))}
    </ul>
  )
  switch (act) {
    case 'ask':
      return says('You ask the agent', <>“{task}” The model knows nothing of it yet.</>)
    case 'send':
      return says(
        `The agent sends request ${request.n}`,
        <>
          {fmt.int(request.prompt ?? 0)} tokens of text: its instructions, the list of tools, and {request.n === 1 ? 'your message' : 'the whole conversation so far'}.
        </>
      )
    case 'answer':
      return says(
        `The model answers with ${fmt.int(request.output ?? 0)} tokens`,
        request.tools.length ? (
          <>
            Text again, and in it the wish for {request.tools.length === 1 ? 'a tool call' : `${request.tools.length} tool calls`}. Nothing has happened yet.
            {calls}
          </>
        ) : (
          'It asks for no tool this time. That ends the loop.'
        )
      )
    case 'run':
      return says(
        `The agent runs ${request.tools.length === 1 ? 'the call' : `the ${request.tools.length} calls`}`,
        <>
          {fmt.int(request.tools.reduce((sum, tool) => sum + tool.chars, 0))} characters come back. They go to the model with the next request.
          {calls}
        </>
      )
    case 'tell':
      return says('The agent shows you the answer', 'And it waits. The conversation is in its hands: the model has kept nothing of it.')
  }
}
