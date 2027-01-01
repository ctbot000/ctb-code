import clsx from 'clsx'
import { Info, OctagonX, TriangleExclamationPoint } from 'lucide-react'
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'

// Small building blocks shared by the views.

export function Button({
  variant = 'default',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'ghost' | 'danger'; size?: 'sm' | 'md' }) {
  return (
    <button
      {...props}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-9 px-3.5 text-[13.5px]',
        variant === 'primary' && 'bg-accent text-white hover:bg-accent-hover',
        variant === 'default' && 'border border-line bg-panel text-ink hover:bg-hover',
        variant === 'ghost' && 'text-muted hover:bg-hover hover:text-ink',
        variant === 'danger' && 'border border-line bg-panel text-bad hover:bg-bad-soft',
        className
      )}
    />
  )
}

export function IconButton({
  title,
  active,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { title: string; active?: boolean }) {
  return (
    <button
      {...props}
      title={title}
      aria-label={title}
      className={clsx(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-40',
        active ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-hover hover:text-ink',
        className
      )}
    >
      {children}
    </button>
  )
}

export function Badge({ tone = 'neutral', children, title, className }: { tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'bad' | 'info'; children: ReactNode; title?: string; className?: string }) {
  return (
    <span
      title={title}
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-px text-[11px] font-medium whitespace-nowrap',
        tone === 'neutral' && 'bg-subtle text-muted ring-1 ring-line',
        tone === 'accent' && 'bg-accent-soft text-accent',
        tone === 'ok' && 'bg-ok-soft text-ok',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'bad' && 'bg-bad-soft text-bad',
        tone === 'info' && 'bg-info-soft text-info',
        className
      )}
    >
      {children}
    </span>
  )
}

/** A remark of the app itself, not of a model. */
export function Notice({ level, text }: { level: 'info' | 'warn' | 'error'; text: string }) {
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

/** A dropdown menu opened by a trigger button. */
export function Menu({ trigger, children, align = 'right' }: { trigger: (open: () => void) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      {trigger(() => setOpen((o) => !o))}
      {open && (
        <div
          className={clsx(
            'absolute top-full z-40 mt-1 max-h-[calc(100vh-6rem)] w-max max-w-80 min-w-52 overflow-y-auto rounded-xl border border-line bg-panel py-1 shadow-lg shadow-black/10',
            align === 'right' ? 'right-0' : 'left-0'
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export function MenuItem({ icon, children, onClick, danger, hint }: { icon?: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean; hint?: string }) {
  return (
    <button
      onClick={onClick}
      className={clsx('flex w-full items-start gap-2.5 px-3 py-1.5 text-left text-[13px] hover:bg-hover', danger ? 'text-bad' : 'text-ink')}
    >
      {icon && <span className="mt-0.5 text-muted">{icon}</span>}
      <span className="min-w-0">
        <span className="block">{children}</span>
        {hint && <span className="block text-[11.5px] text-muted">{hint}</span>}
      </span>
    </button>
  )
}

export function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={clsx('flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-2xl', wide ? 'max-w-[min(1400px,96vw)]' : 'max-w-2xl')}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="text-[15px] font-semibold">{title}</div>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-muted hover:bg-hover">
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      </div>
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <span className={clsx('inline-block h-3 w-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent', className)} />
}

/** Text that may be long: shows the first lines, expands on demand. */
export function Clipped({ text, lines = 14, className }: { text: string; lines?: number; className?: string }) {
  const [open, setOpen] = useState(false)
  const all = text.split('\n')
  const long = all.length > lines || text.length > 4000
  const shown = open || !long ? text : all.slice(0, lines).join('\n').slice(0, 4000)
  return (
    <div className={className}>
      <pre className="overflow-x-auto font-mono text-[12px] leading-[1.5] whitespace-pre-wrap break-words">{shown}</pre>
      {long && (
        <button onClick={() => setOpen(!open)} className="mt-1 text-[12px] text-accent hover:underline">
          {open ? 'Show less' : `Show all ${all.length} lines`}
        </button>
      )}
    </div>
  )
}
