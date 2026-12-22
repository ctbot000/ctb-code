import clsx from 'clsx'
import { BookOpen, ChevronDown, ChevronRight, FolderOpen, Footprints, RefreshCw, StepForward, X } from 'lucide-react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CHARS_PER_TOKEN } from '@shared/loop-limits'
import { LANE_COLORS } from '@shared/models'
import type { LaneDiff, LaneSnapshot, LoopPhase, TraceEntry } from '@shared/types'
import { clockTime, formatCost, formatDuration, formatTokens } from '../lib/format'
import { useStore, type InspectorTab } from '../state/store'
import { DiffView } from './DiffView'
import { JsonView } from './JsonView'
import { Badge, Button, Clipped, IconButton, Spinner } from './ui'

// The inspector: a look inside one lane's agent.
//   Loop     where the agent is in its loop right now (and step mode)
//   Trace    everything that happened: HTTP requests and responses, the
//            Claude Code protocol, permission decisions, tool runs
//   Context  what fills the model's context window
//   Changes  the lane's diff against where it started

const TABS: { id: InspectorTab; label: string }[] = [
  { id: 'loop', label: 'Loop' },
  { id: 'trace', label: 'Trace' },
  { id: 'context', label: 'Context' },
  { id: 'changes', label: 'Changes' }
]

export function Inspector() {
  const inspector = useStore((s) => s.inspector)!
  const session = useStore((s) => s.session)
  const close = useStore((s) => s.closeInspector)
  const open = useStore((s) => s.openInspector)
  const index = session?.lanes.findIndex((l) => l.id === inspector.laneId) ?? -1
  const lane = index >= 0 ? session!.lanes[index] : undefined
  if (!session || !lane) return null
  const color = LANE_COLORS[index % LANE_COLORS.length]!

  return (
    <aside className="flex w-[500px] shrink-0 flex-col border-l border-line bg-panel">
      <div className="drag flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
        <span className="truncate text-[13.5px] font-semibold">{lane.profile.label}</span>
        <IconButton title="Close inspector" onClick={close} className="ml-auto">
          <X size={15} />
        </IconButton>
      </div>
      <div className="flex shrink-0 gap-1 border-b border-line px-2 py-1.5">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => open(lane.id, tab.id)}
            className={clsx('rounded-md px-2.5 py-1 text-[12.5px]', inspector.tab === tab.id ? 'bg-hover font-medium text-ink' : 'text-muted hover:bg-hover/60')}
          >
            {tab.label}
            {tab.id === 'trace' && <span className="ml-1 text-faint">{lane.trace.length}</span>}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {inspector.tab === 'loop' && <LoopTab sessionId={session.id} lane={lane} color={color} />}
        {inspector.tab === 'trace' && <TraceTab lane={lane} />}
        {inspector.tab === 'context' && <ContextTab lane={lane} color={color} />}
        {inspector.tab === 'changes' && <ChangesTab sessionId={session.id} lane={lane} />}
      </div>
    </aside>
  )
}

// ── Loop ─────────────────────────────────────────────────────────────────────

const PHASES: { id: LoopPhase; name: string; what: string }[] = [
  { id: 'compose', name: 'Compose', what: 'Build the request: system prompt + the whole conversation so far + the tool schemas.' },
  { id: 'request', name: 'Request', what: 'Send it to the model’s API and wait for the first token.' },
  { id: 'stream', name: 'Stream', what: 'The answer arrives token by token: thinking, text, and tool calls (as JSON).' },
  { id: 'parse', name: 'Parse', what: 'Did the model ask for tools? If not, the turn is over.' },
  { id: 'permission', name: 'Permit', what: 'May each call run? Read-only tools: yes. Otherwise rules, the mode, or you decide.' },
  { id: 'execute', name: 'Execute', what: 'Run the tools. Consecutive read-only calls run in parallel.' },
  { id: 'append', name: 'Append', what: 'Add the results to the conversation as a new message, and go back to Compose.' }
]

function LoopTab({ sessionId, lane, color }: { sessionId: string; lane: LaneSnapshot; color: string }) {
  const openLearn = useStore((s) => s.openLearn)
  const readOnly = useStore((s) => s.readOnly)
  const sdk = lane.profile.engine === 'claude-agent-sdk'
  const active = lane.phase
  return (
    <div className="space-y-4 p-4">
      <p className="text-[12.5px] leading-relaxed text-muted">
        {sdk
          ? 'This lane runs the real Claude Code in its own process. Its loop has the same shape; CTB Code follows it from the messages Claude Code sends (see Trace → protocol).'
          : 'This lane runs CTB Code’s own agent loop (src/main/agent/loop.ts). Every phase below is a few lines of that file.'}
      </p>

      <ol className="relative space-y-1.5">
        {PHASES.map((phase, i) => {
          const on = phase.id === active
          return (
            <li
              key={phase.id}
              className={clsx('relative rounded-lg border px-3 py-2 transition-colors', on ? 'shadow-sm' : 'border-line bg-canvas/40')}
              style={on ? { borderColor: color, background: `color-mix(in srgb, ${color} 10%, transparent)` } : undefined}
            >
              <div className="flex items-center gap-2">
                <span
                  className={clsx('flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', on ? 'text-white' : 'bg-hover text-muted')}
                  style={on ? { background: color } : undefined}
                >
                  {i + 1}
                </span>
                <span className="text-[13px] font-medium">{phase.name}</span>
                {on && <span className="pulse ml-auto text-[11px]" style={{ color }}>● now</span>}
              </div>
              <div className="mt-0.5 ml-7 text-[12px] leading-snug text-muted">{phase.what}</div>
            </li>
          )
        })}
        <li className="ml-2.5 flex items-center gap-2 text-[11.5px] text-faint">
          <span className="text-[15px]">↺</span> back to 1 while the model keeps asking for tools; a reply without tool calls ends the turn
        </li>
      </ol>

      <div className="rounded-xl border border-line p-3">
        <div className="flex items-center gap-2">
          <Footprints size={15} className="text-muted" />
          <span className="text-[13px] font-medium">Step mode</span>
          <Button
            size="sm"
            variant={lane.stepMode ? 'primary' : 'default'}
            className="ml-auto"
            disabled={readOnly}
            onClick={() => void window.ctb.setStepMode(sessionId, lane.id, !lane.stepMode)}
          >
            {lane.stepMode ? 'On' : 'Off'}
          </Button>
        </div>
        <p className="mt-1.5 text-[12px] leading-snug text-muted">
          {sdk
            ? 'Pauses before every tool call (through a PreToolUse hook). Claude Code sends its model requests itself, so those cannot be paused.'
            : 'Pauses before every model request (showing the exact request body) and before every tool call.'}
        </p>
        {lane.pending && (
          <div className="mt-3 space-y-2">
            <div className="text-[12.5px] font-medium">Paused: {lane.pending.title}</div>
            {lane.pending.kind === 'before_request' && (
              <p className="text-[12px] text-muted">
                This is exactly what will be sent. Look at <code className="font-mono">messages</code>: the whole conversation goes again, every time.
              </p>
            )}
            <JsonView value={lane.pending.data} depth={1} />
            <Button size="sm" variant="primary" onClick={() => void window.ctb.step(sessionId, lane.id, lane.pending!.gateId)}>
              <StepForward size={13} /> Step
            </Button>
          </div>
        )}
      </div>

      <button onClick={() => openLearn('02-the-agent-loop')} className="flex items-center gap-1.5 text-[12.5px] text-accent hover:underline">
        <BookOpen size={13} /> Read: the agent loop, step by step
      </button>
    </div>
  )
}

// ── Trace ────────────────────────────────────────────────────────────────────

const KIND_TONE: Record<TraceEntry['kind'], 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' | 'info'> = {
  request: 'info',
  response: 'info',
  stream: 'info',
  tool: 'ok',
  permission: 'warn',
  gate: 'warn',
  context: 'accent',
  sdk: 'accent',
  protocol: 'neutral',
  error: 'bad',
  note: 'neutral'
}

function TraceTab({ lane }: { lane: LaneSnapshot }) {
  const kinds = useMemo(() => [...new Set(lane.trace.map((t) => t.kind))], [lane.trace])
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  // The whole trace, so the rows are worked out again only when it or the filter changes.
  const rows = useMemo(() => {
    const needle = query.toLowerCase()
    return withStepDividers(
      lane.trace.filter((entry) => !hidden.has(entry.kind) && (!needle || `${entry.title} ${entry.summary ?? ''}`.toLowerCase().includes(needle)))
    )
  }, [lane.trace, hidden, query])
  // Which rows are open. Kept here, not in the rows: a row scrolled out of view is unmounted.
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const toggle = useCallback(
    (id: string) =>
      setOpen((o) => {
        const next = new Set(o)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      }),
    []
  )

  // A trace runs to thousands of entries, so only the rows in view are drawn.
  // The inspector's body is what scrolls; the list starts below the filters.
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const [listTop, setListTop] = useState(0)
  useLayoutEffect(() => setScroller(root.current?.parentElement ?? null), [])
  useLayoutEffect(() => {
    const top = list.current?.offsetTop ?? 0
    if (top !== listTop) setListTop(top)
  })
  const keyOf = useCallback((index: number) => {
    const row = rows[index]!
    return 'divider' in row ? row.key : row.id
  }, [rows])
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller,
    estimateSize: () => 44,
    getItemKey: keyOf,
    gap: 4,
    overscan: 12,
    scrollMargin: listTop
  })

  // Follow new entries, unless you scrolled up to read.
  const stick = useRef(true)
  useEffect(() => {
    if (!scroller) return
    const onScroll = () => {
      stick.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => scroller.removeEventListener('scroll', onScroll)
  }, [scroller])
  useLayoutEffect(() => {
    if (scroller && stick.current && rows.length) virtualizer.scrollToIndex(rows.length - 1, { align: 'end' })
  }, [scroller, lane.trace.length])

  return (
    <div ref={root} className="relative p-3">
      <div className="sticky top-0 z-10 -mx-3 -mt-3 mb-2 space-y-2 border-b border-line bg-panel px-3 pt-3 pb-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by text…"
          className="h-7 w-full rounded-md border border-line bg-canvas px-2 text-[12px] outline-none focus:border-accent"
        />
        <div className="flex flex-wrap gap-1">
          {kinds.map((kind) => (
            <button
              key={kind}
              onClick={() =>
                setHidden((h) => {
                  const next = new Set(h)
                  if (next.has(kind)) next.delete(kind)
                  else next.add(kind)
                  return next
                })
              }
              className={clsx('rounded-md px-1.5 py-0.5 text-[11px]', hidden.has(kind) ? 'text-faint line-through' : 'bg-hover text-ink')}
            >
              {kind}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 && <div className="p-4 text-center text-[12.5px] text-faint">Nothing yet. Send a message and watch.</div>}
      <div ref={list} className="relative" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index]!
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              className="absolute top-0 left-0 w-full"
              style={{ transform: `translateY(${item.start - listTop}px)` }}
            >
              {'divider' in row ? (
                <div className="flex items-center gap-2 pt-2 pb-0.5 text-[11px] font-medium text-muted">
                  Request #{row.divider}
                  <span className="h-px flex-1 bg-line" />
                </div>
              ) : (
                <TraceRow entry={row} open={open.has(row.id)} onToggle={toggle} />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** The entries, with a divider before the first entry of each model request. */
function withStepDividers(entries: TraceEntry[]): Array<TraceEntry | { divider: number; key: string }> {
  const rows: Array<TraceEntry | { divider: number; key: string }> = []
  let last: number | undefined
  for (const entry of entries) {
    if (entry.step !== undefined && entry.step !== last) {
      rows.push({ divider: entry.step, key: `step-${entry.id}` })
      last = entry.step
    }
    rows.push(entry)
  }
  return rows
}

const TraceRow = memo(function TraceRow({ entry, open, onToggle }: { entry: TraceEntry; open: boolean; onToggle(id: string): void }) {
  const data = entry.data as Record<string, unknown> | undefined
  const rawBody = entry.kind === 'response' && typeof data?.['body'] === 'string' ? (data['body'] as string) : null
  return (
    <div className="rounded-lg border border-line bg-canvas/40">
      <button onClick={() => onToggle(entry.id)} className="flex w-full items-start gap-2 px-2.5 py-1.5 text-left hover:bg-hover/50">
        {open ? <ChevronDown size={13} className="mt-0.5 shrink-0 text-muted" /> : <ChevronRight size={13} className="mt-0.5 shrink-0 text-muted" />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Badge tone={KIND_TONE[entry.kind]}>{entry.kind}</Badge>
            {entry.step !== undefined && <span className="text-[10.5px] text-faint">#{entry.step}</span>}
            <span className="truncate text-[12.5px]">{entry.title}</span>
          </div>
          {entry.summary && <div className="mt-0.5 text-[11.5px] leading-snug text-muted">{entry.summary}</div>}
        </div>
        <span className="shrink-0 text-[10.5px] text-faint">
          {clockTime(entry.at)}
          {entry.durationMs !== undefined && <span className="block text-right">{formatDuration(entry.durationMs)}</span>}
        </span>
      </button>
      {open && entry.data !== undefined && (
        <div className="space-y-2 border-t border-line p-2">
          {rawBody !== null ? (
            <>
              <div className="text-[11.5px] text-muted">
                Raw response body, exactly as the server sent it{String(data?.['headers'] && (data['headers'] as Record<string, string>)['content-type']).includes('event-stream') ? ' (Server-Sent Events: one “event:” and “data:” pair per chunk)' : ''}:
              </div>
              <Clipped text={rawBody} lines={40} className="rounded-lg bg-code p-2" />
              <JsonView value={{ ...data, body: undefined }} depth={1} />
            </>
          ) : (
            <JsonView value={entry.data} depth={entry.kind === 'request' ? 1 : 2} />
          )}
        </div>
      )}
    </div>
  )
})

// ── Context ──────────────────────────────────────────────────────────────────

function ContextTab({ lane, color }: { lane: LaneSnapshot; color: string }) {
  const { meters } = lane
  const latest = lane.trace.findLast((t) => t.kind === 'context' && t.data)
  const data = latest?.data as
    | { system?: string; tools?: unknown[]; categories?: { name: string; tokens: number; kind?: 'used' | 'free' | 'buffer' | 'deferred' }[] }
    | undefined
  const sdk = lane.profile.engine === 'claude-agent-sdk'

  let parts: { name: string; tokens: number }[] = []
  // Rows Claude Code lists but does not count: tool schemas it loads only on
  // demand, and the room it keeps free for compaction.
  let aside: { name: string; tokens: number; why: string }[] = []
  if (data?.categories) {
    parts = data.categories.filter((c) => c.tokens > 0 && (c.kind ?? 'used') === 'used').map((c) => ({ name: c.name, tokens: c.tokens }))
    aside = data.categories
      .filter((c) => c.tokens > 0 && (c.kind === 'deferred' || c.kind === 'buffer'))
      .map((c) => ({
        name: c.name,
        tokens: c.tokens,
        why: c.kind === 'deferred' ? 'not loaded until the model searches for one of these tools' : 'kept free so the conversation can be compacted in time'
      }))
  } else if (data?.system !== undefined) {
    const system = Math.round(data.system.length / CHARS_PER_TOKEN)
    const tools = Math.round(JSON.stringify(data.tools ?? []).length / CHARS_PER_TOKEN)
    parts = [
      { name: 'System prompt', tokens: system },
      { name: 'Tool schemas', tokens: tools },
      { name: 'Conversation', tokens: Math.max(0, meters.contextUsed - system - tools) }
    ]
  }
  const total = Math.max(meters.contextWindow, 1)
  const palette = [color, '#8a8578', '#5b7fd6', '#3f9e72', '#b5658f', '#c49a2c', '#7a6fb0']
  const t = meters.totals

  return (
    <div className="space-y-4 p-4">
      <div>
        <div className="flex items-baseline justify-between">
          <span className="text-[13px] font-medium">Context window</span>
          <span className="text-[12px] text-muted">
            {formatTokens(meters.contextUsed)} of {formatTokens(meters.contextWindow)} tokens ({Math.round((meters.contextUsed / total) * 100)}%)
          </span>
        </div>
        <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-hover">
          {parts.map((part, i) => (
            <div key={part.name} title={`${part.name}: ${part.tokens} tokens`} style={{ width: `${(part.tokens / total) * 100}%`, background: palette[i % palette.length] }} />
          ))}
        </div>
        <div className="mt-2 space-y-0.5">
          {parts.map((part, i) => (
            <div key={part.name} className="flex items-center gap-2 text-[12px]">
              <span className="h-2 w-2 rounded-sm" style={{ background: palette[i % palette.length] }} />
              <span className="flex-1">{part.name}</span>
              <span className="font-mono text-muted">{formatTokens(part.tokens)}</span>
            </div>
          ))}
          {parts.length === 0 && <div className="text-[12px] text-faint">Send a message to see what goes into the window.</div>}
        </div>
        {aside.length > 0 && (
          <div className="mt-2 space-y-0.5 border-t border-line pt-2">
            <div className="text-[11.5px] text-faint">Listed by Claude Code, but not in the window:</div>
            {aside.map((part) => (
              <div key={part.name} className="flex items-center gap-2 text-[12px] text-muted" title={part.why}>
                <span className="h-2 w-2 rounded-sm border border-line-strong" />
                <span className="flex-1">
                  {part.name} <span className="text-faint">· {part.why}</span>
                </span>
                <span className="font-mono">{formatTokens(part.tokens)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          {sdk
            ? 'Measured by Claude Code itself after each turn (its /context command). Note how much is there before you type anything: the system prompt, tool definitions and memory files.'
            : `How it splits is an estimate, at about ${CHARS_PER_TOKEN} characters a token. All of it is sent again with every request; the conversation part grows with every tool call and result.`}
        </p>
      </div>

      <div className="rounded-xl border border-line p-3">
        <div className="text-[13px] font-medium">Tokens so far ({meters.requests} requests)</div>
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]">
          <span className="text-muted">Input, uncached</span>
          <span className="text-right font-mono">{formatTokens(t.inputTokens)}</span>
          <span className="text-muted">Input read from cache</span>
          <span className="text-right font-mono">{formatTokens(t.cacheReadTokens)}</span>
          <span className="text-muted">Input written to cache</span>
          <span className="text-right font-mono">{formatTokens(t.cacheWriteTokens)}</span>
          <span className="text-muted">Output (incl. thinking)</span>
          <span className="text-right font-mono">{formatTokens(t.outputTokens)}</span>
          <span className="text-muted">Estimated cost</span>
          <span className="text-right font-mono">{formatCost(meters.costUsd)}</span>
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Because each request repeats the one before plus a little more, providers cache the repeated prefix: cached input costs a fraction of
          fresh input. {lane.profile.pricing?.source ? `Prices: ${lane.profile.pricing.source}.` : ''}
        </p>
      </div>

      {data?.system !== undefined && (
        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-[13px] font-medium">The system prompt this lane sends</summary>
          <pre className="mt-2 max-h-[50vh] overflow-auto rounded-lg bg-code p-2 font-mono text-[11.5px] whitespace-pre-wrap">{data.system}</pre>
        </details>
      )}
      {data?.tools && (
        <details className="rounded-xl border border-line p-3">
          <summary className="cursor-pointer text-[13px] font-medium">The tool schemas (all the model knows about its tools)</summary>
          <JsonView value={data.tools} depth={1} className="mt-2" />
        </details>
      )}
    </div>
  )
}

// ── Changes ──────────────────────────────────────────────────────────────────

function ChangesTab({ sessionId, lane }: { sessionId: string; lane: LaneSnapshot }) {
  const readOnly = useStore((s) => s.readOnly)
  const [diff, setDiff] = useState<LaneDiff | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = () => {
    setLoading(true)
    setError(null)
    window.ctb
      .diff(sessionId, lane.id)
      .then(setDiff)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }
  useEffect(load, [sessionId, lane.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted" title={lane.workdir}>
          {lane.workdir}
        </div>
        {!readOnly && (
          <IconButton title="Open the folder" onClick={() => void window.ctb.revealLane(sessionId, lane.id)}>
            <FolderOpen size={14} />
          </IconButton>
        )}
        <IconButton title="Refresh" onClick={load}>
          {loading ? <Spinner /> : <RefreshCw size={14} />}
        </IconButton>
      </div>
      <p className="text-[12px] leading-relaxed text-muted">
        {lane.isolation === 'shared'
          ? 'This lane works in the shared project folder, so this diff includes every lane’s changes.'
          : 'Changes in this lane’s own workspace since it started, including new files and commits.'}
      </p>
      {error && <div className="text-[12.5px] text-bad">{error}</div>}
      {diff && (
        <>
          <pre className="overflow-x-auto rounded-lg bg-subtle p-2 font-mono text-[11.5px] text-muted">{diff.stat.trim() || 'No changes yet.'}</pre>
          <DiffView patch={diff.patch} />
        </>
      )}
    </div>
  )
}
