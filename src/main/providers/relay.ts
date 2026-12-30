import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { buffer } from 'node:stream/consumers'
import { pipeline } from 'node:stream/promises'
import { request } from 'undici'
import { patient } from './local-server'
import type { ServerWatch } from './server-watch'
import { ProviderError, wordsIn } from './types'

// Between Claude Code and a server of your own.
//
// Claude Code asks a server that does not answer eleven times, and then ends the
// turn. It can be told to go on for hours (CLAUDE_CODE_RETRY_WATCHDOG), but
// then it repeats for hours, too, what the server has refused, and says only at
// the end what the server's words were. So its lane talks to this relay, on this
// computer. The relay passes everything on as it is, both ways. Only when the
// server is away does it keep a request, until the server is back. To Claude
// Code that is a slow server, and for those it waits as long as it takes
// (NEVER_HANG_UP in ../engines/claude-code-lane.ts).
//
// What breaks in the middle of an answer breaks here, too: Claude Code knows
// best what to do about half an answer. Its next request is then kept.

export interface Relay {
  /** The address that Claude Code gets. */
  url: string
  /** What the server said when it last answered with an error. Claude Code keeps that to itself until it gives up. */
  complaint(): string | undefined
  close(): void
}

/** Headers about one connection. There are two here. */
const OF_A_CONNECTION = /^(host|connection|keep-alive|proxy-connection|transfer-encoding|content-length|te|trailer|upgrade|expect)$/

const passOn = (headers: IncomingHttpHeaders): IncomingHttpHeaders => Object.fromEntries(Object.entries(headers).filter(([name]) => !OF_A_CONNECTION.test(name)))

/** What llama.cpp's server says while it loads its model, or a proxy when nobody is behind it. */
const NOT_THERE = [502, 503, 504]

/** `gaveUp` hears of a server that is not worth waiting for. */
export async function openRelay(target: string, watch: ServerWatch, gaveUp: (error: ProviderError) => void): Promise<Relay> {
  const base = target.replace(/\/+$/, '')
  let complaint: string | undefined

  async function pass(req: IncomingMessage, res: ServerResponse, signal: AbortSignal): Promise<void> {
    const body = await buffer(req)
    const answer = await watch.patiently(async () => {
      for (;;) {
        const answer = await request(base + req.url, { method: req.method, headers: passOn(req.headers), body: body.length ? body : null, signal, dispatcher: patient })
        if (!NOT_THERE.includes(answer.statusCode) || !(await watch.outlast(signal))) return answer
        await answer.body.dump()
      }
    }, signal)
    res.writeHead(answer.statusCode, passOn(answer.headers))
    if (answer.statusCode < 400) return pipeline(answer.body, res)
    const said = Buffer.from(await answer.body.arrayBuffer())
    complaint = wordsIn(said.toString())
    res.end(said)
  }

  const address = () => `127.0.0.1:${(relay.address() as AddressInfo).port}`
  const relay = createServer((req, res) => {
    // Only Claude Code has business here. A web page that tries says where it is from, or has this address under a name of its own.
    if (req.headers.origin || req.headers.host !== address()) return void res.writeHead(403).end()
    const hungUp = new AbortController()
    res.once('close', () => hungUp.abort())
    pass(req, res, hungUp.signal).catch((error) => {
      if (error instanceof ProviderError) gaveUp(error)
      res.destroy()
    })
  })
  // Claude Code keeps its connection for the next request, however long a tool runs.
  relay.keepAliveTimeout = 0
  await new Promise<void>((resolve, reject) => relay.once('error', reject).listen(0, '127.0.0.1', resolve))
  relay.unref()
  return {
    url: `http://${address()}`,
    complaint: () => complaint,
    close: () => {
      relay.close()
      relay.closeAllConnections()
    }
  }
}
