import { Dices } from 'lucide-react'
import { useMemo, useState } from 'react'
import { NEXT_TOKEN } from '../data'
import { draw, shape, type Settings } from '../logic/sampling'
import { Button, ChartOrTable, Controls, DataTable, fmt, Legend, Note, SERIES, Segmented, showToken, Slider } from '../kit'

// The model's real scores for the chapter's three sentences, and the
// sampler that turns them into one token. Ollama applies top_k first, then
// temperature, then top_p (mlxrunner/sample/sample.go, v0.40.22); this does
// the same over the 20 likeliest tokens Ollama returned.

const PRESETS = {
  plain: { label: 'Unshaped', settings: { temperature: 1, topK: 20, topP: 1 } },
  ollama: { label: "Ollama's defaults", settings: { temperature: 0.8, topK: 40, topP: 0.9 } },
  card: { label: "ornith's card", settings: { temperature: 0.6, topK: 20, topP: 0.95 } },
  greedy: { label: 'Greedy', settings: { temperature: 0, topK: 40, topP: 0.9 } }
} as const satisfies Record<string, { label: string; settings: Settings }>

const ROWS = 12

export default function NextToken() {
  const [sentence, setSentence] = useState(0)
  const [settings, setSettings] = useState<Settings>(PRESETS.ollama.settings)
  const [picked, setPicked] = useState<number | null>(null)
  const [counts, setCounts] = useState<number[] | null>(null)
  const scored = NEXT_TOKEN.sentences[sentence]!
  const shaped = useMemo(() => shape(scored.candidates, settings), [scored, settings])
  const kept = shaped.filter((s) => s.chance > 0).length
  const recorded = shaped.reduce((sum, s) => sum + s.base, 0)
  const preset = (Object.keys(PRESETS) as Array<keyof typeof PRESETS>).find((key) => {
    const p = PRESETS[key].settings
    return p.temperature === settings.temperature && p.topK === settings.topK && p.topP === settings.topP
  })

  const change = (next: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...next }))
    setPicked(null)
    setCounts(null)
  }
  const drawOne = () => {
    setPicked(draw(shaped))
    setCounts(null)
  }
  const drawMany = () => {
    const tally = shaped.map(() => 0)
    for (let i = 0; i < 100; i++) tally[draw(shaped)]!++
    setCounts(tally)
    setPicked(null)
  }

  const max = Math.max(...shaped.slice(0, ROWS).map((s) => Math.max(s.base, s.chance)), 0.01)
  const why = (cut: (typeof shaped)[number]['cut']) => (cut === 'top_k' ? 'cut by top_k' : cut === 'top_p' ? 'cut by top_p' : cut === 'greedy' ? 'not the top' : '')

  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Sentence"
        options={NEXT_TOKEN.sentences.map((s, i) => ({ value: String(i), label: `“…${s.prompt.split(' ').slice(-3).join(' ')}”` }))}
        value={String(sentence)}
        onChange={(v) => {
          setSentence(Number(v))
          setPicked(null)
          setCounts(null)
        }}
      />
      <div className="rounded-lg bg-subtle px-3 py-2 text-[13px] text-ink">
        {scored.prompt}
        {picked != null ? (
          <span className="rounded bg-[var(--c-accent-soft)] px-0.5 font-medium">{shaped[picked]!.token}</span>
        ) : (
          <span className="text-faint"> …</span>
        )}
      </div>
      <Controls>
        <Segmented
          label="Settings"
          options={(Object.keys(PRESETS) as Array<keyof typeof PRESETS>).map((key) => ({ value: key, label: PRESETS[key].label }))}
          value={preset ?? ('' as keyof typeof PRESETS)}
          onChange={(key) => change(PRESETS[key].settings)}
        />
      </Controls>
      <Controls>
        <Slider label="Temperature" value={settings.temperature} min={0} max={2} step={0.05} onChange={(v) => change({ temperature: v })} format={(v) => (v === 0 ? '0, greedy' : v.toFixed(2))} />
        <Slider label="top_k" value={settings.topK} min={1} max={40} onChange={(v) => change({ topK: v })} format={(v) => (v > 20 ? `${v} (20 recorded)` : String(v))} />
        <Slider label="top_p" value={settings.topP} min={0.05} max={1} step={0.01} onChange={(v) => change({ topP: v })} format={(v) => v.toFixed(2)} />
        <div className="flex gap-2">
          <Button primary onClick={drawOne}>
            <Dices size={13} />
            Draw
          </Button>
          <Button onClick={drawMany}>Draw 100</Button>
        </div>
      </Controls>
      <ChartOrTable
        label="Next-token chances"
        legend={
          <Legend
            items={[
              { color: SERIES.other, label: "The model's share" },
              { color: SERIES[1], label: 'Chance to be drawn' }
            ]}
          />
        }
        chart={
          <div className="flex flex-col gap-1" role="img" aria-label="Each candidate token's share and its chance to be drawn">
            {shaped.slice(0, ROWS).map((s, i) => (
              <div key={i} className="grid grid-cols-[6.5rem_1fr_5.5rem] items-center gap-2 text-[12px]" title={`${showToken(s.token)}: share ${fmt.pct(s.base)}, chance ${fmt.pct(s.chance)}${s.cut ? `, ${why(s.cut)}` : ''}`}>
                <span className={`truncate text-right font-mono ${i === picked ? 'font-semibold text-ink' : 'text-muted'}`}>{showToken(s.token)}</span>
                <div className="flex flex-col gap-[2px]">
                  <div className="h-[7px] rounded-r-[4px]" style={{ width: `${(s.base / max) * 100}%`, background: SERIES.other }} />
                  <div className="h-[7px] rounded-r-[4px]" style={{ width: `${(s.chance / max) * 100}%`, background: SERIES[1], outline: i === picked ? '2px solid var(--c-accent)' : undefined }} />
                </div>
                <span className="text-right tabular-nums text-ink">
                  {s.chance > 0 ? fmt.pct(s.chance) : <span className="text-faint">{why(s.cut)}</span>}
                  {counts && <span className="ml-1 text-muted">· {counts[i]}</span>}
                </span>
              </div>
            ))}
          </div>
        }
        table={() => (
          <DataTable
            columns={['Token', "Model's share", 'Chance', ...(counts ? ['In 100 draws'] : [])]}
            rows={shaped.map((s, i) => [showToken(s.token), fmt.pct(s.base), s.chance > 0 ? fmt.pct(s.chance) : why(s.cut), ...(counts ? [counts[i]] : [])])}
          />
        )}
      />
      <Note>
        {kept === 1 ? 'One token can be drawn.' : `${kept} tokens can be drawn.`} {counts && 'The number after each chance is how often 100 draws picked it. '}
        Each chance is a share of the top_k tokens only, so top_p reaches its mark sooner than it would over the whole vocabulary. Scores from
        ornith-1.5:9b on Ollama {NEXT_TOKEN.ollama}, captured {NEXT_TOKEN.captured}; the 20 likeliest tokens hold {fmt.pct(recorded)} of the
        model&apos;s share here, and with top_k past 20 the page still shares the draw among those 20.
      </Note>
    </div>
  )
}
