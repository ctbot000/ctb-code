import { create } from 'zustand'
import type { AppInfo, Connections } from '@shared/api'
import type { AppSettings, LaneEvent, LaneSnapshot, ModelProfile, ServerStatus, SessionSnapshot, SessionSummary } from '@shared/types'
import { applyLaneEvent } from '@shared/reduce'

// The renderer's state. The main process is the source of truth: we load a
// session snapshot once, then fold in the lane events it streams, using the
// same reducer as the main process (src/shared/reduce.ts).

export type View = 'home' | 'session' | 'book' | 'settings'
export type InspectorTab = 'loop' | 'trace' | 'context' | 'changes'

interface State {
  info: AppInfo | null
  settings: AppSettings | null
  sessions: SessionSummary[]
  session: SessionSnapshot | null
  view: View
  inspector: { laneId: string; tab: InspectorTab } | null
  /** Lanes the composer sends to (all of them when empty). */
  targets: string[]
  /** The book's chapter open (null: its contents). */
  bookChapter: string | null
  /** The heading to show in it, when a link named one. */
  bookHeading: { id: string } | null
  error: string | null
  /** A recorded session on the web (the session viewer): look, never run. */
  readOnly: boolean

  init(): Promise<void>
  setView(view: View): void
  openSession(id: string): Promise<void>
  reloadSession(): Promise<void>
  setSession(session: SessionSnapshot | null): void
  applyEvents(events: LaneEvent[]): void
  openInspector(laneId: string, tab?: InspectorTab): void
  closeInspector(): void
  toggleTarget(laneId: string): void
  setSettings(settings: AppSettings): void
  /** Puts a profile among yours, unless it is there. */
  keepProfile(profile: ModelProfile): Promise<void>
  /** Ask what can be reached, and take over what that changed in the settings. */
  /** Your servers whose answer is `known` are not asked. */
  checkConnections(known?: ServerStatus[]): Promise<Connections>
  openBook(chapter: string | null, heading?: string | null): void
  setError(error: string | null): void
}

/** Events that arrived before their session was loaded, replayed afterwards. */
let early: LaneEvent[] = []
let reloading = false
/** The profiles that are being added to yours. */
let keeping = Promise.resolve()

export const useStore = create<State>((set, get) => ({
  info: null,
  settings: null,
  sessions: [],
  session: null,
  view: 'home',
  inspector: null,
  targets: [],
  bookChapter: null,
  bookHeading: null,
  error: null,
  readOnly: false,

  async init() {
    const [info, settings, sessions] = await Promise.all([window.ctb.appInfo(), window.ctb.getSettings(), window.ctb.listSessions()])
    set({ info, settings, sessions })
    window.ctb.onSessionsChanged((list) => set({ sessions: list }))
    window.ctb.onLaneEvents((events) => get().applyEvents(events))
  },

  setView(view) {
    set({ view })
  },

  async openSession(id) {
    try {
      const session = await window.ctb.openSession(id)
      get().setSession(session)
      set({ view: 'session', inspector: null, targets: [] })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) })
    }
  },

  async reloadSession() {
    const current = get().session
    if (!current || reloading) return
    reloading = true
    try {
      const fresh = await window.ctb.openSession(current.id)
      if (get().session?.id === fresh.id) get().setSession(fresh)
    } finally {
      reloading = false
    }
  },

  setSession(session) {
    if (!session) return set({ session: null })
    // Replay anything that arrived while the snapshot was on its way.
    const replay = early.filter((e) => e.sessionId === session.id)
    early = early.filter((e) => e.sessionId !== session.id)
    set({ session: replay.length ? fold(session, replay).session : session })
  },

  applyEvents(events) {
    const session = get().session
    const mine = session ? events.filter((e) => e.sessionId === session.id) : []
    const others = events.filter((e) => e.sessionId !== session?.id)
    if (others.length) early = [...early, ...others].slice(-5000)
    if (!session || !mine.length) return
    const { session: next, gap } = fold(session, mine)
    set({ session: next })
    if (gap) void get().reloadSession()
  },

  openInspector(laneId, tab) {
    set((s) => ({ inspector: { laneId, tab: tab ?? s.inspector?.tab ?? 'loop' } }))
  },

  closeInspector() {
    set({ inspector: null })
  },

  toggleTarget(laneId) {
    const session = get().session
    if (!session) return
    const all = session.lanes.map((l) => l.id)
    const current = get().targets.length ? get().targets : all
    const next = current.includes(laneId) ? current.filter((id) => id !== laneId) : [...current, laneId]
    set({ targets: next.length === all.length ? [] : next })
  },

  setSettings(settings) {
    set({ settings })
  },

  keepProfile(profile) {
    // One after the other, so that each is put beside the last, and not in its place.
    keeping = keeping
      .then(async () => {
        const settings = await window.ctb.getSettings()
        if (settings.profiles.some((p) => p.id === profile.id)) return
        set({ settings: await window.ctb.setSettings({ ...settings, profiles: [...settings.profiles, profile] }) })
      })
      .catch((error: unknown) => set({ error: error instanceof Error ? error.message : String(error) }))
    return keeping
  },

  async checkConnections(known) {
    const found = await window.ctb.providerStatus(known)
    set({ settings: await window.ctb.getSettings() })
    return found
  },

  openBook(chapter, heading) {
    set({ view: 'book', bookChapter: chapter, bookHeading: heading ? { id: heading } : null })
  },

  setError(error) {
    set({ error })
  }
}))

/** Apply events in order. A missing sequence number means we lost one: reload. */
function fold(session: SessionSnapshot, events: LaneEvent[]): { session: SessionSnapshot; gap: boolean } {
  const lanes = new Map(session.lanes.map((lane) => [lane.id, lane]))
  let gap = false
  for (const event of events) {
    const lane = lanes.get(event.laneId)
    if (!lane) {
      gap = true // a lane we do not know yet (added elsewhere)
      continue
    }
    if (event.seq <= lane.seq) continue
    if ((event.from ?? event.seq) !== lane.seq + 1) {
      gap = true
      continue
    }
    lanes.set(lane.id, applyLaneEvent(lane, event.body, event.seq))
  }
  const next: LaneSnapshot[] = session.lanes.map((lane) => lanes.get(lane.id)!)
  return { session: { ...session, lanes: next }, gap }
}

export function useLane(laneId: string | undefined): LaneSnapshot | undefined {
  return useStore((s) => s.session?.lanes.find((l) => l.id === laneId))
}
