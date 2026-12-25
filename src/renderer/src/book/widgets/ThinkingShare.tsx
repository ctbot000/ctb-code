import { GLM, HAIKU, ORNITH, ORNITH_2, ORNITH_3, ORNITH_4, ORNITH_4_CLAUDE_CODE, SONNET, type RunLane } from '../data'
import { thinkingTokens } from '../logic/thinking'
import { ChartOrTable, DataTable, fmt, Legend, Note, SERIES } from '../kit'

// What each scored lane wrote, in tokens: its thinking, and all the rest,
// with what came of it beside.

const LANES: ReadonlyArray<{ name: string; task: string; made: string; lane: RunLane }> = [
  { name: 'GLM-5.4', task: 'daily reward', made: 'built the feature', lane: GLM },
  { name: 'ornith-1.5:9b', task: 'daily reward', made: 'changed nothing', lane: ORNITH },
  { name: 'ornith-1.5:9b', task: 'streak stickers', made: 'changed nothing', lane: ORNITH_2 },
  { name: 'Claude Sonnet 5.5', task: 'spelling words', made: 'did the task', lane: SONNET },
  { name: 'ornith-1.5:9b', task: 'spelling words', made: 'changed nothing', lane: ORNITH_3 },
  { name: 'Claude Haiku 5.5', task: 'addition game', made: 'built the game', lane: HAIKU },
  { name: 'ornith-1.5:9b', task: 'addition game', made: 'changed nothing', lane: ORNITH_4 },
  { name: 'ornith-1.5:9b in Claude Code', task: 'addition game', made: 'changed nothing', lane: ORNITH_4_CLAUDE_CODE }
]
const rows = LANES.map((l) => {
  const all = l.lane.turn.output
  const thinking = Math.min(all, thinkingTokens(l.lane))
  return { ...l, all, thinking, share: thinking / all }
})
const most = Math.max(...rows.map((r) => r.all))
const share = (part: number) => fmt.pct(part, part > 0.99 ? 1 : 0)

export default function ThinkingShare() {
  return (
    <div className="flex flex-col gap-3">
      <ChartOrTable
        label="What each lane wrote"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'Thinking' },
              { color: SERIES[2], label: 'Text and tool calls' }
            ]}
          />
        }
        chart={
          <div className="flex flex-col gap-3">
            {rows.map((r) => (
              <div key={`${r.name} ${r.task}`} title={`${fmt.int(r.thinking)} tokens of thinking, ${fmt.int(r.all - r.thinking)} of text and tool calls`}>
                <div className="mb-1 flex flex-wrap justify-between gap-x-3 text-[12px]">
                  <span>
                    <span className="font-medium text-ink">{r.name}</span> <span className="text-muted">· {r.task}</span>
                  </span>
                  <span className="text-muted">
                    {share(r.share)} thinking, and {r.made}
                  </span>
                </div>
                <div className="flex h-5 gap-[2px]" style={{ width: `${(r.all / most) * 100}%` }}>
                  <div className="rounded-l-[4px]" style={{ flexGrow: r.thinking, flexBasis: 0, background: SERIES[1] }} />
                  <div className="min-w-[3px] rounded-r-[4px]" style={{ flexGrow: r.all - r.thinking, flexBasis: 0, background: SERIES[2] }} />
                </div>
              </div>
            ))}
          </div>
        }
        table={() => (
          <DataTable
            columns={['Lane', 'Task', 'Written', 'Thinking', 'Share', 'What it made']}
            rows={rows.map((r) => [r.name, r.task, fmt.int(r.all), fmt.int(r.thinking), share(r.share), r.made])}
          />
        )}
      />
      <Note>
        The longest bar is {fmt.int(most)} tokens. GLM&apos;s, Sonnet&apos;s and Haiku&apos;s thinking is as their servers counted it. Ollama gives one count
        for the whole answer, so ornith&apos;s is shared out by characters.
      </Note>
    </div>
  )
}
