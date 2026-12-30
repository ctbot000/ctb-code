import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

// A server of your own that speaks Anthropic's format, for the real Claude
// Code to run on: it streams each answer as the Messages API does. The script
// picks the answer; asked for its models, it lists one. `at`: the port, for a
// server that comes back.

export interface ClaudeAnswer {
  text?: string
  /** A tool to call, by the name that Claude Code gives it. */
  call?: { name: string; input: Record<string, unknown> }
  /** The server goes away before this answer has ended. */
  breaks?: boolean
}

export interface MockAnthropic {
  url: string
  /** The requests that it was asked to answer. */
  requests: Array<Record<string, any>>
  close(): Promise<void>
}

export async function startMockAnthropic(script: (requestNumber: number) => ClaudeAnswer, at = 0): Promise<MockAnthropic> {
  const requests: MockAnthropic['requests'] = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const json = (status: number, body: object) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    if (req.url === '/v1/models') return json(200, { data: [{ id: 'mock-model' }] })
    if (!req.url!.startsWith('/v1/messages') || req.url!.includes('count_tokens')) return json(404, {})
    const body = JSON.parse(raw) as { model: string }
    requests.push(body)
    const { text, call, breaks } = script(requests.length)
    const send = (type: string, more: object = {}) => new Promise((sent) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`, sent))
    const block = async (index: number, content_block: object, delta: object) => {
      await send('content_block_start', { index, content_block })
      await send('content_block_delta', { index, delta })
      if (!breaks) await send('content_block_stop', { index })
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    await send('message_start', { message: { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1200, output_tokens: 1 } } })
    if (text) await block(0, { type: 'text', text: '' }, { type: 'text_delta', text })
    if (call) await block(text ? 1 : 0, { type: 'tool_use', id: `toolu_${Date.now()}`, name: call.name, input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(call.input) })
    if (breaks) return void close()
    await send('message_delta', { delta: { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 40 } })
    await send('message_stop')
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(at, '127.0.0.1', resolve))
  const close = () => {
    const closed = new Promise<void>((resolve) => server.close(() => resolve()))
    server.closeAllConnections()
    return closed
  }
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests, close }
}
