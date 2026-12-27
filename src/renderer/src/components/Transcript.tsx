import clsx from 'clsx'
import { Brain, Check, ChevronDown, ChevronRight, CircleX, Info, OctagonX, ShieldCheck, TriangleExclamationPoint } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PermissionPrompt, TranscriptItem, TurnStats } from '@shared/types'
import { buildLabel, formatCost, formatDuration, formatTokens } from '../lib/format'
import { toolIcon, toolSummary } from '../lib/tools'
import { DiffView } from './DiffView'
import { JsonView } from './JsonView'
import { Markdown } from './Markdown'
import { Badge, Button, Clipped, Spinner } from './ui'

// One lane's conversation, in the order things happened: your message, then
// for each model request a divider and what came with its answer (thinking,
// text, tool calls with their results and any permission question), notices,
// and a summary line per turn.

type ToolItem = Extract<TranscriptItem, { kind: 'tool' }>
type StepItem = Extract<TranscriptItem, { kind: 'step' }>

export function Transcript({ items, sessionId, laneId, color, workdir }: { items: TranscriptItem[]; sessionId: string; laneId: string; color: string; workdir: string }) {
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  // Follow new output, unless you scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [items])

  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
      }}
      className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
    >
      {items.length === 0 && <div className="mt-10 text-center text-[13px] text-faint">Send a message to start this lane.</div>}
      <div className="space-y-3">
        {items.map((item) => (
          <Item key={item.id} item={item} sessionId={sessionId} laneId={laneId} color={color} workdir={workdir} />
        ))}
      </div>
    </div>
  )
}

const Item = memo(function Item({ item, sessionId, laneId, color, workdir }: { item: TranscriptItem; sessionId: string; laneId: string; color: string; workdir: string }) {
  switch (item.kind) {
    case 'user':
      return (
        <div
          title={`Sent ${new Date(item.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${item.build ? ` · CTB Code ${buildLabel(item.build)}` : ''}`}
          className="rounded-xl bg-subtle px-3.5 py-2.5 text-[13.5px] whitespace-pre-wrap ring-1 ring-line"
          style={{ borderLeft: `3px solid ${color}` }}
        >
          {item.text}
        </div>
      )
    case 'assistant':
      return (
        <div className={clsx('text-[13.5px]', item.streaming && 'caret')}>
          <Markdown text={item.text || (item.streaming ? '' : '(empty)')} />
        </div>
      )
    case 'thinking':
      return <Thinking text={item.text} streaming={Boolean(item.streaming)} />
    case 'tool':
      return <ToolCard item={item} sessionId={sessionId} laneId={laneId} workdir={workdir} />
    case 'step':
      return <StepLine item={item} />
    case 'notice':
      return <Notice level={item.level} text={item.text} />
    case 'turn':
      return <TurnLine stats={item.stats} />
  }
})

function Thinking({ text, streaming }: { text: string; streaming: boolean }) {
  const [open, setOpen] = useState(false)
  const preview = text.replace(/\s+/g, ' ').trim()
  return (
    <div className="text-[12.5px] text-muted">
      <button onClick={() => setOpen(!open)} className="flex max-w-full items-center gap-1.5 hover:text-ink">
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <Brain size={13} className={clsx(streaming && 'pulse')} />
        <span className="shrink-0 font-medium">{streaming ? 'Thinking…' : 'Thought'}</span>
        {!open && preview && <span className="truncate italic opacity-80">{preview.slice(0, 140)}</span>}
      </button>
      {open && <div className="mt-1.5 ml-5 border-l-2 border-line pl-3 whitespace-pre-wrap italic">{text || '(no text: the model thought silently)'}</div>}
    </div>
  )
}

const STATUS_TONE: Record<ToolItem['status'], 'neutral' | 'ok' | 'bad' | 'warn' | 'info'> = {
  streaming: 'info',
  pending: 'neutral',
  awaiting_permission: 'warn',
  running: 'info',
  done: 'ok',
  error: 'bad',
  denied: 'bad',
  interrupted: 'neutral'
}

const STATUS_TEXT: Record<ToolItem['status'], string> = {
  streaming: 'writing call…',
  pending: 'checking',
  awaiting_permission: 'needs approval',
  running: 'running',
  done: 'done',
  error: 'error',
  denied: 'denied',
  interrupted: 'interrupted'
}

function ToolCard({ item, sessionId, laneId, workdir }: { item: ToolItem; sessionId: string; laneId: string; workdir: string }) {
  const [open, setOpen] = useState(false)
  const Icon = toolIcon(item.name)
  const summary = toolSummary(item.name, item.input, workdir)
  const live = item.status === 'streaming' || item.status === 'running' || item.status === 'pending'
  const showBody = open || item.status === 'awaiting_permission' || item.status === 'streaming'

  useEffect(() => {
    if (item.permission) setOpen(true)
  }, [item.permission])

  return (
    <div className={clsx('overflow-hidden rounded-xl border bg-panel', item.status === 'awaiting_permission' ? 'border-warn/60' : 'border-line')}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-hover/60">
        <Icon size={14} className="shrink-0 text-muted" />
        <span className="shrink-0 text-[13px] font-medium">{item.name}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted">{summary}</span>
        {item.recovered && (
          <Badge tone="warn" title="The model wrote this call as plain text instead of a structured tool call; CTB Code recognised and ran it. Small local models do this often.">
            from text
          </Badge>
        )}
        {item.display?.kind === 'diff' && (
          <span className="shrink-0 font-mono text-[11.5px]">
            <span className="text-ok">+{item.display.added}</span> <span className="text-bad">−{item.display.removed}</span>
          </span>
        )}
        {item.display?.kind === 'page' && <PageResult {...item.display} />}
        {item.durationMs !== undefined && <span className="shrink-0 text-[11px] text-faint">{formatDuration(item.durationMs)}</span>}
        <Badge tone={STATUS_TONE[item.status]}>
          {live && <Spinner className="h-2.5 w-2.5" />}
          {item.status === 'done' && <Check size={11} />}
          {(item.status === 'error' || item.status === 'denied') && <CircleX size={11} />}
          {STATUS_TEXT[item.status]}
        </Badge>
      </button>

      {showBody && (
        <div className="space-y-2.5 border-t border-line px-3 py-2.5">
          {item.status === 'streaming' ? (
            <div>
              <div className="mb-1 text-[11.5px] text-muted">The model is writing the call’s arguments as JSON, token by token:</div>
              <pre className="max-h-48 overflow-auto rounded-lg bg-code p-2 font-mono text-[11.5px] whitespace-pre-wrap break-all">{item.inputPreview || '…'}</pre>
            </div>
          ) : (
            <ToolInput name={item.name} input={item.input} />
          )}
          {item.permission && <PermissionCard prompt={item.permission} sessionId={sessionId} laneId={laneId} />}
          {item.decision && (
            <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <ShieldCheck size={12} /> Permission: {item.decision}
            </div>
          )}
          {item.display?.kind === 'diff' && <DiffView patch={item.display.patch} />}
          {item.display?.kind === 'todos' && (
            <ul className="space-y-0.5 text-[12.5px]">
              {item.display.todos.map((todo, i) => (
                <li key={i} className={clsx('flex gap-2', todo.status === 'completed' && 'text-muted line-through')}>
                  <span>{todo.status === 'completed' ? '☑' : todo.status === 'in_progress' ? '◐' : '☐'}</span>
                  {todo.content}
                </li>
              ))}
            </ul>
          )}
          {item.result !== undefined && item.display?.kind !== 'todos' && (
            <div>
              <div className="mb-1 text-[11.5px] text-muted">{item.isError ? 'Error returned to the model:' : 'Result returned to the model:'}</div>
              <Clipped text={item.result || '(empty)'} className={clsx('rounded-lg p-2', item.isError ? 'bg-bad-soft text-bad' : 'bg-code')} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function PageResult({ errors, scriptFailed }: { errors: number; scriptFailed: boolean }) {
  const wrong = [errors && `${errors} ${errors === 1 ? 'error' : 'errors'}`, scriptFailed && 'script failed'].filter(Boolean).join(', ')
  return <span className={clsx('shrink-0 text-[11.5px]', wrong ? 'text-bad' : 'text-ok')}>{wrong || 'no errors'}</span>
}

function ToolInput({ name, input }: { name: string; input: unknown }) {
  const record = (input ?? {}) as Record<string, unknown>
  if (typeof record['command'] === 'string') {
    return <pre className="overflow-x-auto rounded-lg bg-code p-2 font-mono text-[12px] whitespace-pre-wrap">$ {record['command']}</pre>
  }
  if (name === 'OpenPage' && typeof record['script'] === 'string') {
    return (
      <div>
        <div className="mb-1 text-[11.5px] text-muted">The model used the page with this script:</div>
        <pre className="overflow-x-auto rounded-lg bg-code p-2 font-mono text-[12px] whitespace-pre-wrap">{record['script']}</pre>
      </div>
    )
  }
  if (name === 'ExitPlanMode' && typeof record['plan'] === 'string') {
    return (
      <div className="rounded-lg bg-code p-3 text-[13px]">
        <Markdown text={record['plan']} />
      </div>
    )
  }
  return (
    <div>
      <div className="mb-1 text-[11.5px] text-muted">Arguments the model sent:</div>
      <JsonView value={input} depth={1} />
    </div>
  )
}

function PermissionCard({ prompt, sessionId, laneId }: { prompt: PermissionPrompt; sessionId: string; laneId: string }) {
  const [message, setMessage] = useState('')
  const answer = (decision: 'allow' | 'allow_always' | 'deny') =>
    void window.ctb.respond(sessionId, laneId, { requestId: prompt.requestId, decision, ...(decision === 'deny' && message.trim() ? { message: message.trim() } : {}) })
  return (
    <div className="rounded-lg border border-warn/50 bg-warn-soft/50 p-2.5">
      <div className="text-[13px] font-medium">{prompt.title}</div>
      {prompt.detail && <pre className="mt-1.5 max-h-56 overflow-auto rounded-md bg-panel p-2 font-mono text-[12px] whitespace-pre-wrap break-words">{prompt.detail}</pre>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="primary" onClick={() => answer('allow')}>
          Allow once
        </Button>
        {prompt.alwaysLabel && (
          <Button size="sm" onClick={() => answer('allow_always')} title="Add an allow rule for this lane">
            Always allow <span className="font-mono text-[11.5px]">{prompt.alwaysLabel}</span>
          </Button>
        )}
        <Button size="sm" variant="danger" onClick={() => answer('deny')}>
          Deny
        </Button>
      </div>
      <input
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && answer('deny')}
        placeholder="Optional: tell the agent what to do instead, then Deny"
        className="mt-2 h-7 w-full rounded-md border border-line bg-panel px-2 text-[12px] outline-none focus:border-accent"
      />
    </div>
  )
}

function Notice({ level, text }: { level: 'info' | 'warn' | 'error'; text: string }) {
  const Icon = level === 'error' ? OctagonX : level === 'warn' ? TriangleExclamationPoint : Info
  return (
    <div
      className={clsx(
        'flex gap-2 rounded-lg px-3 py-2 text-[12.5px] leading-snug',
        level === 'error' && 'bg-bad-soft text-bad',
        level === 'warn' && 'bg-warn-soft text-warn',
        level === 'info' && 'bg-subtle text-muted'
      )}
    >
      <Icon size={14} className="mt-px shrink-0" />
      <div className="min-w-0 whitespace-pre-wrap break-words">{text}</div>
    </div>
  )
}

/** Where one model request begins: everything up to the next divider came with its answer. */
function StepLine({ item }: { item: StepItem }) {
  const parts = [
    item.promptTokens !== undefined ? `${formatTokens(item.promptTokens)} in` : null,
    item.outputTokens !== undefined ? `${formatTokens(item.outputTokens)} out` : null,
    item.durationMs !== undefined ? formatDuration(item.durationMs) : null
  ].filter(Boolean)
  return (
    <div
      className="flex items-center gap-2 pt-1.5 text-[11px]"
      title={`Model request #${item.step} of this turn. What follows, up to the next divider, came with its answer: thinking, text and tool calls, then the results of those calls.`}
    >
      <span className="shrink-0 font-medium text-muted">Request #{item.step}</span>
      <span className="h-px flex-1 bg-line" />
      {parts.length > 0 && <span className="shrink-0 text-faint">{parts.join(' · ')}</span>}
    </div>
  )
}

function TurnLine({ stats }: { stats: TurnStats }) {
  const parts = [
    `${stats.steps} request${stats.steps === 1 ? '' : 's'}`,
    `${stats.toolCalls} tool call${stats.toolCalls === 1 ? '' : 's'}`,
    `${formatTokens(stats.inputTokens + stats.cacheReadTokens + stats.cacheWriteTokens)} in`,
    `${formatTokens(stats.outputTokens)} out`,
    stats.cacheReadTokens ? `${formatTokens(stats.cacheReadTokens)} from cache` : null,
    formatCost(stats.costUsd),
    formatDuration(stats.durationMs)
  ].filter(Boolean)
  return (
    <div className="flex items-center gap-2 text-[11.5px] text-faint" title={`Stop reason: ${stats.stopReason}`}>
      <span className="h-px flex-1 bg-line" />
      <span>{parts.join(' · ')}</span>
      <span className="h-px flex-1 bg-line" />
    </div>
  )
}
