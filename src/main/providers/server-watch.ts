import { setTimeout as sleep } from 'node:timers/promises'
import { roughly } from '@shared/duration'
import { absenceOf, type Absence, type Address } from './own-servers'
import { ProviderError } from './types'

// A server of your own that goes away in the middle of the work.
//
// When a hosted API does not answer, it is back in a moment, or it is down and
// somebody is at work on it, so a program may give up. A computer of your own
// falls asleep, or is carried to another room, and no other has its model. In
// the seventh scored run two of them slept. One lane gave up after 56 seconds,
// one after seven and a half minutes, and one never began, while their servers
// still had all that they had read. So a lane waits for such a server for as
// long as it takes. It says what it waits for, and goes on by itself. You can
// stop it at any time.

/** The lane that waits. */
export interface Waiting {
  notice(level: 'info' | 'warn', text: string): void
  /** Which server the lane waits for (null: for none any more). */
  setAway(server: string | null): void
}

/** How long before a server that gave no answer is asked again, in milliseconds. */
const ASK_AGAIN = 5000
/** How often in a row a server may be gone from a computer that is on. More often, and it is the request that it does not survive. */
const GONE_AT_MOST = 3

interface Wait {
  over: Promise<void>
  stop: AbortController
  /** How many requests are in it. A subagent may lose one at the same time. */
  requests: number
  since: number
}

export class ServerWatch {
  private waited = 0
  private wait: Wait | null = null
  /** How often in a row it was gone from a computer that was on, with no request answered in between. */
  private gone = 0

  constructor(
    private readonly server: Address,
    private readonly lane: Waiting
  ) {}

  get name(): string {
    return this.server.name
  }

  /** How long the lane has waited for it so far, in milliseconds. */
  get awayMs(): number {
    return this.waited + (this.wait ? performance.now() - this.wait.since : 0)
  }

  /**
   * Has the server do some work, and do it again if it went away meanwhile,
   * once it is back. `lost` hears at once that what came so far is void.
   */
  async patiently<T>(work: () => Promise<T>, signal: AbortSignal, lost?: () => void): Promise<T> {
    for (;;) {
      try {
        const done = await work()
        this.gone = 0
        return done
      } catch (error) {
        // A server that refuses a request is there.
        if (signal.aborted || (error instanceof ProviderError && !error.retryable)) throw error
        lost?.()
        if (!(await this.outlast(signal))) throw error
      }
    }
  }

  /** Waits for as long as the server is away, and says whether it was. */
  async outlast(signal: AbortSignal): Promise<boolean> {
    if (!this.wait) {
      const absence = await absenceOf(this.server)
      signal.throwIfAborted()
      if (!absence) return false
      this.wait ??= this.begin(absence)
    }
    // Requests that were lost together wait together.
    const { wait } = this
    wait.requests++
    try {
      await unlessAborted(wait.over, signal)
    } finally {
      if (!--wait.requests) this.end(wait)
    }
    return true
  }

  private begin(absence: Absence): Wait {
    if (absence.computerIsOn && ++this.gone > GONE_AT_MOST) {
      this.gone = 0
      throw new ProviderError(
        `${this.server.name} lost this request ${GONE_AT_MOST + 1} times in a row: each time its server was gone, or not ready, while the computer was on. So this lane does not send it again.`,
        'The request may be more than the server survives, for lack of memory, say. Its own log should tell.'
      )
    }
    this.lane.setAway(this.server.name)
    const stop = new AbortController()
    return { over: this.untilItAnswers(absence, stop.signal), stop, requests: 0, since: performance.now() }
  }

  private end(wait: Wait): void {
    this.waited += performance.now() - wait.since
    this.wait = null
    wait.stop.abort()
    this.lane.setAway(null)
  }

  private async untilItAnswers(absence: Absence | null, signal: AbortSignal): Promise<void> {
    const since = Date.now()
    for (let said = ''; absence; absence = await absenceOf(this.server)) {
      signal.throwIfAborted()
      if (absence.detail !== said) this.lane.notice('warn', `${absence.detail} This lane waits for it, and then goes on by itself.`)
      said = absence.detail
      await sleep(ASK_AGAIN, undefined, { signal })
    }
    signal.throwIfAborted()
    this.lane.notice('info', `${this.server.name} is back after ${roughly(Date.now() - since)}. The lane goes on.`)
  }
}

/** What a promise comes to, or the signal's reason as soon as that aborts. */
function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    void promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}
