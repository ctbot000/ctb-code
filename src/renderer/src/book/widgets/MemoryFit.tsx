import { useState } from 'react'
import { kvBytes, ORNITH_KV } from '../logic/kv'
import { Controls, fmt, Legend, Note, SERIES, Segmented, Slider, Stat, Stats } from '../kit'

// Will it fit? ornith-1.5:9b's weights at a chosen number of bits, plus the
// KV cache for a chosen window, against the laptop's 16 GB, which macOS,
// CTB Code and every lane share with the GPU.

const PARAMETERS = 9.0e9 + 0.456e9
const MEMORY = 16e9
/** The Q4_K_M file: 6.6 GB for these parameters. */
const Q4_K_M = (6.6e9 * 8) / PARAMETERS
const WINDOWS = [4096, 8192, 16384, 32768, 65536, 131072, 262144]

export default function MemoryFit() {
  const [bits, setBits] = useState(Q4_K_M)
  const [at, setAt] = useState(3)
  const weights = (PARAMETERS * bits) / 8
  const cache = kvBytes(ORNITH_KV, WINDOWS[at]!)
  const used = weights + cache
  const over = used > MEMORY
  const scale = Math.max(MEMORY, used)
  const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Slider label="Bits a weight" value={bits} min={2} max={16} step={0.01} onChange={setBits} format={(v) => (Math.abs(v - Q4_K_M) < 0.01 ? `${v.toFixed(2)} (Q4_K_M)` : v.toFixed(2))} className="w-56" />
        <div className="flex flex-wrap gap-1.5 pb-0.5">
          {[
            { label: '16, as published', value: 16 },
            { label: '8', value: 8 },
            { label: 'Q4_K_M', value: Q4_K_M },
            { label: '4', value: 4 }
          ].map((p) => (
            <button key={p.label} type="button" onClick={() => setBits(p.value)} className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink">
              {p.label}
            </button>
          ))}
        </div>
      </Controls>
      <Controls>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Window</span>
          <Segmented label="Window" options={WINDOWS.map((w, i) => ({ value: String(i), label: `${w / 1024}K` }))} value={String(at)} onChange={(v) => setAt(Number(v))} />
        </div>
      </Controls>
      <div role="img" aria-label={`Weights ${gb(weights)} and cache ${gb(cache)} of 16 GB`} className="relative h-7 rounded-md bg-subtle">
        <div className="absolute inset-y-0 left-0" style={{ width: `${(weights / scale) * 100}%`, background: SERIES[1] }} />
        <div
          className="absolute inset-y-0 rounded-r-[4px]"
          style={{ left: `calc(${(weights / scale) * 100}% + 2px)`, width: `max(2px, calc(${(cache / scale) * 100}% - 2px))`, background: SERIES[2] }}
        />
        <div className="absolute -inset-y-1 border-l-2 border-dashed" style={{ left: `${(MEMORY / scale) * 100}%`, borderColor: 'var(--c-text)' }} />
      </div>
      <Legend
        items={[
          { color: SERIES[1], label: `Weights, ${gb(weights)}` },
          { color: SERIES[2], label: `KV cache, ${fmt.bytes(cache)}` },
          { color: 'var(--c-text)', label: 'The laptop’s 16 GB', shape: 'dash' }
        ]}
      />
      <Stats>
        <Stat label="Weights and cache" value={gb(used)} hint={over ? 'does not fit' : `${gb(MEMORY - used)} left for everything else`} />
        <Stat label="Weights alone" value={gb(weights)} hint={`${fmt.int(PARAMETERS / 1e6)}M parameters`} />
      </Stats>
      <Note>
        9.0 billion parameters and a 456-million-parameter vision encoder. Q4_K_M mixes 4-bit, 6-bit and 32-bit tensors; {Q4_K_M.toFixed(2)} bits a
        weight is the average that makes the 6.6 GB file. The cache is for ornith&apos;s shape at 16 bits a number.
      </Note>
    </div>
  )
}
