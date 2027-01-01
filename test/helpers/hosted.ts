import { vi } from 'vitest'

// Stands in for the hosted APIs that speak OpenAI's format, at their own
// addresses: a test says what each request gets for an answer.

export type Body = { messages: Array<{ role: string; content?: unknown; tool_calls?: Array<Record<string, any>> }>; tools?: unknown; reasoning_effort?: string }
export interface Asked {
  url: string
  headers: Headers
  body: Body
  /** Says when nobody waits for the answer any longer. */
  signal?: AbortSignal | null
}

/** Returns what it was asked. */
export function serve(answer: (asked: Asked, n: number) => Response | Promise<Response>): Asked[] {
  const all: Asked[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const asked = { url: String(input instanceof Request ? input.url : input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Body, signal: init?.signal }
    all.push(asked)
    return answer(asked, all.length)
  })
  return all
}

export const stream = (...chunks: unknown[]) =>
  new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
export const says = (content: string) => stream({ choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }] })
