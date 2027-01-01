import type { WireRequest, WireResponse, WireTap } from '../providers/wire'
import type { LaneHost } from './types'

// Shows every HTTP request that a lane sends itself in the inspector, and what
// came back.

/** `step`: which of the turn's requests it is, where the engine knows. */
export function traceWire(host: Pick<LaneHost, 'trace'>, step: () => number | undefined = () => undefined): WireTap {
  return {
    request: (request) => host.trace({ ...sentTo(request), step: step() }),
    response: (request, response) => host.trace({ ...cameBack(request, response), step: step() })
  }
}

type Entry = Parameters<LaneHost['trace']>[0]

function sentTo(request: WireRequest): Entry {
  const body = request.body as { messages?: unknown[]; tools?: unknown[] } | null
  const parts = [
    formatBytes(request.bytes),
    Array.isArray(body?.messages) ? `${body.messages.length} messages` : null,
    Array.isArray(body?.tools) ? `${body.tools.length} tools` : null
  ].filter(Boolean)
  return { kind: 'request', title: `${request.method} ${shortUrl(request.url)}`, summary: parts.join(' · '), data: request }
}

function cameBack(request: WireRequest, response: WireResponse): Entry {
  const kind = response.headers['content-type']?.includes('event-stream')
    ? 'Server-Sent Events'
    : response.headers['content-type']?.includes('ndjson')
      ? 'JSON lines'
      : 'JSON'
  return {
    kind: 'response',
    title: `HTTP ${response.status} from ${shortUrl(request.url)}`,
    summary: `${kind} · headers after ${Math.round(response.headersMs)} ms · done after ${Math.round(response.totalMs)} ms · ${formatBytes(response.bytes)}${response.truncated ? ' (capture truncated)' : ''}`,
    data: response,
    durationMs: response.totalMs
  }
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url)
    return u.host + u.pathname
  } catch {
    return url
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
