import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

// A stand-in for Ollama, over HTTP: what a model can do, making a copy of
// one, and a chat that says one word, or what a test has it say.

export interface MockOllama {
  url: string
  /** Every request but the questions about the server and its models. */
  requests: Array<{ path: string; body: Record<string, any> }>
  close(): Promise<void>
}

export interface MockModel {
  capabilities?: string[]
  maxContext?: number
  /** What its own settings say, as `ollama show --parameters` prints them. */
  parameters?: string
}

export async function startMockOllama(
  models: Record<string, MockModel>,
  version: unknown = { version: '0.40.22' },
  answer: (body: Record<string, any>) => { content?: string; tool_calls?: unknown[] } = () => ({ content: 'Hello.' }),
  /** Its port, for one that comes back. */
  at = 0
): Promise<MockOllama> {
  const requests: MockOllama['requests'] = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', (d) => (raw += d))
    req.on('end', () => {
      const reply = (status: number, body: unknown) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body) + '\n')
      const body = JSON.parse(raw || '{}') as Record<string, any>
      if (req.url === '/api/version') return version === null ? reply(404, { error: 'Unexpected endpoint' }) : reply(200, version)
      if (req.url === '/api/show') {
        const model = models[body.model as string]
        if (!model) return reply(404, { error: `model '${body.model}' not found` })
        const { capabilities = ['completion', 'tools'], maxContext = 262144, parameters } = model
        return reply(200, { capabilities, parameters, model_info: { 'general.architecture': 'qwen35', 'qwen35.context_length': maxContext } })
      }
      if (req.url === '/v1/models') return reply(200, { data: Object.keys(models).map((id) => ({ id })) })
      requests.push({ path: req.url!, body })
      if (req.url === '/api/create') return reply(200, { status: 'success' })
      if (req.url === '/api/chat') return reply(200, { model: body.model, message: { role: 'assistant', content: '', ...answer(body) }, done: true, done_reason: 'stop', prompt_eval_count: 900, eval_count: 3 })
      return reply(404, { error: 'not found' })
    })
  })
  await new Promise<void>((resolve) => server.listen(at, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve()))
  }
}
