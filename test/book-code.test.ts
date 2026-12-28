import { describe, expect, it } from 'vitest'
import { DEFAULT_PROFILES } from '@shared/models'
import type { ModelProfile } from '@shared/types'
import type { Block, Message } from '../src/main/agent/conversation'
import { AnthropicProvider } from '../src/main/providers/anthropic'
import { OllamaProvider } from '../src/main/providers/ollama'
import { OpenAIProvider } from '../src/main/providers/openai'
import type { Provider, ToolSpec } from '../src/main/providers/types'
import { TOOLS } from '../src/main/tools'
import { openPageTool } from '../src/main/tools/page'
import { toolSpec } from '../src/main/tools/types'
import { LOCAL } from './helpers/local-profiles'

// Two of the book's figures show what the code itself makes: the tools as a
// model is offered them, and one conversation as each provider is sent it.
// Their data is written from the code by these tests, as a snapshot, and they
// fail when the two no longer agree. To write it again:
//
//   npx vitest run test/book-code.test.ts -u

const json = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`

describe('the data that the book takes from the code', () => {
  it('has the tools as a lane offers them', async () => {
    const tools = [...TOOLS, openPageTool(() => Promise.reject(new Error('not opened here')))]
    await expect(json({ note: 'Written by test/book-code.test.ts from the code. Do not edit by hand.', tools: tools.map((tool) => ({ kind: tool.kind, ...toolSpec(tool) })) })).toMatchFileSnapshot(
      '../book/data/tools.json'
    )
  })

  it('has one conversation as the loop keeps it, and as each adapter sends it', async () => {
    const profile = (id: string) => DEFAULT_PROFILES.find((p) => p.id === id)!
    const [claude, glm] = [profile('claude-api-opus'), profile('glm-5.4')]

    // Ollama's adapter asks what the model can do before it sends anything.
    const show = async () => Response.json({ capabilities: ['completion', 'tools', 'thinking'], model_info: { 'qwen35.context_length': 262144 } })
    const ollama = new OllamaProvider(LOCAL.model, { host: LOCAL.baseUrl!, numCtx: LOCAL.contextWindow, fetch: show as typeof fetch })
    await ollama.prepare()

    const sent = (provider: Provider, p: ModelProfile, native?: unknown) => ({
      endpoint: provider.endpoint(),
      body: provider.buildBody({
        system: SYSTEM,
        messages: conversation(native ? { provider: provider.kind, model: p.model, message: native } : undefined),
        tools: [READ],
        maxTokens: p.maxOutputTokens,
        effort: p.effort
      })
    })
    await expect(
      json({
        note: 'Written by test/book-code.test.ts from the adapters in src/main/providers. Do not edit by hand.',
        neutral: { endpoint: 'The loop’s own', body: { system: SYSTEM, tools: [READ], messages: conversation() } },
        anthropic: sent(new AnthropicProvider(claude.model, { apiKey: 'none' }), claude, {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: THOUGHT, signature: 'EsgCCkYI…' },
            { type: 'tool_use', id: 'toolu_01', name: 'Read', input: { file_path: 'math.js' } }
          ]
        }),
        openai: sent(new OpenAIProvider(glm.model, { baseURL: 'https://api.z.ai/api/paas/v4', apiKey: 'none', flavor: 'zai' }), glm, {
          role: 'assistant',
          content: null,
          reasoning_content: THOUGHT,
          tool_calls: [{ id: 'call_01', type: 'function', function: { name: 'Read', arguments: '{"file_path":"math.js"}' } }]
        }),
        ollama: sent(ollama, LOCAL)
      })
    ).toMatchFileSnapshot('../book/data/wire.json')
  })
})

const SYSTEM = 'You are CTB Code, a coding agent.'
const THOUGHT = 'I should read the file before I change it.'
const READ: ToolSpec = {
  name: 'Read',
  description: 'Read a text file from the working directory.',
  inputSchema: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] }
}

/** You ask, the model thinks and calls Read, and the file comes back. `native` is the answer as its provider sent it. */
function conversation(native?: Extract<Message, { role: 'assistant' }>['native']): Message[] {
  const id = native?.provider === 'anthropic' ? 'toolu_01' : 'call_01'
  const answer: Block[] = [
    { type: 'thinking', text: THOUGHT },
    { type: 'tool_call', id, name: 'Read', input: { file_path: 'math.js' } }
  ]
  return [
    { role: 'user', blocks: [{ type: 'text', text: 'Fix the bug in math.js' }] },
    { role: 'assistant', blocks: answer, ...(native ? { native } : {}) },
    { role: 'user', blocks: [{ type: 'tool_result', callId: id, name: 'Read', content: '     1\tfunction add(a, b) {\n     2\t  return a - b\n     3\t}' }] }
  ]
}
