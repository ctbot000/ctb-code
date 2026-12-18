import { X } from 'lucide-react'
import { useEffect } from 'react'
import { useStore } from '../state/store'
import { Book } from './Book'
import { Learn } from './Learn'
import { NewSession } from './NewSession'
import { SessionView } from './SessionView'
import { SettingsView } from './SettingsView'
import { Sidebar } from './Sidebar'

export function App() {
  const view = useStore((s) => s.view)
  const error = useStore((s) => s.error)
  const init = useStore((s) => s.init)
  const setError = useStore((s) => s.setError)

  useEffect(() => {
    init().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [init, setError])

  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        {view === 'home' && <NewSession />}
        {view === 'session' && <SessionView />}
        {view === 'learn' && <Learn />}
        {view === 'book' && <Book />}
        {view === 'settings' && <SettingsView />}
      </main>
      {error && (
        <div className="fixed right-5 bottom-5 z-50 flex max-w-md items-start gap-3 rounded-xl border border-bad/40 bg-bad-soft px-4 py-3 text-[13px] text-bad shadow-lg">
          <div className="min-w-0 flex-1 whitespace-pre-wrap">{error}</div>
          <button onClick={() => setError(null)} title="Dismiss" className="shrink-0">
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  )
}
