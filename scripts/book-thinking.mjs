// What thinking costs and what it buys, for the book's chapter on it
// (book/reasoning-and-effort.md), asked of a model running in Ollama on this
// computer:
//
//   node scripts/book-thinking.mjs [stretches] [replay] [questions]
//
// stretches  the tokens in each stretch of the thinking that ran out in the
//            run of 2026-12-24, and in the file it was for, by the model's
//            own tokenizer (seconds)
// replay     that same request, sent again as recorded but with thinking
//            off, and what came of it (minutes)
// questions  24 short questions, each asked with thinking off and on (about
//            ten minutes)
//
// Does all three when none is named, and keeps what it does not do again.
// Writes book/data/thinking.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { cutIntoStretches, spellingLines, wordProblem } from '../src/renderer/src/book/logic/thinking.ts'

const OLLAMA = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434'
const FILE = 'book/data/thinking.json'
const RUN = 'docs/sessions/2026-12-24-spelling-words.json'
const LIST = 'public/js/shared/spelling-words.js'

const run = JSON.parse(readFileSync(RUN, 'utf8'))
const lane = run.session.lanes.find((l) => l.profile.model.startsWith('ornith') && l.profile.engine === 'builtin')
const sent = lane.trace.find((entry) => entry.kind === 'request' && entry.step === 2).data.body
const { model } = sent
const thinking = lane.items.filter((item) => item.kind === 'thinking').at(-1).text

/** One chat request, read as it streams: what came, and the server's own counts. */
async function chat(body) {
  const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({ ...body, stream: true }) })
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status} ${await res.text()}`)
  const out = { thinking: '', text: '', calls: [], thinkingChunks: 0, chunks: 0 }
  let rest = ''
  for await (const bytes of res.body.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + bytes).split('\n')
    rest = lines.pop()
    for (const line of lines.filter(Boolean)) {
      const part = JSON.parse(line)
      if (part.error) throw new Error(`Ollama: ${part.error}`)
      if (part.message?.thinking) out.thinkingChunks++
      if (part.message?.thinking || part.message?.content) out.chunks++
      out.thinking += part.message?.thinking ?? ''
      out.text += part.message?.content ?? ''
      out.calls.push(...(part.message?.tool_calls ?? []).map((call) => ({ name: call.function.name, input: call.function.arguments })))
      if (part.done) Object.assign(out, { stop: part.done_reason, prompt: part.prompt_eval_count, tokens: part.eval_count, ms: Math.round((part.prompt_eval_duration + part.eval_duration) / 1e6) })
    }
  }
  return out
}

/** How many tokens a text is to the model. */
async function count(prompt) {
  const res = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    body: JSON.stringify({ model, prompt, raw: true, stream: false, options: { num_predict: 1, num_ctx: sent.options.num_ctx } })
  })
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status} ${await res.text()}`)
  return (await res.json()).prompt_eval_count
}

async function countStretches() {
  const stretches = []
  for (const stretch of cutIntoStretches(thinking)) stretches.push({ title: stretch.title, tokens: await count(stretch.text) })
  // The list as the other lane wrote it: the file this thinking was for.
  const file = Object.values(run.diffs)
    .flatMap((diff) => diff.patch.split('diff --git '))
    .find((part) => part.startsWith(`a/${LIST}`))
  const written = file.split('\n').filter((line) => /^\+(?!\+\+)/.test(line)).map((line) => line.slice(1)).join('\n')
  return { stretches, file: { lines: spellingLines(written).length, tokens: await count(written) } }
}

async function replay() {
  const out = await chat({ ...sent, think: false })
  const lists = out.calls.filter((call) => call.name === 'Write').map((call) => String(call.input.content ?? ''))
  const lines = lists.flatMap(spellingLines)
  const words = lines.map(([word]) => word)
  return {
    think: false,
    prompt: out.prompt,
    tokens: out.tokens,
    ms: out.ms,
    stop: out.stop,
    said: out.text,
    calls: out.calls.map((call) => ({ name: call.name, on: call.input.file_path ?? call.input.command ?? '', chars: JSON.stringify(call.input).length })),
    lines: lines.length,
    twice: words.filter((word, i) => words.indexOf(word) !== i),
    problems: lines.flatMap(([word, picture, sentence]) => (wordProblem(word, picture, sentence) ? [{ word, sentence, problem: wordProblem(word, picture, sentence) }] : [])),
    list: lines
  }
}

const CAPITALS = { Australia: 'Canberra', Canada: 'Ottawa', Brazil: 'Brasília', Morocco: 'Rabat', Vietnam: 'Hanoi', 'New Zealand': 'Wellington', Kazakhstan: 'Astana', Switzerland: 'Bern' }
const PRODUCTS = [[387, 46], [512, 73], [649, 28], [731, 59], [298, 84], [876, 37], [453, 92], [964, 65]]
const SIZES = [17, 22, 26, 31, 35, 41, 46, 52]
const THINGS =
  'ant bee bat cow hen owl pen key box bag map jam net van tap toy ice egg pie log leaf bear boat goat drum lamp door hand foot rock sand wind fire kite ring sock boot coat desk fork spoon plate table bench fence river beach cliff tiger zebra camel mouse horse sheep robin eagle shark crab snail spider'.split(' ')

function questions() {
  return [
    { kind: 'fact', title: 'Capital cities', items: Object.entries(CAPITALS).map(([country, city]) => ({ ask: `What is the capital of ${country}? Reply with its name only.`, answer: city })) },
    { kind: 'sum', title: 'Multiplying', items: PRODUCTS.map(([a, b]) => ({ ask: `What is ${a} × ${b}? Reply with the number only.`, answer: String(a * b) })) },
    {
      kind: 'count',
      title: 'Counting words',
      items: SIZES.map((size, i) => ({ ask: `How many words are in this list? Reply with the number only.\n\n${THINGS.slice(i, i + size).join(', ')}`, answer: String(size) }))
    }
  ]
}

const plain = (text) => text.normalize('NFD').replace(/[̀-ͯ,.*\s]/g, '').toLowerCase()

async function askAll() {
  const kinds = questions()
  for (const { items } of kinds) {
    for (const item of items) {
      for (const think of [false, true]) {
        const out = await chat({ model, think, keep_alive: '30m', messages: [{ role: 'user', content: item.ask }], options: { num_ctx: sent.options.num_ctx, num_predict: 4096, seed: 1 } })
        item[think ? 'on' : 'off'] = {
          said: out.text.trim(),
          right: plain(out.text) === plain(item.answer),
          tokens: out.tokens,
          ms: out.ms,
          ...(think ? { thinking: out.thinking.trim() } : {}),
          ...(out.stop === 'stop' ? {} : { stop: out.stop })
        }
        console.log(`${item.ask.split('\n')[0].slice(0, 60)} | ${think ? 'on ' : 'off'} | ${out.text.trim().slice(0, 40)} (${item.answer}) | ${out.tokens} tokens, ${out.ms} ms`)
      }
    }
  }
  return kinds
}

const parts = process.argv.slice(2)
const wants = (part) => !parts.length || parts.includes(part)
const data = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}
const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
Object.assign(data, { note: 'Recorded by scripts/book-thinking.mjs. Do not edit by hand.', model, ollama: (await (await fetch(`${OLLAMA}/api/version`)).json()).version, captured: `${day} (KST)` })
const save = () => writeFileSync(FILE, `${JSON.stringify(data, null, 1)}\n`)

if (wants('stretches')) {
  Object.assign(data, await countStretches())
  save()
  console.log(data.stretches, data.file)
}
if (wants('replay')) {
  data.replay = await replay()
  save()
  console.log({ ...data.replay, list: undefined })
}
if (wants('questions')) {
  data.questions = await askAll()
  save()
}
console.log(`Wrote ${FILE}`)
