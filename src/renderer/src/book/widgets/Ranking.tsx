import { ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { left, pointsOf, ranked, standings, staysAhead, type Placed, type Standing } from '../logic/ranking'
import { RUNS, type HarnessFault, type ModelFault, type ScoredRun } from '../logic/scores'
import { ChartOrTable, DataTable, fmt, Legend, SERIES } from '../kit'

// The lanes of the scored runs by their score: one run with what each lane lost
// points for, or every model in its harness over many runs, with its races.

const AGAIN = 'Speed game for addition'
const SEVERAL: Record<string, { label: string; runs: readonly ScoredRun[] }> = {
  again: { label: `${AGAIN}: all ${RUNS.filter(({ task }) => task === AGAIN).length} runs`, runs: RUNS.filter(({ task }) => task === AGAIN) },
  all: { label: `All ${RUNS.length} runs, whatever the task`, runs: RUNS }
}
const points = (n: number | null) => (n === null ? '–' : Number.isInteger(n) ? n : n.toFixed(1))
const time = (ms: number | null) => (ms === null ? '–' : fmt.minutes(ms))
const cost = (usd: number) => (usd ? `$${usd.toFixed(2)}` : 'free')

export default function Ranking() {
  const [shown, setShown] = useState('again')
  const [open, setOpen] = useState<string | null>(null)
  const show = (run: string, lane: string | null = null) => {
    setShown(run)
    setOpen(lane)
  }
  const several = SEVERAL[shown]
  const run = RUNS.find(({ date }) => date === shown)
  const toggle = (name: string) => () => setOpen(open === name ? null : name)
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
        Ranking of
        <select value={shown} onChange={(event) => show(event.target.value)} className="min-w-0 rounded-md border border-line bg-panel px-2 py-1 text-[12.5px] text-ink">
          {Object.entries(SEVERAL).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
          {RUNS.map(({ date, task }) => (
            <option key={date} value={date}>
              {date} · {task}
            </option>
          ))}
        </select>
      </label>
      <ChartOrTable
        label="The ranking"
        legend={
          <Legend
            items={[
              { color: SERIES[1], label: 'The model’s points, counted twice' },
              { color: SERIES[2], label: 'The harness’s, counted once' }
            ]}
          />
        }
        chart={
          <div className="flex flex-col gap-1">
            {several && standings(several.runs).map((s) => <StandingRow key={nameOf(s)} standing={s} open={open === nameOf(s)} toggle={toggle(nameOf(s))} show={show} />)}
            {run && <RunRows run={run} open={open} toggle={toggle} />}
          </div>
        }
        table={() => (several ? <StandingsTable runs={several.runs} /> : run && <RunTable run={run} />)}
      />
    </div>
  )
}

const nameOf = ({ model, harness }: Standing) => `${model} in ${harness === 'Claude Code' ? 'Claude Code’s harness' : harness}`

function StandingRow({ standing, open, toggle, show }: { standing: Standing; open: boolean; toggle: () => void; show: (run: string, lane: string) => void }) {
  const { place, work, carried, score, races, usable } = standing
  const all = races.map((race) => race.score!)
  return (
    <Row
      place={place}
      name={nameOf(standing)}
      model={work}
      harness={carried}
      score={score}
      meta={
        races.length === 1
          ? 'One race, which is too few for a place'
          : `${races.length} races, something to use in ${usable || 'none'}, scores from ${Math.min(...all).toFixed(1)} to ${Math.max(...all).toFixed(1)}`
      }
      open={open}
      toggle={toggle}
    >
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {races.map((race) => (
          <li key={race.run.date + race.lane.name} className="m-0">
            <button type="button" onClick={() => show(race.run.date, race.lane.name)} className="flex w-full flex-wrap gap-x-3 rounded px-1 py-0.5 text-left hover:bg-hover">
              <span className="w-10 shrink-0 text-right font-medium text-ink tabular-nums">{race.score!.toFixed(1)}</span>
              <span className="text-ink">{race.run.date}</span>
              <span>
                {race.run.task}: model {points(race.model)}, harness {points(race.harness)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Row>
  )
}

function RunRows({ run, open, toggle }: { run: ScoredRun; open: string | null; toggle: (name: string) => () => void }) {
  const lanes = ranked(run)
  const placed = lanes.filter(({ place }) => place !== null)
  const rest = lanes.filter(({ place }) => place === null)
  return (
    <>
      {placed.map(({ lane, model, harness, score, place }, i) => (
        <Row
          key={lane.name}
          place={place!}
          name={lane.name}
          model={model ?? 0}
          harness={harness!}
          score={score!}
          meta={[`Model ${points(model)}, harness ${points(harness)}`, lane.ms !== null && time(lane.ms), lane.ms !== null && cost(lane.usd), closeCall(placed, i)].filter(Boolean).join(' · ')}
          open={open === lane.name}
          toggle={toggle(lane.name)}
        >
          <div className="@container">
            <div className="grid gap-x-6 gap-y-3 @md:grid-cols-2">
              <Account of="Model" faults={lane.work} />
              <Account of="Harness" faults={lane.carried} />
            </div>
          </div>
        </Row>
      ))}
      {rest.length > 0 && (
        <div className="mt-1 pl-7 text-[12px] text-muted">
          No place: {rest.map(({ lane }) => lane.name).join(', and ')}. The model never saw the task, and the harness could do nothing about it.
        </div>
      )}
    </>
  )
}

/** What to say of a place that another judge might have given to the next lane. */
function closeCall(placed: Placed[], i: number): string | false {
  const [lane, next] = [placed[i]!, placed[i + 1]]
  if (!next) return false
  if (lane.score === next.score) return 'the same score as the next'
  const ahead = staysAhead(lane.lane, next.lane)
  return ahead < 0.9 && `close: stays ahead of the next in ${Math.round(ahead * 100)} of 100 judgments`
}

function Row({ place, name, model, harness, score, meta, open, toggle, children }: { place: number | null; name: string; model: number; harness: number; score: number; meta: string; open: boolean; toggle: () => void; children: ReactNode }) {
  return (
    <div className="text-[12px]">
      <button type="button" aria-expanded={open} onClick={toggle} className="flex w-full items-start gap-2 rounded-lg px-1 py-1 text-left hover:bg-hover">
        <span className="w-4 shrink-0 text-right text-[12.5px] font-semibold text-ink tabular-nums">{place ?? '–'}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[12.5px] font-medium text-ink">{name}</span>
          <span className="flex items-center">
            <Segment points={(model * 2) / 3} color={SERIES[1]} last={!harness} />
            {model > 0 && harness > 0 && <span className="w-0.5 shrink-0" />}
            <Segment points={harness / 3} color={SERIES[2]} last />
            <span className={`font-medium text-ink tabular-nums ${score ? 'ml-2' : ''}`}>{score.toFixed(1)}</span>
          </span>
          <span className="text-muted">{meta}</span>
        </span>
        <ChevronRight size={14} className={`mt-0.5 shrink-0 text-faint transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && <div className="mt-1 mb-2 ml-7 border-l border-line pl-3 text-muted">{children}</div>}
    </div>
  )
}

/** One part of a bar, rounded where the bar ends. */
function Segment({ points, color, last }: { points: number; color: string; last: boolean }) {
  return points > 0 && <span className={`h-3.5 shrink-0 ${last ? 'rounded-r-[4px]' : ''}`} style={{ width: `calc((100% - 56px) * ${points / 100})`, background: color }} />
}

function Account({ of, faults }: { of: string; faults: ReadonlyArray<ModelFault | HarnessFault> | null }) {
  return (
    <div>
      <div className="mb-1 font-medium text-ink">{faults ? `${of}: ${left(faults)} of 100` : `${of}: no points, since it never got to show anything`}</div>
      {faults?.length === 0 && 'Nothing got in its way.'}
      {faults?.map((fault) => (
        <div key={fault[1]} className="flex gap-2 py-0.5">
          <span className="w-8 shrink-0 text-right font-medium text-ink tabular-nums">−{pointsOf(fault)}</span>
          <span className="min-w-0 break-keep">
            <span className="text-ink">{fault[1]}</span> <span className="text-faint">({fault[0]})</span>
          </span>
        </div>
      ))}
    </div>
  )
}

function RunTable({ run }: { run: ScoredRun }) {
  return (
    <DataTable
      columns={['Lane', 'Model', 'Harness', 'Score', 'Time', 'Cost']}
      rows={ranked(run).map(({ lane, model, harness, score, place }) => [place ? `${place}. ${lane.name}` : lane.name, points(model), points(harness), score?.toFixed(1) ?? '–', time(lane.ms), cost(lane.usd)])}
    />
  )
}

function StandingsTable({ runs }: { runs: readonly ScoredRun[] }) {
  return (
    <DataTable
      columns={['Model in its harness', 'Races', 'Something to use', 'Model', 'Harness', 'Score', 'Lowest', 'Highest']}
      rows={standings(runs).map((s) => {
        const all = s.races.map((race) => race.score!)
        return [s.place ? `${s.place}. ${nameOf(s)}` : nameOf(s), s.races.length, s.usable, s.work.toFixed(1), s.carried.toFixed(1), s.score.toFixed(1), Math.min(...all).toFixed(1), Math.max(...all).toFixed(1)]
      })}
    />
  )
}
