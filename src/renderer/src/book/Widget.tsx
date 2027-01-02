import { Component, lazy, Suspense, type ComponentType, type ErrorInfo, type LazyExoticComponent, type ReactNode } from 'react'
import { Spinner } from '../components/ui'
import { isWidgetName, type WidgetName } from './names'

// A chapter's ```widget block, drawn: the figure or tool it names, framed,
// with the block's text as its caption. Each loads on its own, the first
// time a page shows it, so a chapter costs only the figures it has.

const REGISTRY: Record<WidgetName, LazyExoticComponent<ComponentType>> = {
  'book-map': lazy(() => import('./widgets/BookMap')),
  'token-stream': lazy(() => import('./widgets/TokenStream')),
  tokenizer: lazy(() => import('./widgets/Tokenizer')),
  'next-token': lazy(() => import('./widgets/NextToken')),
  'token-walk': lazy(() => import('./widgets/TokenWalk')),
  'chat-template': lazy(() => import('./widgets/ChatTemplate')),
  resend: lazy(() => import('./widgets/Resend')),
  'turn-cost': lazy(() => import('./widgets/TurnCost')),
  'kv-cache': lazy(() => import('./widgets/KvCache')),
  'cache-timeline': lazy(() => import('./widgets/CacheTimeline')),
  'trim-sim': lazy(() => import('./widgets/TrimSim')),
  'window-overflow': lazy(() => import('./widgets/WindowOverflow')),
  'memory-fit': lazy(() => import('./widgets/MemoryFit')),
  'speed-limit': lazy(() => import('./widgets/SpeedLimit')),
  'slow-computer': lazy(() => import('./widgets/SlowComputer')),
  'who-waits': lazy(() => import('./widgets/WhoWaits')),
  'time-split': lazy(() => import('./widgets/TimeSplit')),
  'who-does-what': lazy(() => import('./widgets/WhoDoesWhat')),
  'loop-round': lazy(() => import('./widgets/LoopRound')),
  'tool-call-flow': lazy(() => import('./widgets/ToolCallFlow')),
  'call-parser': lazy(() => import('./widgets/CallParser')),
  'double-clip': lazy(() => import('./widgets/DoubleClip')),
  'edit-miss': lazy(() => import('./widgets/EditMiss')),
  'cut-off': lazy(() => import('./widgets/CutOff')),
  'tool-schemas': lazy(() => import('./widgets/ToolSchemas')),
  'permission-gate': lazy(() => import('./widgets/PermissionGate')),
  'turn-timeline': lazy(() => import('./widgets/TurnTimeline')),
  'cap-reminders': lazy(() => import('./widgets/CapReminders')),
  'first-prompt': lazy(() => import('./widgets/FirstPrompt')),
  'thinking-share': lazy(() => import('./widgets/ThinkingShare')),
  'think-or-not': lazy(() => import('./widgets/ThinkOrNot')),
  'thinking-stretches': lazy(() => import('./widgets/ThinkingStretches')),
  'hand-count': lazy(() => import('./widgets/HandCount')),
  'window-fill': lazy(() => import('./widgets/WindowFill')),
  'long-result': lazy(() => import('./widgets/LongResult')),
  'reread-map': lazy(() => import('./widgets/RereadMap')),
  'room-to-work': lazy(() => import('./widgets/RoomToWork')),
  'next-step': lazy(() => import('./widgets/NextStep')),
  'whole-function': lazy(() => import('./widgets/WholeFunction')),
  'wire-formats': lazy(() => import('./widgets/WireFormats')),
  'claude-code-protocol': lazy(() => import('./widgets/ClaudeCodeProtocol')),
  'token-path': lazy(() => import('./widgets/TokenPath')),
  'model-or-harness': lazy(() => import('./widgets/ModelOrHarness')),
  ranking: lazy(() => import('./widgets/Ranking')),
  'two-harnesses': lazy(() => import('./widgets/TwoHarnesses')),
  'streak-merge': lazy(() => import('./widgets/StreakMerge')),
  'hedge-finder': lazy(() => import('./widgets/HedgeFinder')),
  'type-or-set': lazy(() => import('./widgets/TypeOrSet')),
  'hidden-message': lazy(() => import('./widgets/HiddenMessage')),
  'bent-test': lazy(() => import('./widgets/BentTest')),
  'endless-round': lazy(() => import('./widgets/EndlessRound')),
  'rule-in-words': lazy(() => import('./widgets/RuleInWords')),
  particles: lazy(() => import('./widgets/Particles')),
  'test-verdict': lazy(() => import('./widgets/TestVerdict'))
}

export function Widget({ name, caption }: { name: string; caption: string }) {
  const Drawn = isWidgetName(name) ? REGISTRY[name] : undefined
  return (
    <figure data-widget={name} className="book-widget my-6 rounded-xl border border-line bg-panel p-4 text-[13px] leading-normal">
      {Drawn ? (
        <Boundary name={name}>
          <Suspense
            fallback={
              <div className="flex h-24 items-center justify-center text-faint">
                <Spinner />
              </div>
            }
          >
            <Drawn />
          </Suspense>
        </Boundary>
      ) : (
        <div className="text-bad">There is no figure called “{name}”.</div>
      )}
      {caption && <figcaption className="mt-3 border-t border-line pt-2 text-[12.5px] text-muted">{caption}</figcaption>}
    </figure>
  )
}

/** One broken figure says so, and leaves the rest of the page alone. */
class Boundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Figure "${this.props.name}" failed`, error, info.componentStack)
  }

  render() {
    if (this.state.error) return <div className="text-bad">This figure could not be drawn: {this.state.error.message}</div>
    return this.props.children
  }
}
