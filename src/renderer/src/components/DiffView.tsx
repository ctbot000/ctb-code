import clsx from 'clsx'
import { memo } from 'react'

// A unified diff, coloured: what an edit (or a whole lane) changed.

export const DiffView = memo(function DiffView({ patch, className }: { patch: string; className?: string }) {
  if (!patch.trim()) return <div className="p-3 text-[12.5px] text-muted">No changes.</div>
  const lines = patch.replace(/\n$/, '').split('\n')
  return (
    <div className={clsx('overflow-x-auto rounded-lg border border-line bg-code font-mono text-[12px] leading-[1.55]', className)}>
      <div className="min-w-max py-1">
        {lines.map((line, i) => {
          const header = /^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity|rename )/.test(line)
          const hunk = line.startsWith('@@')
          const add = !header && line.startsWith('+')
          const del = !header && line.startsWith('-')
          return (
            <div
              key={i}
              className={clsx(
                'px-3 whitespace-pre',
                header && 'pt-1 font-semibold text-ink',
                hunk && 'bg-info-soft/60 text-info',
                add && 'bg-ok-soft text-ok',
                del && 'bg-bad-soft text-bad',
                !header && !hunk && !add && !del && 'text-ink/80'
              )}
            >
              {line || ' '}
            </div>
          )
        })}
      </div>
    </div>
  )
})
