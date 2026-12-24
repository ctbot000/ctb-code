// What goes out before your task: the first request of a turn in CTB Code's
// own loop and in Claude Code, part by part, counted by one local model's
// tokenizer. For the book's chapter on prompts (book/one-long-prompt.md):
//
//   node scripts/book-first-prompt.mjs <folder of a Claude Code lane>
//
// The loop's request is the recorded one of the run of 2026-12-24. Claude
// Code's is taken here: it is started in the lane's folder as CTB Code did in
// that run, with the same task, against a server of our own that keeps the
// request and refuses it. (Since then a lane also gets projectOnlySettings.)
// It holds whatever instructions and notes Claude Code finds
// on this computer, so only the sizes of its parts are written down.
// Writes book/data/first-prompt.json.
import { createServer } from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { harnessEnv } from '../src/main/env.ts'

const OLLAMA = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434'
const FILE = 'book/data/first-prompt.json'
const RUN = 'docs/sessions/2026-12-24-spelling-words.json'
/** A window too small for Claude Code's first prompt, but large enough for it without your message. */
const SMALLER = 16384

const folder = process.argv[2]
if (!folder) {
  console.error('Usage: node scripts/book-first-prompt.mjs <folder of a Claude Code lane>')
  process.exit(1)
}

const run = JSON.parse(readFileSync(RUN, 'utf8'))
const lane = run.session.lanes.find((l) => l.profile.model.startsWith('ornith') && l.profile.engine === 'builtin')
const loop = lane.trace.find((entry) => entry.kind === 'request' && entry.step === 1).data.body
const { model, options } = loop
// The published session has ~ for the home folder. Put back, the prompt is as long as it was.
const [system, task] = ['system', 'user'].map((role) => loop.messages.find((m) => m.role === role).content.replaceAll('~/', `${homedir()}/`))

/** How long a prompt is, by the server's own count, with the model's chat template around it. */
async function count(tools, messages, { window = options.num_ctx, truncate = false } = {}) {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    body: JSON.stringify({ model, messages, tools, think: true, stream: false, truncate, options: { num_ctx: window, num_predict: 1 } })
  })
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status} ${await res.text()}`)
  return (await res.json()).prompt_eval_count
}

const says = (role) => (content) => ({ role, content })
const [asSystem, asUser] = [says('system'), says('user')]

/** The tokens each part adds, from prompts that grow by one part at a time (so each is read on from the last). */
async function measure({ tools, instructions, notes, reminders, after }) {
  // One word stands in for your message, since a prompt needs one.
  const frame = await count([], [asUser('x')])
  const withTools = await count(tools, [asUser('x')])
  const withInstructions = await count(tools, [asSystem(instructions), asUser('x')])
  const parts = [
    { title: 'Tools', tokens: withTools - frame, count: tools.length },
    { title: 'Instructions', tokens: withInstructions - withTools }
  ]
  const withAfter = after ? await count(tools, [asSystem(instructions + after), asUser('x')]) : withInstructions
  const withNotes = notes ? await count(tools, [asSystem(instructions), asUser(notes)]) : withInstructions
  if (notes) parts.push({ title: 'Personal notes', tokens: withNotes - withInstructions, yours: true })
  const withTask = await count(tools, [asSystem(instructions), asUser((notes ?? '') + task)])
  // What the template puts around the messages goes with the task.
  parts.push({ title: 'Your task', tokens: withTask - withNotes + frame, yours: true })
  if (!after) return { parts, total: withTask }
  // What becomes of the prompt as it is sent. When it fits, the second system message is left out: the model's own chat
  // template writes only those at the start. When it does not fit, Ollama shortens it, unless it is told not to: it keeps
  // the system messages and the last message, and drops others from the front (chatPrompt in its server/prompt.go).
  // Here the one it drops is yours.
  const whole = [asSystem(instructions), asUser(notes + reminders + task), asSystem(after)]
  const read = await count(tools, whole)
  const kept = await count(tools, whole, { window: SMALLER, truncate: true })
  parts.push({ title: 'Skills and reminders', tokens: read - withTask + withAfter - withInstructions })
  return { parts, total: read + withAfter - withInstructions, read, kept }
}

/** Claude Code's first request with tools, as it sends it to a server of its own choosing. */
async function claudeCode() {
  let first
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      if (req.url.startsWith('/v1/messages') && !req.url.includes('count_tokens')) {
        const request = JSON.parse(body)
        if (request.tools?.length) first ??= request
      }
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'only recorded' } }))
    })
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  // As the lane started it then (src/main/engines/claude-agent-sdk.ts): what it may do and ask decides which tools it has.
  const env = harnessEnv({
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    ANTHROPIC_AUTH_TOKEN: 'ollama',
    ANTHROPIC_API_KEY: '',
    ...Object.fromEntries(['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL'].map((name) => [name, model])),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
  })
  const options = {
    cwd: folder,
    model,
    env,
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
    canUseTool: async () => ({ behavior: 'deny', message: 'Nothing is run here.' }),
    settingSources: ['project', 'local'],
    systemPrompt: { type: 'preset', preset: 'claude_code' },
    persistSession: false
  }
  let version
  let done
  const over = new Promise((resolve) => (done = resolve))
  // Kept open like a lane's input: a callback for permissions needs it.
  async function* input() {
    yield { type: 'user', message: { role: 'user', content: task }, parent_tool_use_id: null }
    await over
  }
  const messages = query({ prompt: input(), options })
  for await (const message of messages) {
    if (message.type === 'system' && message.subtype === 'init') version = message.claude_code_version
    if (message.type === 'result') break
  }
  done()
  server.close()
  // Your message holds the notes, some reminders and the task, and a second system message comes after it.
  if (first.messages.map((m) => m.role).join() !== 'user,system') throw new Error(`Not the messages this script knows: ${first.messages.map((m) => m.role)}`)
  const [yours, after] = first.messages.map((m) => (typeof m.content === 'string' ? [m.content] : m.content.map((block) => block.text ?? '')))
  const personal = (text) => /\bContents of .*(CLAUDE|MEMORY)\.md/.test(text)
  return {
    version,
    tools: first.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })),
    // Joined as Ollama joins them (anthropic/anthropic.go).
    instructions: first.system.map((block) => block.text).join(''),
    notes: yours.filter(personal).join(''),
    reminders: yours.filter((text) => text !== task && !personal(text)).join(''),
    after: after.join('')
  }
}

const other = await claudeCode()
const own = await measure({ tools: loop.tools, instructions: system })
const counted = lane.items.find((item) => item.kind === 'step').promptTokens
if (own.total !== counted) throw new Error(`The loop's request comes to ${own.total} tokens here, and came to ${counted} in the run`)
const claude = await measure(other)
const captured = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
const data = {
  note: 'Written by scripts/book-first-prompt.mjs. Only sizes: the notes themselves are private.',
  model,
  captured: `${captured} (KST)`,
  harnesses: [
    { name: "CTB Code's own loop", ...own },
    { name: `Claude Code ${other.version}`, ...claude }
  ]
}
writeFileSync(FILE, `${JSON.stringify(data, null, 1)}\n`)
for (const h of data.harnesses) console.log(h.name, h.total, h.parts.map((p) => `${p.title} ${p.tokens}`).join(' · '), h.kept ? `read when it fits: ${h.read}, when it does not: ${h.kept}` : '')
process.exit(0)
