// Next-token scores for the book's chapter on them (book/the-next-token.md),
// asked of a model running in Ollama on this computer:
//
//   node scripts/book-capture.mjs [model]      (default ornith-1.5:9b)
//
// For each unfinished sentence, the 20 likeliest next tokens; and for a line
// of code, a greedy continuation, token by token, with the 5 likeliest at
// each step. The prompts are sent raw, without the chat template, so the
// model simply continues the text. Writes book/data/next-token.json.
import { writeFileSync } from 'node:fs'

const OLLAMA = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434'
const model = process.argv[2] ?? 'ornith-1.5:9b'

const SENTENCES = [
  'You get 10 coins on the first day and 2 more for each day in a',
  'Miss a day, and your run starts again from',
  'A daily reward gives the player ten'
]
const WALK = { prompt: '// Coins for the daily reward: 10 on the first day, 2 more each day after.\nfunction dailyCoins(day) {\n  return', tokens: 16 }

async function generate(prompt, numPredict, top) {
  const res = await fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    body: JSON.stringify({ model, prompt, raw: true, stream: false, logprobs: true, top_logprobs: top, options: { num_predict: numPredict, temperature: 0 } })
  })
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status} ${await res.text()}`)
  return res.json()
}

const candidates = (entry) => entry.top_logprobs.map((c) => ({ token: c.token, logprob: Number(c.logprob.toFixed(5)) }))

const version = (await (await fetch(`${OLLAMA}/api/version`)).json()).version
const sentences = []
for (const prompt of SENTENCES) {
  const out = await generate(prompt, 1, 20)
  sentences.push({ prompt, promptTokens: out.prompt_eval_count, candidates: candidates(out.logprobs[0]) })
}
const walked = await generate(WALK.prompt, WALK.tokens, 5)
const walk = {
  prompt: WALK.prompt,
  steps: walked.logprobs.map((entry) => ({ token: entry.token, logprob: Number(entry.logprob.toFixed(5)), candidates: candidates(entry) }))
}

const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
const data = {
  note: 'Captured by scripts/book-capture.mjs. Do not edit by hand.',
  model,
  ollama: version,
  captured: `${day} (KST)`,
  options: 'raw prompt, temperature 0, top_logprobs 20 (sentences) and 5 (walk)',
  sentences,
  walk
}
writeFileSync('book/data/next-token.json', `${JSON.stringify(data, null, 1)}\n`)
console.log(`Wrote book/data/next-token.json (${model}, Ollama ${version})`)
