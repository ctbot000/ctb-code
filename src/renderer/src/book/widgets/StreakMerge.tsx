import { useState } from 'react'
import { dailyOf, joinRuns, keepNewer, nextReward, type Daily } from '../logic/streak'
import { Legend, Note, SERIES, tint } from '../kit'

// A guest's progress joins a login's. Pick the days each took the reward
// (day 7 is today) and compare the agent's rule, keep the more recent,
// with the rule that shipped (laterDaily in kids-world).

const DAYS = [1, 2, 3, 4, 5, 6, 7]
const TODAY = 7

function Row({ label, days, toggle, color }: { label: string; days: Set<number>; toggle: (d: number) => void; color: string }) {
  return (
    <div className="grid grid-cols-[4.5rem_repeat(7,2.25rem)] items-center gap-1">
      <span className="text-[12px] text-muted">{label}</span>
      {DAYS.map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => toggle(d)}
          aria-pressed={days.has(d)}
          aria-label={`${label}, day ${d}`}
          className="flex h-8 items-center justify-center rounded-md border text-[14px]"
          style={{ borderColor: days.has(d) ? color : 'var(--c-border)', background: days.has(d) ? tint(color, 25) : undefined }}
        >
          {days.has(d) ? '🎁' : ''}
        </button>
      ))}
    </div>
  )
}

function Result({ name, daily, good }: { name: string; daily: Daily; good: boolean }) {
  const next = nextReward(daily, TODAY + 1)
  return (
    <div className="flex-1 rounded-lg border px-3 py-2" style={{ borderColor: good ? 'var(--c-ok)' : 'var(--c-bad)' }}>
      <div className="text-[12px] text-muted">{name}</div>
      <div className="text-[15px] font-semibold text-ink">{daily.day ? `${daily.run} day${daily.run === 1 ? '' : 's'} in a row` : 'never taken'}</div>
      <div className="text-[12px] text-muted">{next ? `Tomorrow: ${next.coins} coins (day ${next.run} in a row)` : ''}</div>
    </div>
  )
}

export default function StreakMerge() {
  const [login, setLogin] = useState(new Set([1, 2, 3, 4, 5, 6]))
  const [guest, setGuest] = useState(new Set([7]))
  const flip = (set: Set<number>, put: (s: Set<number>) => void) => (d: number) => {
    const next = new Set(set)
    if (next.has(d)) next.delete(d)
    else next.add(d)
    put(next)
  }
  const a = dailyOf(login)
  const b = dailyOf(guest)
  const newer = keepNewer(a, b)
  const joined = joinRuns(a, b)
  const both = dailyOf([...login, ...guest])
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-[4.5rem_repeat(7,2.25rem)] gap-1 text-center text-[11px] text-faint">
        <span />
        {DAYS.map((d) => (
          <span key={d}>{d === TODAY ? 'today' : `day ${d}`}</span>
        ))}
      </div>
      <Row label="Login" days={login} toggle={flip(login, setLogin)} color={SERIES[1]} />
      <Row label="Guest" days={guest} toggle={flip(guest, setGuest)} color={SERIES[2]} />
      <Legend
        items={[
          { color: SERIES[1], label: 'Taken while logged in' },
          { color: SERIES[2], label: 'Taken as a guest, on the same device' }
        ]}
      />
      <div className="flex flex-wrap gap-3">
        <Result name="Keep the more recent (the agent's rule)" daily={newer} good={newer.run === joined.run} />
        <Result name="Join the runs (the rule that shipped)" daily={joined} good />
      </div>
      <Note>
        The player took the reward on {both.day ? `${new Set([...login, ...guest]).size} days` : 'no day'}; the days in a row up to the last one,
        counting either, are {both.run}. Click the days to try other cases: the rules agree unless the newer side&apos;s run is shorter than the
        joined one.
      </Note>
    </div>
  )
}
