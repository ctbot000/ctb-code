import { useState } from 'react'
import { ENTRIES, grouped, MEASURES, pointsFor, type Entry, type Harness, type Measure } from '../logic/compare'
import { ChartOrTable, Controls, DataTable, fmt, Legend, Note, Segmented, SERIES } from '../kit'

// One task, three models and two harnesses. In a group of lanes with the same
// model, what differs is the harness, and the other way round.

const HARNESS: Record<Harness, { color: string; label: string }> = {
  loop: { color: SERIES[1], label: 'CTB Code’s loop' },
  claudeCode: { color: SERIES[2], label: 'Claude Code' }
}
const show = (measure: Measure, value: number) => (measure === 'time' ? fmt.minutes(value) : fmt.short(value))
const scores = (entry: Entry) => `model ${pointsFor(entry).model ?? 'not scored'}, harness ${pointsFor(entry).harness}`

export default function ModelOrHarness() {
  const [same, setSame] = useState<'model' | 'harness'>('model')
  const [measure, setMeasure] = useState<Measure>('time')
  const { of } = MEASURES[measure]
  const most = Math.max(...ENTRIES.map(({ lane }) => of(lane)))
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented
          label="What the lanes of a group have in common"
          options={[
            { value: 'model', label: 'Same model' },
            { value: 'harness', label: 'Same harness' }
          ]}
          value={same}
          onChange={setSame}
        />
        <Segmented label="Measure" options={(Object.keys(MEASURES) as Measure[]).map((value) => ({ value, label: MEASURES[value].label }))} value={measure} onChange={setMeasure} />
      </Controls>
      <ChartOrTable
        label="The five lanes"
        legend={<Legend items={Object.values(HARNESS)} />}
        chart={
          <div className="flex flex-col gap-4">
            {grouped(same).map((group) => (
              <div key={group.same}>
                <div className="mb-1 text-[12.5px] font-medium text-ink">{same === 'model' ? group.same : HARNESS[group.same as Harness].label}</div>
                <div className="flex flex-col gap-2 border-l border-line pl-3">
                  {group.entries.map((entry) => {
                    const value = of(entry.lane)
                    return (
                      <div key={entry.name}>
                        <div className="flex items-center gap-2 text-[12px]">
                          <span className="w-28 shrink-0 text-ink">{same === 'model' ? HARNESS[entry.harness].label : entry.model}</span>
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="h-3.5 shrink-0 rounded-r-[4px]" style={{ width: `max(2px, (100% - 72px) * ${value / most})`, background: HARNESS[entry.harness].color }} />
                            <span className="whitespace-nowrap text-ink tabular-nums">{show(measure, value)}</span>
                          </span>
                        </div>
                        <div className="text-[12px] text-muted">
                          {entry.came} ({scores(entry)})
                        </div>
                      </div>
                    )
                  })}
                  {same === 'model' && group.entries.length === 1 && <div className="text-[12px] text-faint">Not run on CTB Code&apos;s loop, so its harness cannot be told from its model.</div>}
                </div>
              </div>
            ))}
          </div>
        }
        table={() => (
          <DataTable
            columns={['Lane', ...Object.values(MEASURES).map(({ label }) => label), 'Model', 'Harness']}
            rows={ENTRIES.map((entry) => [entry.name, ...(Object.keys(MEASURES) as Measure[]).map((m) => show(m, MEASURES[m].of(entry.lane))), pointsFor(entry).model ?? '–', pointsFor(entry).harness])}
          />
        )}
      />
      <Note>
        “Add a speed game for addition.”, on 28 December. The points are out of 100, from the scorecard. Less is not always better: the lane with the fewest requests is the one whose server gave up.
      </Note>
    </div>
  )
}
