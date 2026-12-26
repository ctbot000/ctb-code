// One lane at a time on a model of your own.
//
// A local server answers one request at a time. Two lanes on one model then
// wait for each other at every step: both take about as long as the two
// together, and neither's time says how long it worked. In the fourth scored
// run one waited 18 of its 71 minutes that way. One after the other, the
// first is done sooner, the second no later, and each one's time is its own.

interface Place {
  /** Who it is, for those behind. */
  who: string
  /** Its turn has come. */
  start(): void
  /** Another one is before it. */
  behind(who: string): void
}

export class ModelQueue {
  /** By model: the one that has it, and those that wait for it, in order. */
  private readonly lines = new Map<string, Place[]>()

  /**
   * Wait for a model. Resolves, once it is free, with a function that gives it
   * back; `behind` hears whom it waits for, now and when that changes.
   */
  async enter(model: string, who: string, behind: (who: string) => void, signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted()
    const line = this.lines.get(model) ?? []
    this.lines.set(model, line)
    let place!: Place
    const leave = () => {
      const i = line.indexOf(place)
      if (i < 0) return
      line.splice(i, 1)
      if (!line.length) this.lines.delete(model)
      else if (i === 0) line[0]!.start()
      else if (i < line.length) line[i]!.behind(line[i - 1]!.who)
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        leave()
        reject(signal.reason)
      }
      place = {
        who,
        behind,
        start: () => {
          signal.removeEventListener('abort', onAbort)
          resolve()
        }
      }
      line.push(place)
      if (line.length === 1) return resolve()
      signal.addEventListener('abort', onAbort, { once: true })
      behind(line.at(-2)!.who)
    })
    return leave
  }
}
