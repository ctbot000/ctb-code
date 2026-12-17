import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './components/App'
import { recordingApi, type Recording } from './lib/recording'
import { useStore } from './state/store'
import './styles.css'

// The session viewer: a recorded session on a web page, drawn by the app's
// own components. It loads the recording next to it (session.json), hands
// the components a window.ctb that serves it, and opens it read-only.

const media = window.matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => document.documentElement.classList.toggle('dark', media.matches)
applyTheme()
media.addEventListener('change', applyTheme)

async function main(): Promise<void> {
  const response = await fetch('session.json')
  if (!response.ok) throw new Error(`Could not load the recording (HTTP ${response.status}).`)
  const recording = (await response.json()) as Recording
  window.ctb = recordingApi(recording, (url) => window.open(url, '_blank', 'noopener,noreferrer'))
  useStore.setState({ readOnly: true })
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
  await useStore.getState().openSession(recording.session.id)
}

main().catch((error: unknown) => {
  document.getElementById('root')!.textContent = error instanceof Error ? error.message : String(error)
})
