import { describe, expect, it } from 'vitest'
import { ModelQueue } from '../src/main/model-queue'

// Lanes on one local model take turns. In the fourth scored run two of them
// shared a server that answers one request at a time, and one waited 18 of
// its 71 minutes for the other.

function setUp() {
  const queue = new ModelQueue()
  const log: string[] = []
  const enter = (who: string, model = 'ornith') => {
    const abort = new AbortController()
    const place = { leave: () => {}, stop: () => abort.abort(new Error(`${who} stopped`)) }
    void queue.enter(model, who, (ahead) => log.push(`${who} waits for ${ahead}`), abort.signal).then(
      (leave) => {
        log.push(`${who} starts`)
        place.leave = leave
      },
      (error: Error) => log.push(error.message)
    )
    return place
  }
  /** What happened since the last time. */
  const news = async () => {
    await new Promise((resolve) => setTimeout(resolve))
    return log.splice(0)
  }
  return { enter, news }
}

describe('lanes on one local model', () => {
  it('go one after the other, in the order they came', async () => {
    const { enter, news } = setUp()
    const [a, b, c] = [enter('A'), enter('B'), enter('C')]
    expect((await news()).sort()).toEqual(['A starts', 'B waits for A', 'C waits for B'])
    a.leave()
    expect(await news()).toEqual(['B starts'])
    // Leaving twice changes nothing.
    a.leave()
    expect(await news()).toEqual([])
    b.leave()
    expect(await news()).toEqual(['C starts'])
    c.leave()
    enter('D')
    expect(await news()).toEqual(['D starts'])
  })

  it('leave the line when they are interrupted', async () => {
    const { enter, news } = setUp()
    const [a, b, c] = [enter('A'), enter('B'), enter('C')]
    await news()
    b.stop()
    expect(await news()).toEqual(['C waits for A', 'B stopped'])
    a.leave()
    expect(await news()).toEqual(['C starts'])
    // Interrupted at work, a lane keeps the model until it says that it is done.
    c.stop()
    enter('D')
    expect(await news()).toEqual(['D waits for C'])
    c.leave()
    expect(await news()).toEqual(['D starts'])
  })

  it('do not wait for lanes on another model', async () => {
    const { enter, news } = setUp()
    enter('A')
    enter('B', 'gemma')
    expect(await news()).toEqual(['A starts', 'B starts'])
  })
})
