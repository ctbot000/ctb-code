// A fetch wrapper that records what actually goes over the wire.
//
// All three SDKs (Anthropic, OpenAI, Ollama) accept a custom `fetch`. Giving
// them this one lets the inspector show the exact HTTP request that left the
// machine (with API keys masked) and the raw bytes that came back — for a
// streaming call, the Server-Sent Events or JSON lines as the server wrote them.

export interface WireRequest {
  method: string
  url: string
  headers: Record<string, string>
  body: unknown
  bytes: number
}

export interface WireResponse {
  status: number
  headers: Record<string, string>
  /** Milliseconds from sending the request to receiving the response headers. */
  headersMs: number
  /** Milliseconds until the body was fully received. */
  totalMs: number
  /** The raw body text, cut at MAX_CAPTURE characters. */
  body: string
  truncated: boolean
  bytes: number
}

export interface WireTap {
  request(request: WireRequest): void
  response(request: WireRequest, response: WireResponse): void
}

const MAX_CAPTURE = 200_000
const SECRET_HEADERS = /^(authorization|x-api-key|api-key|cookie|proxy-authorization)$/i

export function maskSecret(value: string): string {
  const trimmed = value.replace(/^Bearer\s+/i, '')
  const tail = trimmed.length > 8 ? trimmed.slice(-4) : ''
  return (value.match(/^Bearer\s+/i) ? 'Bearer ' : '') + '••••••••' + tail
}

function headersToRecord(headers: ConstructorParameters<typeof Headers>[0] | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  new Headers(headers ?? {}).forEach((value, key) => {
    out[key] = SECRET_HEADERS.test(key) ? maskSecret(value) : value
  })
  return out
}

function parseBody(body: unknown): { body: unknown; bytes: number } {
  if (typeof body === 'string') {
    try {
      return { body: JSON.parse(body), bytes: Buffer.byteLength(body) }
    } catch {
      return { body, bytes: Buffer.byteLength(body) }
    }
  }
  if (body instanceof Uint8Array) {
    const text = new TextDecoder().decode(body)
    return parseBody(text)
  }
  return { body: body == null ? null : '[stream body]', bytes: 0 }
}

export function tracingFetch(tap: WireTap, base: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const parsed = parseBody(init?.body)
    const request: WireRequest = {
      method,
      url,
      headers: headersToRecord(init?.headers ?? (input instanceof Request ? input.headers : undefined)),
      body: parsed.body,
      bytes: parsed.bytes
    }
    tap.request(request)

    const started = performance.now()
    const response = await base(input, init)
    const headersMs = performance.now() - started
    const responseHeaders = headersToRecord(response.headers)

    if (!response.body) {
      tap.response(request, {
        status: response.status,
        headers: responseHeaders,
        headersMs,
        totalMs: headersMs,
        body: '',
        truncated: false,
        bytes: 0
      })
      return response
    }

    // Split the body in two: one branch for the SDK, one we read to record it.
    const [forCaller, forTrace] = response.body.tee()
    void (async () => {
      const reader = forTrace.getReader()
      const decoder = new TextDecoder()
      let text = ''
      let bytes = 0
      let truncated = false
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          bytes += value.byteLength
          // Keep reading past the cap (or the tee would buffer it all), but stop storing.
          if (text.length < MAX_CAPTURE) text += decoder.decode(value, { stream: true })
          else truncated = true
        }
      } catch {
        // Aborted or the connection dropped; record what arrived.
      }
      if (text.length > MAX_CAPTURE) {
        text = text.slice(0, MAX_CAPTURE)
        truncated = true
      }
      tap.response(request, {
        status: response.status,
        headers: responseHeaders,
        headersMs,
        totalMs: performance.now() - started,
        body: text,
        truncated,
        bytes
      })
    })()

    return new Response(forCaller, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers
    })
  }
}
