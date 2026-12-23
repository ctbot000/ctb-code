import clsx from 'clsx'
import { useId, useState, type ReactNode } from 'react'

// The pieces the book's figures and tools are made of: controls, numbers,
// legends, and a chart that can always be read as a table instead.

/** The chart series, in their fixed order, and grey for the rest (styles.css). */
export const SERIES = {
  1: 'var(--c-series-1)',
  2: 'var(--c-series-2)',
  3: 'var(--c-series-3)',
  other: 'var(--c-series-other)'
} as const

export const fmt = {
  int: (n: number) => Math.round(n).toLocaleString('en-US'),
  /** 33,614 → 33.6K; 2,167,224 → 2.17M. */
  short: (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : `${Math.round(n)}`),
  pct: (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`,
  seconds: (ms: number) => (ms >= 10_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`),
  minutes: (ms: number) => (ms >= 60_000 ? `${(ms / 60_000).toFixed(1)} min` : `${Math.round(ms / 1000)} s`),
  usd: (x: number) => (x >= 0.1 ? `$${x.toFixed(2)}` : `$${x.toFixed(3)}`),
  bytes: (b: number) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(b >= 10 * 2 ** 30 ? 0 : 1)} GiB` : b >= 2 ** 20 ? `${Math.round(b / 2 ** 20)} MiB` : `${Math.round(b / 2 ** 10)} KiB`)
}

/** A token as text: a leading space as ·, a line break as ↵, a tab as →. */
export function showToken(token: string): string {
  return token.replace(/ /g, '·').replace(/\n/g, '↵').replace(/\t/g, '→')
}

export function Controls({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('flex flex-wrap items-end gap-x-6 gap-y-3', className)}>{children}</div>
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format = (v: number) => String(v),
  className = 'w-48'
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  format?: (value: number) => string
  className?: string
}) {
  const id = useId()
  return (
    <div className={clsx('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="flex justify-between gap-3 text-[12px] text-muted">
        <span>{label}</span>
        <span className="font-medium text-ink tabular-nums">{format(value)}</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-4 w-full cursor-pointer accent-[var(--c-accent)]"
      />
    </div>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label
}: {
  options: ReadonlyArray<{ value: T; label: string }>
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-lg border border-line bg-subtle p-0.5 text-[12.5px]">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={clsx('rounded-md px-2.5 py-1 whitespace-nowrap', option.value === value ? 'bg-panel font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Button({
  children,
  onClick,
  primary,
  disabled,
  title
}: {
  children: ReactNode
  onClick: () => void
  primary?: boolean
  disabled?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium disabled:cursor-not-allowed disabled:opacity-50',
        primary ? 'bg-accent text-white hover:bg-accent-hover' : 'border border-line bg-panel text-ink hover:bg-hover'
      )}
    >
      {children}
    </button>
  )
}

/** One number with its label: the label in sentence case, the value large, a hint under it. */
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-24">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="text-[19px] leading-tight font-semibold text-ink">{value}</div>
      {hint != null && <div className="mt-0.5 text-[11.5px] text-faint">{hint}</div>}
    </div>
  )
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-x-8 gap-y-3">{children}</div>
}

/** Who is who in a chart: a swatch (a box for bars, a line for lines) beside each name. */
export function Legend({ items }: { items: ReadonlyArray<{ color: string; label: string; shape?: 'box' | 'line' | 'dash' }> }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5">
          {item.shape === 'line' ? (
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: item.color }} />
          ) : item.shape === 'dash' ? (
            <span className="inline-block w-4 border-t-[1.5px] border-dashed" style={{ borderColor: item.color }} />
          ) : (
            <span className="inline-block size-2.5 rounded-[3px]" style={{ background: item.color }} />
          )}
          {item.label}
        </span>
      ))}
    </div>
  )
}

/** A chart, with the same numbers as a table one click away. */
export function ChartOrTable({ label, chart, table, legend }: { label: string; chart: ReactNode; table: () => ReactNode; legend?: ReactNode }) {
  const [view, setView] = useState<'chart' | 'table'>('chart')
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>{view === 'chart' ? legend : null}</div>
        <Segmented
          label={`${label}: show as`}
          options={[
            { value: 'chart', label: 'Chart' },
            { value: 'table', label: 'Table' }
          ]}
          value={view}
          onChange={setView}
        />
      </div>
      {view === 'chart' ? chart : <div className="max-h-80 overflow-auto rounded-lg border border-line">{table()}</div>}
    </div>
  )
}

export function DataTable({ columns, rows }: { columns: readonly string[]; rows: ReadonlyArray<ReadonlyArray<ReactNode>> }) {
  return (
    <table className="w-full border-collapse text-[12px]" style={{ display: 'table', margin: 0, overflowWrap: 'normal' }}>
      <thead className="sticky top-0 bg-subtle">
        <tr>
          {columns.map((column, i) => (
            <th key={column} className={clsx('border-b border-line px-2.5 py-1.5 font-medium text-muted', i === 0 ? 'text-left' : 'text-right')} style={{ border: 'none' }}>
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className="border-t border-line">
            {row.map((cell, i) => (
              <td key={i} className={clsx('px-2.5 py-1 tabular-nums', i === 0 ? 'text-left' : 'text-right')} style={{ border: 'none' }}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** A short note under a figure: where its numbers came from, or what to try. */
export function Note({ children }: { children: ReactNode }) {
  return <div className="text-[12px] leading-relaxed text-muted">{children}</div>
}

/** The hover readout of a chart: the value first and strong, its name after. */
export function Tip({ title, rows }: { title: ReactNode; rows: ReadonlyArray<{ label: string; value: ReactNode; color?: string }> }) {
  return (
    <div className="rounded-lg border border-line bg-panel px-3 py-2 text-[12px] shadow-lg">
      <div className="mb-1 font-medium text-ink">{title}</div>
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-2">
          {row.color && <span className="inline-block h-0.5 w-3 rounded" style={{ background: row.color }} />}
          <span className="font-semibold text-ink tabular-nums">{row.value}</span>
          <span className="text-muted">{row.label}</span>
        </div>
      ))}
    </div>
  )
}

/** A color at a share of its strength, for backgrounds that text sits on. */
export function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}

/** Axes and grid that stay in the background (recharts props). */
export const AXIS = {
  tick: { fill: 'var(--c-muted)', fontSize: 11 },
  axisLine: { stroke: 'var(--c-border)' },
  tickLine: false
} as const
export const GRID = { stroke: 'var(--c-border)', strokeWidth: 1 } as const
/** The surface between two marks: the gap between stacked segments, the ring around a dot. */
export const SURFACE = 'var(--c-panel)'
