import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { buffer } from 'node:stream/consumers'
import { pipeline } from 'node:stream/promises'
import { request } from 'undici'
import { patient } from './local-server'
import type { ServerWatch } from './server-watch'
import { ProviderError, wordsIn } from './types'

// Between Claude Code and a server of your own, or one that wants no key.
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
//
// It also serves a hosted API that answers without a key (Kilo's free models).
// Claude Code cannot be told to send none: with no key of its own it would send
// your Claude login. So it gets one that means nothing, and the relay takes that
// out again, because a server may refuse a key that it does not know.

export interface Relay {
  /** The address that Claude Code gets. */
  url: string
  /** What is at that address, for the inspector. */
  what: string
  /** What the server said when it last answered with an error. Claude Code keeps that to itself until it gives up. */
  complaint(): string | undefined
  close(): void
}

/** Headers about one connection. There are two here. */
const OF_A_CONNECTION = /^(host|connection|keep-alive|proxy-connection|transfer-encoding|content-length|te|trailer|upgrade|expect)$/

const passOn = (headers: IncomingHttpHeaders): IncomingHttpHeaders => Object.fromEntries(Object.entries(headers).filter(([name]) => !OF_A_CONNECTION.test(name)))

/** What llama.cpp's server says while it loads its model, or a proxy when nobody is behind it. */
const NOT_THERE = [502, 503, 504]

/**
 * `watch` waits for a server of your own, and `gaveUp` hears of one that is not
 * worth waiting for. Without a `watch` the server is a hosted one that wants no
 * key.
 */
export async function openRelay(target: string, watch: ServerWatch | undefined, gaveUp: (error: ProviderError) => void): Promise<Relay> {
  const base = target.replace(/\/+$/, '')
  let complaint: string | undefined

  const here = await serveClaudeCode(async (req, res, signal) => {
    const body = await buffer(req)
    const headers = passOn(req.headers)
    // A compressed answer could not be read here, and an error has to be.
    if (!watch) for (const name of ['authorization', 'x-api-key', 'accept-encoding']) delete headers[name]
    const send = () => request(base + req.url, { method: req.method, headers, body: body.length ? body : null, signal, ...(watch && { dispatcher: patient }) })
    const sendPatiently = (watch: ServerWatch) =>
      watch.patiently(async () => {
        for (;;) {
          const answer = await send()
          if (!NOT_THERE.includes(answer.statusCode) || !(await watch.outlast(signal))) return answer
          await answer.body.dump()
        }
      }, signal)
    const answer = await (watch ? sendPatiently(watch) : send()).catch((error) => {
      if (error instanceof ProviderError) gaveUp(error)
      throw error
    })
    res.writeHead(answer.statusCode, passOn(answer.headers))
    if (answer.statusCode < 400) return pipeline(answer.body, res)
    const said = Buffer.from(await answer.body.arrayBuffer())
    complaint = wordsIn(said.toString())
    res.end(said)
  })
  const what = `a relay to ${target}, which ${watch ? 'keeps a request while that server is gone' : 'takes out the key that Claude Code always sends'}`
  return { ...here, what, complaint: () => complaint }
}

/** An address on this computer for Claude Code alone. The signal is for when it hangs up. An error breaks the connection, and Claude Code tries again. */
export async function serveClaudeCode(answer: (req: IncomingMessage, res: ServerResponse, signal: AbortSignal) => Promise<void>): Promise<Pick<Relay, 'url' | 'close'>> {
  const address = () => `127.0.0.1:${(server.address() as AddressInfo).port}`
  const server = createServer((req, res) => {
    // Only Claude Code has business here. A web page that tries says where it is from, or has this address under a name of its own.
    if (req.headers.origin || req.headers.host !== address()) return void res.writeHead(403).end()
    const hungUp = new AbortController()
    res.once('close', () => hungUp.abort())
    answer(req, res, hungUp.signal).catch(() => res.destroy())
  })
  // Claude Code keeps its connection for the next request, however long a tool runs.
  server.keepAliveTimeout = 0
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  server.unref()
  return {
    url: `http://${address()}`,
    close: () => {
      server.close()
      server.closeAllConnections()
    }
  }
}
