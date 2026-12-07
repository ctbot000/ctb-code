import clsx from 'clsx'
import { ChevronDown, ChevronRight, Copy } from 'lucide-react'
import { memo, useState } from 'react'

// A collapsible JSON tree for the inspector: wire requests, SDK messages,
// tool inputs. Long strings (system prompts, file contents) fold up.

export const JsonView = memo(function JsonView({ value, depth = 2, className }: { value: unknown; depth?: number; className?: string }) {
  return (
    <div className={clsx('group/json relative rounded-lg border border-line bg-code p-2 font-mono text-[11.5px] leading-[1.55]', className)}>
      <button
        title="Copy JSON"
        onClick={() => void navigator.clipboard.writeText(typeof value === 'string' ? value : JSON.stringify(value, null, 2))}
        className="absolute top-1.5 right-1.5 hidden rounded p-1 text-muted group-hover/json:block hover:bg-hover hover:text-ink"
      >
        <Copy size={12} />
      </button>
      <Node value={value} open={depth} />
    </div>
  )
})

function Node({ value, open, name }: { value: unknown; open: number; name?: string }) {
  const [expanded, setExpanded] = useState(open > 0)
  const label = name !== undefined ? <span className="text-info">{JSON.stringify(name)}: </span> : null

  if (value === null || typeof value !== 'object') {
    return (
      <div className="pl-4">
        {label}
        <Scalar value={value} />
      </div>
    )
  }
  const isArray = Array.isArray(value)
  const entries = isArray ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value as Record<string, unknown>)
  const [openBrace, closeBrace] = isArray ? ['[', ']'] : ['{', '}']
  if (entries.length === 0) {
    return (
      <div className="pl-4">
        {label}
        <span className="text-muted">{openBrace + closeBrace}</span>
      </div>
    )
  }
  return (
    <div className="pl-4">
      <button onClick={() => setExpanded(!expanded)} className="-ml-4 inline-flex items-center text-left hover:text-accent">
        {expanded ? <ChevronDown size={12} className="mr-1" /> : <ChevronRight size={12} className="mr-1" />}
        {label}
        <span className="text-muted">
          {openBrace}
          {!expanded && ` ${entries.length} ${isArray ? (entries.length === 1 ? 'item' : 'items') : entries.length === 1 ? 'key' : 'keys'} ${closeBrace}`}
        </span>
      </button>
      {expanded && (
        <>
          {entries.map(([key, child]) => (
            <Node key={key} name={isArray ? undefined : key} value={child} open={open - 1} />
          ))}
          <div className="text-muted">{closeBrace}</div>
        </>
      )}
    </div>
  )
}

function Scalar({ value }: { value: unknown }) {
  const [full, setFull] = useState(false)
  if (typeof value === 'string') {
    const long = value.length > 240 || value.includes('\n')
    if (!long) return <span className="break-all text-ok">{JSON.stringify(value)}</span>
    return (
      <span>
        <button onClick={() => setFull(!full)} className="text-[10.5px] text-accent hover:underline">
          {full ? 'fold' : `${value.length} chars, ${value.split('\n').length} lines — unfold`}
        </button>
        {full ? (
          <pre className="mt-0.5 mb-1 max-h-[60vh] overflow-auto rounded border border-line bg-panel p-2 whitespace-pre-wrap break-words text-ink">{value}</pre>
        ) : (
          <span className="ml-1 break-all text-ok">{JSON.stringify(value.slice(0, 120))}…</span>
        )}
      </span>
    )
  }
  if (typeof value === 'number') return <span className="text-warn">{value}</span>
  if (typeof value === 'boolean') return <span className="text-accent">{String(value)}</span>
  if (value === null) return <span className="text-muted">null</span>
  return <span className="text-muted">{String(value)}</span>
}
