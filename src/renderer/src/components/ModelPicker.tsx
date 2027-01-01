import { useVirtualizer } from '@tanstack/react-virtual'
import clsx from 'clsx'
import { Check, Plus, RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { hostProfile, missingKey, profileFor, tooSmallForHarness, type HostModel, type HostOffer } from '@shared/host-models'
import { hostBy, type Host } from '@shared/hosts'
import { FREE_PRICE, VARYING_PRICE } from '@shared/models'
import { CLAUDE_CODE_WINDOW } from '@shared/servers'
import type { EngineKind, ModelProfile, ProviderStatus } from '@shared/types'
import { formatTokens } from '../lib/format'
import { useStore } from '../state/store'
import { Badge, Button, IconButton, Modal, Notice, Spinner } from './ui'

// Every model that the hosted APIs have for an agent, to pick from: some 800
// of them. What you pick becomes a profile like any other. The start page puts
// it in a lane, and so does an open session. Settings only keeps it.

interface ModelPickerProps {
  isPicked(profile: ModelProfile): boolean
  /** Why no more can be picked now. */
  full?: string
  /** Gets the profile for a model and a harness, which you may have had before. */
  onPick(profile: ModelProfile): void
  onClose(): void
}

interface Row {
  host: Host
  status: ProviderStatus
  model: HostModel
}

const HARNESSES: { engine: EngineKind; label: string }[] = [
  { engine: 'builtin', label: 'CTB loop' },
  { engine: 'claude-agent-sdk', label: 'Claude Code' }
]

const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_15rem] items-center gap-3 px-5'

export function ModelPicker({ isPicked, full, onPick, onClose }: ModelPickerProps) {
  const profiles = useStore((s) => s.settings?.profiles) ?? []
  const [offers, setOffers] = useState<HostOffer[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [only, setOnly] = useState<string | null>(null)
  const [onlyFree, setOnlyFree] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)

  const load = async (again: boolean) => {
    setOffers(null)
    setProblem(null)
    try {
      setOffers(await window.ctb.hostModels(again))
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    }
  }
  useEffect(() => void load(false), [])

  const all = useMemo(() => {
    const rows = (offers ?? []).flatMap(({ host, status, models }) => models.map((model): Row => ({ host: hostBy(host), status, model })))
    return rows.sort((a, b) => (b.model.released ?? '').localeCompare(a.model.released ?? ''))
  }, [offers])

  const matching = useMemo(() => {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
    return all.filter(({ host, model }) => {
      if (onlyFree && model.pricing.source !== FREE_PRICE.source) return false
      const text = `${model.name} ${model.id} ${host.name}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
  }, [all, typed, onlyFree])
  const rows = useMemo(() => (only ? matching.filter(({ host }) => host.id === only) : matching), [matching, only])

  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: () => 56, overscan: 10 })
  useEffect(() => void scroller.current?.scrollTo({ top: 0 }), [rows])

  const shown = offers?.find(({ host }) => host === only)
  const leftOut = (shown ? [shown] : (offers ?? [])).reduce((sum, offer) => sum + offer.leftOut, 0)

  return (
    <Modal title="Choose a model" onClose={onClose} width="max-w-4xl">
      <div className="flex h-[min(44rem,calc(100vh-8rem))] flex-col">
        <div className="space-y-2.5 border-b border-line px-5 py-3">
          <div className="flex items-center gap-2">
            <input
              autoFocus
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Search by name, such as “kimi” or “claude opus”"
              className="h-9 flex-1 rounded-lg border border-line bg-panel px-3 text-[13.5px] outline-none focus:border-accent"
            />
            <label className="flex items-center gap-1.5 px-1 text-[13px]">
              <input type="checkbox" className="accent-[var(--c-accent)]" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />
              Free only
            </label>
            <IconButton title="Ask the hosts again" onClick={() => void load(true)} disabled={!offers && !problem}>
              <RefreshCw size={14} />
            </IconButton>
          </div>
          {offers && (
            <div className="flex flex-wrap gap-1.5">
              <Filter on={only === null} onClick={() => setOnly(null)} label="All" count={matching.length} />
              {offers.map(({ host: id }) => (
                <Filter key={id} on={only === id} onClick={() => setOnly(id)} label={hostBy(id).name} count={matching.filter(({ host }) => host.id === id).length} />
              ))}
            </div>
          )}
          {shown && <About host={hostBy(shown.host)} status={shown.status} />}
        </div>
        {problem && <Padded level="error" text={`The lists did not come: ${problem}`} />}
        {(shown ? [shown] : (offers ?? [])).map((offer) => offer.problem && <Padded key={offer.host} level="warn" text={offer.problem} />)}
        {!offers && !problem && (
          <div className="flex items-center gap-2 px-5 py-4 text-[13px] text-muted">
            <Spinner /> Asking the hosts for their models…
          </div>
        )}
        {offers && (
          <>
            <div className={clsx(COLUMNS, 'border-b border-line py-1.5 text-[11.5px] text-faint')}>
              <span>{rows.length === 1 ? '1 model' : `${rows.length} models`}, the newest first</span>
              <span className="text-right">Window</span>
              <span className="text-right">$ per million, in / out</span>
              <span>Run it in</span>
            </div>
            <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
              <div className="relative" style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map(({ index, start, size }) => {
                  const row = rows[index]!
                  return (
                    <div key={`${row.host.id} ${row.model.id}`} className={clsx(COLUMNS, 'absolute top-0 left-0 w-full border-b border-line/60')} style={{ height: size, transform: `translateY(${start}px)` }}>
                      <ModelRow {...row} profiles={profiles} isPicked={isPicked} full={full} onPick={onPick} />
                    </div>
                  )
                })}
              </div>
            </div>
            <div className="border-t border-line px-5 py-2 text-[12px] leading-snug text-muted">
              {full ?? (leftOut > 0 && `${leftOut} more are left out: they call no tools, write no text or answer only in batches, or nobody says what they do.`)}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

function ModelRow({ host, status, model, profiles, isPicked, full, onPick }: Row & Pick<ModelPickerProps, 'isPicked' | 'full' | 'onPick'> & { profiles: ModelProfile[] }) {
  const { name, id, contextWindow, pricing, until, deprecated, learns } = model
  const free = pricing.source === FREE_PRICE.source
  const noKey = missingKey(status, pricing)
  return (
    <>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13.5px] font-medium">{name}</span>
          <Badge>{host.name}</Badge>
          {free && <Badge tone="ok">free</Badge>}
          {learns && (
            <Badge tone="warn" title="Your prompts may be used for training.">
              learns
            </Badge>
          )}
          {(until || deprecated) && (
            <Badge tone="warn" title={until ? `${host.name} takes it away on that day.` : `${host.name} may take it away soon.`}>
              {until ? `until ${until}` : 'deprecated'}
            </Badge>
          )}
        </div>
        <div className="mt-0.5 truncate text-[11.5px] text-muted">
          <span className="font-mono">{id}</span>
          {noKey && (
            <span className="text-warn" title={noKey}>
              {' '}
              · needs {host.apiKeyEnv}
            </span>
          )}
        </div>
      </div>
      <span className="text-right text-[12.5px] tabular-nums">{formatTokens(contextWindow)}</span>
      <span className="text-right text-[12.5px] tabular-nums">{free ? '0' : pricing.source === VARYING_PRICE.source ? 'varies' : `${pricing.input} / ${pricing.output}`}</span>
      <span className="flex gap-1.5">
        {HARNESSES.map(({ engine, label }) => {
          const profile = profileFor(profiles, host, model, engine) ?? hostProfile(host, model, engine)
          const picked = isPicked(profile)
          const tooSmall = engine === 'claude-agent-sdk' && tooSmallForHarness(model)
          return (
            <Button
              key={engine}
              size="sm"
              variant={picked ? 'primary' : 'default'}
              aria-pressed={picked}
              aria-label={`${name} from ${host.name} in ${engine === 'builtin' ? 'CTB Code’s loop' : 'Claude Code’s harness'}`}
              title={tooSmall ? `Claude Code’s harness needs a window of ${CLAUDE_CODE_WINDOW.toLocaleString('en-US')} tokens.` : full && !picked ? full : undefined}
              disabled={tooSmall || (!!full && !picked)}
              onClick={() => onPick(profile)}
            >
              {picked ? <Check size={13} /> : <Plus size={13} />} {label}
            </Button>
          )
        })}
      </span>
    </>
  )
}

function Filter({ on, onClick, label, count }: { on: boolean; onClick(): void; label: string; count: number }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={clsx('rounded-full border px-2.5 py-0.5 text-[12.5px]', on ? 'border-accent/60 bg-accent-soft text-accent' : 'border-line bg-panel text-muted hover:border-line-strong hover:text-ink')}
    >
      {label} <span className="tabular-nums opacity-70">{count}</span>
    </button>
  )
}

/** What to know of a host before you pick one of its models. */
function About({ host, status }: { host: Host; status: ProviderStatus }) {
  return (
    <p className="text-[12.5px] leading-snug text-muted">
      {status.ok && !status.onlyFree ? status.detail : <span className="text-warn">{status.detail}</span>} {host.prices ?? (!status.onlyFree && `Its free models: ${host.free}.`)}
    </p>
  )
}

function Padded({ level, text }: { level: 'warn' | 'error'; text: string }) {
  return (
    <div className="px-5 pt-3">
      <Notice level={level} text={text} />
    </div>
  )
}
