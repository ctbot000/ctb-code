import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

// A tiny OpenAI-compatible server for tests. It streams Chat Completions
// chunks like a real provider. By default it plays a fixed script:
//   - when the last message is a tool result: answer with text, done
//   - when the user asks to "run" something: call Bash
//   - otherwise: call Read on README.md
// so tests exercise the whole agent loop without a real model. A test can
// pass its own script instead, which picks each answer from the request.
// Asked for its models, it lists one. `at`: the port, for a server that comes
// back.

export interface MockServer {
  url: string
  requests: Array<Record<string, any>>
  /** What it lists, for a test to change. */
  models: Array<Record<string, unknown>>
  close(): Promise<void>
  /** Goes away at once, in the middle of its answers. */
  vanish(): Promise<void>
}

interface MockCall {
  name: string
  args: Record<string, unknown>
}

/** One answer: some text, and optionally tool calls. Or a refusal. */
export interface MockAnswer {
  /** What it thinks first, as `reasoning_content`. */
  thinking?: string
  text?: string
  call?: MockCall
  calls?: MockCall[]
  /** What the server says the prompt came to (1,200 unless told), and the answer (40). */
  promptTokens?: number
  outputTokens?: number
  /** How many of those it says went into thinking. */
  reasoningTokens?: number
  /** Cut off at a length limit: `length`, or the server's own word for it. */
  cut?: boolean | string
  /** Answer with this HTTP status and JSON body instead. With status 200, the body ends a stream that has begun. */
  error?: { status: number; body: unknown }
}

export type MockScript = (body: { messages?: Array<{ role: string; content?: unknown }> }, requestNumber: number) => MockAnswer

const defaultScript: MockScript = (body) => {
  const messages = body.messages ?? []
  const last = messages.at(-1)
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  if (last?.role === 'tool') return { text: 'All done: the tool worked.' }
  const run = typeof lastUser?.content === 'string' && /\brun\b/i.test(lastUser.content)
  return run
    ? { text: 'I will run a command.', call: { name: 'Bash', args: { command: 'echo mock-ran && echo ok', description: 'Print two words' } } }
    : { text: 'Let me read the README.', call: { name: 'Read', args: { file_path: 'README.md' } } }
}

function chunk(delta: Record<string, unknown>, finish: string | null = null): string {
  return `data: ${JSON.stringify({ id: 'chatcmpl-mock', object: 'chat.completion.chunk', model: 'mock-model', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
}

export async function startMockOpenAI(script: MockScript = defaultScript, interval = 15, at = 0): Promise<MockServer> {
  const requests: Array<Record<string, any>> = []
  const models: MockServer['models'] = [{ id: 'mock-model' }]
  const server: Server = createServer((req, res) => {
    if (!req.url!.endsWith('/chat/completions')) {
      const isList = req.method === 'GET' && req.url === '/v1/models'
      res.writeHead(isList ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(isList ? { data: models } : { error: { message: 'Not found' } }))
      return
    }
    let raw = ''
    req.on('data', (d) => (raw += d))
    req.on('end', () => {
      const body = JSON.parse(raw || '{}') as { messages?: Array<{ role: string; content?: unknown }> }
      requests.push(body)
      const answer = script(body, requests.length)
      if (answer.error && answer.error.status !== 200) {
        res.writeHead(answer.error.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.error.body))
        return
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      const out: string[] = [chunk({ role: 'assistant', content: '' })]
      if (answer.thinking) out.push(chunk({ reasoning_content: answer.thinking }))
      for (const word of (answer.text ?? '').split(/(?<= )/)) if (word) out.push(chunk({ content: word }))
      const calls = answer.calls ?? (answer.call ? [answer.call] : [])
      const cut = answer.cut === true ? 'length' : answer.cut
      if (answer.error) {
        out.push(`data: ${JSON.stringify(answer.error.body)}\n\n`)
      } else if (calls.length) {
        for (const [index, call] of calls.entries()) {
          const args = JSON.stringify(call.args)
          const id = `call_${requests.length}${index ? `_${index}` : ''}`
          out.push(chunk({ tool_calls: [{ index, id, type: 'function', function: { name: call.name, arguments: '' } }] }))
          // In small pieces, but a whole file in no more than fifty.
          const size = Math.max(8, Math.ceil(args.length / 50))
          for (let i = 0; i < args.length; i += size) out.push(chunk({ tool_calls: [{ index, function: { arguments: args.slice(i, i + size) } }] }))
        }
        out.push(chunk({}, cut || 'tool_calls'))
      } else {
        out.push(chunk({}, cut || 'stop'))
      }
      const [prompt, output] = [answer.promptTokens ?? 1200, answer.outputTokens ?? 40]
      const details = answer.reasoningTokens === undefined ? {} : { completion_tokens_details: { reasoning_tokens: answer.reasoningTokens } }
      out.push(`data: ${JSON.stringify({ id: 'chatcmpl-mock', object: 'chat.completion.chunk', model: 'mock-model', choices: [], usage: { prompt_tokens: prompt, completion_tokens: output, total_tokens: prompt + output, ...details } })}\n\n`)
      out.push('data: [DONE]\n\n')
      let i = 0
      const timer = setInterval(() => {
        if (i < out.length) res.write(out[i++])
        else {
          clearInterval(timer)
          res.end()
        }
      }, interval)
    })
  })
  await new Promise<void>((resolve) => server.listen(at, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const close = () => new Promise<void>((resolve) => server.close(() => resolve()))
  return {
    url: `http://127.0.0.1:${port}/v1`,
    requests,
    models,
    close,
    vanish: () => {
      const closed = close()
      server.closeAllConnections()
      return closed
    }
  }
}
