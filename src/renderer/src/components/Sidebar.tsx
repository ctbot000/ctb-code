import clsx from 'clsx'
import { BookOpen, Library, Plus, Settings, Trash } from 'lucide-react'
import { basename, statusDot, timeAgo } from '../lib/format'
import { PROJECT_URL } from '../lib/recording'
import { useStore } from '../state/store'

// The left column, as in Claude Desktop: new session, your sessions, and the
// places that are not sessions (Learn, the book and Settings).

export function Sidebar() {
  const sessions = useStore((s) => s.sessions)
  const current = useStore((s) => (s.view === 'session' ? s.session?.id : undefined))
  const view = useStore((s) => s.view)
  const setView = useStore((s) => s.setView)
  const openSession = useStore((s) => s.openSession)
  const setSession = useStore((s) => s.setSession)
  const setError = useStore((s) => s.setError)
  const readOnly = useStore((s) => s.readOnly)

  const remove = async (id: string, title: string) => {
    if (!window.confirm(`Delete "${title}"?\n\nIts transcript is removed, and so are the worktrees or copies the lanes worked in (branches with commits are kept).`)) return
    try {
      const notes = await window.ctb.deleteSession(id)
      if (current === id) {
        setSession(null)
        setView('home')
      }
      if (notes.length) setError(notes.join('\n'))
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-sidebar">
      <div className={clsx('drag flex h-12 shrink-0 items-end px-4 pb-1.5', !readOnly && 'pl-[84px]')}>
        <span className="font-serif text-[17px] font-semibold tracking-tight">CTB Code</span>
      </div>
      {readOnly ? (
        <div className="px-4 pt-2 text-[12.5px] leading-snug text-muted">
          A recorded session, shown read-only.{' '}
          <a href={PROJECT_URL} target="_blank" rel="noreferrer" className="text-accent hover:underline">
            Get CTB Code
          </a>
        </div>
      ) : (
        <div className="px-2.5 pt-2">
          <button
            onClick={() => setView('home')}
            className={clsx(
              'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13.5px] font-medium hover:bg-hover',
              view === 'home' && 'bg-hover'
            )}
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-white">
              <Plus size={13} strokeWidth={2.5} />
            </span>
            New session
          </button>
        </div>
      )}

      <div className="mt-3 px-4 pb-1 text-[11.5px] font-medium tracking-wide text-faint">Sessions</div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
        {sessions.length === 0 && <div className="px-2.5 py-2 text-[12.5px] text-faint">No sessions yet.</div>}
        {sessions.map((session) => (
          <div
            key={session.id}
            className={clsx('group relative mb-0.5 rounded-lg px-2.5 py-2 hover:bg-hover', current === session.id && 'bg-hover')}
          >
            <button onClick={() => void openSession(session.id)} className="block w-full text-left">
              <div className="truncate pr-5 text-[13.5px]">{session.title}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-faint">
                <span className="flex gap-0.5">
                  {session.lanes.map((lane) => (
                    <span key={lane.id} title={`${lane.label}: ${lane.status}`} className={clsx('h-1.5 w-1.5 rounded-full', statusDot(lane.status))} />
                  ))}
                </span>
                <span className="truncate">{basename(session.folder)}</span>
                <span>·</span>
                <span className="shrink-0">{timeAgo(session.updatedAt)}</span>
              </div>
            </button>
            {!readOnly && (
              <button
                title="Delete session"
                onClick={() => void remove(session.id, session.title)}
                className="absolute top-2 right-1.5 hidden rounded p-1 text-faint group-hover:block hover:bg-panel hover:text-bad"
              >
                <Trash size={13} />
              </button>
            )}
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-2.5">
        <NavButton active={view === 'learn'} onClick={() => setView('learn')} icon={<BookOpen size={15} />} label="Learn how it works" />
        <NavButton active={view === 'book'} onClick={() => setView('book')} icon={<Library size={15} />} label="CTB Code Internal" />
        {!readOnly && <NavButton active={view === 'settings'} onClick={() => setView('settings')} icon={<Settings size={15} />} label="Settings" />}
      </div>
    </aside>
  )
}

function NavButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button onClick={onClick} className={clsx('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-muted hover:bg-hover hover:text-ink', active && 'bg-hover text-ink')}>
      {icon}
      {label}
    </button>
  )
}
