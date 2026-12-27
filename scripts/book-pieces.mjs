// Does a function that the reads cut in two come out broken? For the book's
// chapter on long tasks (book/context-for-a-long-task.md), asked of the model
// of the turn of 2026-12-27, running in Ollama on this computer:
//
//   node scripts/book-pieces.mjs
//
// At request 30 of that turn the model wrote js/adddle-game.js after three
// other games of the project. Its prompt had their submitAnswer only in
// pieces, since each read had ended or begun inside it. Here that request is
// sent again with the model's own answer up to the first line of its
// submitAnswer, and it writes the rest of the function:
//
// pieces  with the prompt as it was
// whole   with the same reads, but ending between two functions
//
// Each one is then run, among the names that its file has: with a right
// answer, a wrong one, and none. Does every try that is missing, eight of each
// (about ten minutes), and writes book/data/pieces.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'

const OLLAMA = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434'
const FILE = 'book/data/pieces.json'
const RUN = 'docs/sessions/2026-12-27-addition-speed-game.json'
const AT = 30
const TRIES = 8
const HEAD = '  function submitAnswer(value) {\n'
/** The last line before submitAnswer in each game that it had read, where a read could have ended. */
export const ENDS = { 'js/beat-game.js': 437, 'js/quiz-game.js': 419, 'js/speed-game.js': 424 }

/** The turn up to the request: what it was sent, whole, with the answer it got, and the files as it had read them. */
export function turnAt(recording) {
  const lane = recording.session.lanes[0]
  const own = `${lane.workdir}/`
  const files = {}
  const results = []
  const answer = { thinking: '', text: '', call: null }
  let logic = ''
  let step = 0
  for (const item of lane.items) {
    if (item.kind === 'step') step = item.step
    else if (step < AT && item.kind === 'tool') {
      results.push(String(item.result ?? ''))
      if (item.name === 'Read') {
        const lines = (files[item.input.file_path.replace(own, '')] ??= [])
        for (const [, n, text] of results.at(-1).matchAll(/^ *(\d+)\t(.*)$/gm)) lines[n - 1] = text
      }
    } else if (step === AT && item.kind === 'thinking') answer.thinking += item.text
    else if (step === AT && item.kind === 'assistant') answer.text += item.text
    else if (step === AT && item.kind === 'tool') answer.call = item.input
  }
  // The trace cuts long texts short: the transcript has them whole.
  const { body } = lane.trace.find((entry) => entry.kind === 'request' && entry.step === AT).data
  const messages = body.messages.map((m) => {
    const whole = m.role === 'tool' && m.content.length > 10_000 ? results.findLast((r) => r.startsWith(m.content.slice(0, 4000))) : undefined
    return { ...m, content: whole ?? m.content }
  })
  // The logic of its game, as the turn left it: a new file, so all of its patch.
  const patch = recording.diffs[lane.id].patch.split(/^diff --git /m).find((p) => p.startsWith('a/js/adddle.js '))
  logic = patch.split('\n').filter((line) => /^\+(?!\+\+)/.test(line)).map((line) => line.slice(1)).join('\n')
  return { body: { ...body, messages }, answer, files, logic }
}

/** The same messages, had each read ended between two functions. */
export function readWhole(messages, files) {
  const out = structuredClone(messages)
  for (const [i, m] of out.entries()) {
    if (m.role !== 'tool') continue
    const call = out[i - 1].tool_calls?.[0].function
    const file = Object.keys(ENDS).find((name) => call?.name === 'Read' && call.arguments.file_path.endsWith(name))
    const read = [...m.content.matchAll(/^ *(\d+)\t.*$/gm)]
    if (!file || !read.length) continue
    const [from, to] = [Number(read[0][1]), Number(read.at(-1)[1])]
    const start = from > ENDS[file] ? ENDS[file] + 1 : from
    const end = from === 1 && to > ENDS[file] ? ENDS[file] : to
    const lines = files[file].slice(start - 1, end).map((line, k) => `${String(start + k).padStart(6)}\t${line}`)
    m.content = [...lines, m.content.slice(read.at(-1).index + read.at(-1)[0].length + 1)]
      .join('\n')
      .replace(`showing ${from}-${to}`, `showing ${start}-${end}`)
      .replace(`offset ${to + 1}`, `offset ${end + 1}`)
    if (call.arguments.offset) call.arguments.offset = start
  }
  return out
}

/** Which lines of `text` were nowhere in the prompt: neither in a file that it had read nor in one it had written. */
export function ownLines(text, messages) {
  const seen = new Set()
  for (const m of messages) {
    for (const line of m.content.split('\n')) seen.add(line.replace(/^ *\d+\t/, '').trim())
    for (const call of m.tool_calls ?? []) for (const line of String(call.function.arguments.content ?? '').split('\n')) seen.add(line.trim())
  }
  return text.split('\n').flatMap((line, i) => (/[\p{L}\d]/u.test(line) && !/^\s*} else {$/.test(line) && !seen.has(line.trim()) ? [i] : []))
}

/** What the function does with one answer: how its state changes, or the error. */
function play(text, names, S, mode, given) {
  const node = () => new Proxy({ classList: { add() {}, remove() {}, toggle() {} }, children: [], value: '1' }, { get: (t, key) => (key in t ? t[key] : () => {}) })
  const el = new Proxy({}, { get: (t, key) => (t[key] ??= node()) })
  const calls = []
  const later = []
  const state = {
    mode, stageId: 'easy', q: S.generate('easy', S.mulberry32(3)), phase: 'answer', hint: false, done: {}, best: { streak: 1, challenge: 0 },
    score: 0, streak: 1, asked: 4, correct: 3, startsAt: Date.now() - 5000, endsAt: Date.now() + 60_000
  }
  const world = {
    S, state, el, inputs: [{ key: 'v', input: node() }], window: {}, document: { createElement: node }, setTimeout: (then) => later.push(then),
    STAGES: ['easy', 'mid', 'hard', 'mix'].map((id) => ({ id, label: id })), DONE_STREAK: 3, CHALLENGE_SECONDS: 90
  }
  for (const name of names) world[name] = () => (calls.push(name), name === 'stageIndex' ? 0 : undefined)
  const value = given === 'none' ? null : { v: state.q.sum + (given === 'right' ? 0 : 7) }
  try {
    vm.runInNewContext(`'use strict'; (function submitAnswer(value) {\n${text}\n})`, world)(value)
  } catch (error) {
    return { error: error.message }
  }
  const goesOn = state.phase === 'reveal' || later.length > 0 || calls.includes('newQuestion') || calls.includes('advance')
  return { goesOn, correct: state.correct - 3, streak: state.streak, score: state.score }
}

/** What is wrong with it, in a few words; nothing when all is well. */
function wrong(given, { error, goesOn, correct, streak, score }) {
  if (error) return `stops with an error: ${error}`
  if (!goesOn) return 'does nothing'
  if (given !== 'right') return correct ? 'counts as right' : score ? 'gives points' : streak ? 'keeps the streak' : ''
  if (!correct) return 'counts as wrong'
  if (!Number.isFinite(score)) return 'makes the score “NaN”'
  return !score ? 'gives no points' : streak !== 2 ? 'does not count in the streak' : ''
}

/** Run a submitAnswer in both of the game's modes with a right answer, a wrong one and none: what goes wrong with each. */
export function judge(text, game, logic) {
  const names = [...game.matchAll(/^ {2}function (\w+)/gm)].map((m) => m[1]).filter((name) => name !== 'submitAnswer')
  const module = { exports: {} }
  vm.runInNewContext(logic, { module, window: {} })
  const of = (given) => ['practice', 'challenge'].map((mode) => wrong(given, play(text, names, module.exports, mode, given))).find(Boolean) ?? ''
  return { right: of('right'), wrong: of('wrong'), none: of('none') }
}

/** The function's body in a file, without its last line. */
export function bodyIn(code) {
  const from = code.indexOf(HEAD) + HEAD.length
  return code.slice(from, code.indexOf('\n  }\n', from))
}

async function post(path, data) {
  const response = await fetch(`${OLLAMA}${path}`, { method: 'POST', body: JSON.stringify(data) })
  const out = await response.json()
  if (!response.ok) throw new Error(JSON.stringify(out))
  return out
}

async function main() {
  const { body, answer, files, logic } = turnAt(JSON.parse(readFileSync(RUN, 'utf8').replaceAll('~/', `${homedir()}/`)))
  const { file_path, content } = answer.call
  const sofar =
    `${answer.thinking.trim()}\n</think>\n\n${answer.text.trim()}\n\n<tool_call>\n<function=Write>\n<parameter=file_path>\n${file_path}\n</parameter>\n<parameter=content>\n` +
    content.slice(0, content.indexOf(HEAD) + HEAD.length)
  const prompts = { pieces: body.messages, whole: readWhole(body.messages, files) }
  const data = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}
  const entry = (way, text) => ({ text, own: ownLines(text, prompts[way]), wrong: judge(text, content, logic) })
  const save = () => {
    const all = (way) => (data[way] ?? []).map(({ text }) => entry(way, text))
    const out = { model: body.model, ollama: data.ollama, captured: data.captured, request: AT, run: entry('pieces', bodyIn(content)), pieces: all('pieces'), whole: all('whole') }
    writeFileSync(FILE, `${JSON.stringify(out, null, 1)}\n`)
  }
  for (const [way, messages] of Object.entries(prompts)) {
    data[way] ??= []
    if (data[way].length >= TRIES) continue
    data.ollama = (await (await fetch(`${OLLAMA}/api/version`)).json()).version
    data.captured = `${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)} (KST)`
    // A chat request cannot begin the answer: send the prompt as text, as Ollama renders it.
    const rendered = await post('/api/chat', { ...body, messages, stream: false, _debug_render_only: true })
    const prompt = rendered._debug_info.rendered_template + sofar
    while (data[way].length < TRIES) {
      const { response } = await post('/api/generate', { model: body.model, prompt, raw: true, stream: false, keep_alive: '30m', options: { ...body.options, num_predict: 1500, stop: ['\n  }\n'] } })
      data[way].push({ text: response })
      save()
      console.log(way, data[way].length, JSON.stringify(judge(response, content, logic)))
    }
  }
  save()
  console.log(`Wrote ${FILE}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
