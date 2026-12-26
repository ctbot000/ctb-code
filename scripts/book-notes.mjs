// What a few lines of notes change after a trim, for the book's chapter on
// long tasks (book/context-for-a-long-task.md), asked of the model of the run
// of 2026-12-25, running in Ollama on this computer:
//
//   node scripts/book-notes.mjs [asSent] [untrimmed] [ownPlan] [asked] [told] [atOnce] [words]
//
// In that run, request 25 came right after a trim, and the model started
// over. Here that request is sent again, and only the model's next step is
// looked at:
//
// asSent     as it was
// untrimmed  with the results that trim had taken out still in it (those of the
//            nine trims before stay stubs: all of them would not fit)
// ownPlan    with the plan the model had made in its thinking at request 10,
//            which it never saw again, added at the end
// asked      with notes the model writes itself, asked for just before the trim
// told       each of these again, and told to start writing
// atOnce     asked in one answer for what it learned and for the first step, as
//            CTB Code's loop does since that run: before this trim, before the
//            turn's first one, and after this one; and, to compare, only told
//            more firmly to stop reading
// words      asked for the same in other words, before both trims
//
// The notes are asked for without the tools: offered them, and told not to
// call one, the model called TodoWrite in one try and Read in another.
// Without them it wrote its notes, and then went on to a call all the same,
// as text: `then` says which.
//
// Does every try that is missing (about half an hour for them all). A part
// that is named is done again. Writes book/data/notes.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { notesRequest, startNow } from '../src/main/agent/reminders.ts'

const OLLAMA = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434'
const FILE = 'book/data/notes.json'
const RUN = 'docs/sessions/2026-12-25-addition-speed-game.json'
/** The request to send again, the one whose thinking has the plan, and the one right after the turn's first trim. */
const AT = 25
const PLANNED = 10
const FIRST_TRIM = 7
const TRIES = 4
/** A try that is still writing after this long is stopped: what it does is clear by then. */
const LONGEST = 5 * 60_000

const run = JSON.parse(readFileSync(RUN, 'utf8'))
const lane = run.session.lanes.find((l) => l.profile.model.startsWith('ornith') && l.profile.engine === 'builtin')
const recorded = lane.items.find((item) => item.kind === 'step' && item.step === AT).promptTokens
const results = lane.items.filter((item) => item.kind === 'tool').map((item) => String(item.result ?? ''))

/** A request as it went out: the trace shortens long results, the transcript has them whole. */
function bodyOf(step) {
  const { body } = lane.trace.find((entry) => entry.kind === 'request' && entry.step === step).data
  const messages = body.messages.map((m) => {
    const whole = m.role === 'tool' && m.content.length > 10_000 ? results.findLast((r) => r.startsWith(m.content.slice(0, 4000))) : undefined
    // The published session has ~ for the home folder.
    return { ...m, content: (whole ?? m.content).replaceAll('~/', `${homedir()}/`) }
  })
  return { ...body, messages }
}

/** A request without its trim: the one before it, and what came after that. */
function wholeOf(step) {
  const [before, trimmed] = [bodyOf(step - 1), bodyOf(step)]
  return { ...trimmed, messages: [...before.messages, ...trimmed.messages.slice(before.messages.length)] }
}

const after = bodyOf(AT)
const untrimmed = wholeOf(AT)
const first = wholeOf(FIRST_TRIM)

const thinking = lane.items.slice(lane.items.findIndex((item) => item.kind === 'step' && item.step === PLANNED)).find((item) => item.kind === 'thinking').text
/** The model's own words at request 10: what the existing game is, how a game is laid out, and its five steps. */
const plan = [
  /The existing speed\.html\/game is about .*?for addition specifically\./s,
  /- Each game has: an HTML file.*?\n/,
  /1\. Create a new game page for timed addition\n.*?5\. Update README/s
].map((part) => {
  const found = part.exec(thinking)
  if (!found) throw new Error(`Not in the thinking of request ${PLANNED}: ${part}`)
  return found[0].trim()
}).join('\n')

const ASK =
  '[CTB Code: The context is nearly full, so the results of your earlier tool calls are about to be removed. Before that, write notes for yourself: what you learned from them that this task needs (files, names and patterns to follow), and the steps you will take. At most 200 words.]'
/** The loop's own reminder (addReminders in src/main/agent/loop.ts), which in the run came once, at request 21. */
const START = `[CTB Code: ${AT - 1} requests in this turn without a Write or Edit. If the task needs changes and you know enough to begin, start making them now, a part at a time; if it needs none, give your answer.]`
/** Request 25, with notes at its end, the reminder, or both. */
const withAdded = (...added) => ({ ...after, messages: [...after.messages, { role: 'user', content: added.filter(Boolean).join('\n\n') }] })
const asNotes = (notes) => `[CTB Code: Old tool results were removed to save context. These are your own notes from before:]\n\n${notes}`

/** Where a Write or an Edit begins its text, as the model writes a call: a try ends there, since what it does is clear. */
const WRITING = ['<parameter=content>', '<parameter=new_string>']
/** Ollama's word for a call that ended before its end. */
const BEGUN = /invalid tool call arguments for "(\w+)"/

/** One chat request, read as it streams: what came, and the server's own counts. */
async function chat(body) {
  const stop = AbortSignal.timeout(LONGEST)
  const out = { thinking: '', text: '', calls: [], stop: 'time' }
  const started = Date.now()
  try {
    const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', signal: stop, body: JSON.stringify({ ...body, stream: true }) })
    if (!res.ok) {
      // A call that ended before its end, with no words before it: then the whole answer is the error.
      const answer = await res.text()
      const begun = BEGUN.exec(answer.replaceAll('\\"', '"'))
      if (!begun) throw new Error(`Ollama: HTTP ${res.status} ${answer}`)
      return { ...out, stop: 'writing', calls: [{ name: begun[1], input: {} }], ms: Date.now() - started }
    }
    let rest = ''
    for await (const bytes of res.body.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + bytes).split('\n')
      rest = lines.pop()
      for (const line of lines.filter(Boolean)) {
        const part = JSON.parse(line)
        if (part.error) {
          const begun = BEGUN.exec(part.error)
          if (!begun) throw new Error(`Ollama: ${part.error}`)
          Object.assign(out, { stop: 'writing', calls: [{ name: begun[1], input: {} }] })
          continue
        }
        out.thinking += part.message?.thinking ?? ''
        out.text += part.message?.content ?? ''
        out.calls.push(...(part.message?.tool_calls ?? []).map((call) => ({ name: call.function.name, input: call.function.arguments })))
        if (part.done) {
          const ms = (ns) => Math.round((ns ?? 0) / 1e6)
          Object.assign(out, { stop: part.done_reason, prompt: part.prompt_eval_count, tokens: part.eval_count, readMs: ms(part.prompt_eval_duration), writeMs: ms(part.eval_duration) })
        }
      }
    }
  } catch (error) {
    if (!stop.aborted) throw error
  }
  return { ...out, ms: Date.now() - started }
}

const onOf = ({ input }) => String(input.file_path ?? input.command ?? input.pattern ?? '').replaceAll(homedir(), '~').replace(/^~\/\.ctb-code\/workspaces\/\S+?\/\S+?\//, '')

/** The to-do list in a call of TodoWrite written as text: notes, too. Written in some other shape, it is kept as it is. */
function listOf(call) {
  if (!call?.includes('<function=TodoWrite>')) return ''
  try {
    return JSON.parse(/<parameter=todos>\s*(\[[\s\S]*\])/.exec(call)[1]).map((todo, i) => `${i + 1}. ${todo.content}`).join('\n')
  } catch {
    return call.replace(/<[^>\n]*>/g, '').trim()
  }
}

/** `body`, sent as the text that Ollama makes of it: then a call that has only begun can be read, too. */
async function written(body) {
  const post = async (path, request) => {
    const res = await fetch(`${OLLAMA}${path}`, { method: 'POST', body: JSON.stringify({ model: body.model, stream: false, keep_alive: body.keep_alive, ...request }) })
    if (!res.ok) throw new Error(`Ollama: HTTP ${res.status} ${await res.text()}`)
    return res.json()
  }
  const started = Date.now()
  const prompt = (await post('/api/chat', { ...body, stream: false, _debug_render_only: true }))._debug_info.rendered_template
  const { response, ...counts } = await post('/api/generate', { raw: true, prompt, options: { ...body.options, stop: WRITING } })
  const [text, ...parts] = response.split('<tool_call>')
  const calls = parts.map((part) => ({
    name: /<function=(\w+)>/.exec(part)?.[1] ?? '',
    input: Object.fromEntries([...part.matchAll(/<parameter=(\w+)>\n?([\s\S]*?)\n?<\/parameter>/g)].map(([, name, value]) => [name, value])),
    whole: part.includes('</function>')
  }))
  const begun = calls.at(-1)?.whole === false ? calls.at(-1) : null
  // The first words of the new text say whether it is a part of the game or a page of notes.
  if (begun) begun.starts = (await post('/api/generate', { raw: true, prompt: `${prompt}${response}${WRITING[begun.name === 'Edit' ? 1 : 0]}`, options: { ...body.options, num_predict: 60 } })).response.trim()
  const ms = (ns) => Math.round((ns ?? 0) / 1e6)
  return {
    thinking: '',
    text,
    calls,
    stop: begun ? 'writing' : counts.done_reason,
    prompt: counts.prompt_eval_count,
    tokens: counts.eval_count,
    readMs: ms(counts.prompt_eval_duration),
    writeMs: ms(counts.eval_duration),
    ms: Date.now() - started
  }
}

/** The model's next step after `body`, in short. */
async function nextStep(title, body, send = (b) => chat({ ...b, options: { ...b.options, stop: WRITING } })) {
  const out = await send(body)
  const step = {
    prompt: out.prompt,
    tokens: out.tokens,
    readMs: out.readMs,
    writeMs: out.writeMs,
    stop: out.stop,
    thinking: out.thinking.length,
    said: out.text.trim(),
    calls: out.calls.map((call) => ({ name: call.name, on: onOf(call), chars: JSON.stringify(call.input).length, ...(call.starts && { starts: call.starts }) }))
  }
  console.log(`${title} | ${Math.round(out.ms / 1000)} s, ${out.stop} | ${step.calls.map((c) => `${c.name} ${c.on.slice(0, 70)} (${c.chars})${c.starts ? ` ${JSON.stringify(c.starts.slice(0, 80))}` : ''}`).join(', ') || 'no call'} | ${step.said.replace(/\s+/g, ' ').slice(0, 160)}`)
  return step
}

const data = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}
const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
const { version } = await (await fetch(`${OLLAMA}/api/version`)).json()
Object.assign(data, { note: 'Recorded by scripts/book-notes.mjs. Do not edit by hand.', model: after.model, request: AT, recorded, plan })
/** When the tries of one kind were made, and on what: they were not all made on one day. */
const made = (of) => Object.assign(of, { ollama: version, captured: `${day} (KST)` })
const save = () => writeFileSync(FILE, `${JSON.stringify(data, null, 1)}\n`)

for (const part of process.argv.slice(2)) {
  if (!['asSent', 'untrimmed', 'ownPlan', 'asked', 'told', 'atOnce', 'words'].includes(part)) throw new Error(`No part "${part}"`)
  delete data[part]
  // Its tries were given the notes of the ones before.
  if (part === 'asked') delete data.told?.asked
}

/** Adds tries to a list until it has them all; `body` gives the request for each. */
async function fill(tries, title, body, send) {
  while (tries.length < TRIES) {
    tries.push(await nextStep(title, body(tries.length), send))
    made(send ? data.atOnce : data)
    save()
  }
}

const told = (data.told ??= {})
told.reminder = START

/** What to add at the end, and the tries that were given just that: tries with other words do not count any more. */
const asking = (old, words) => {
  const text = `[CTB Code: ${words}]`
  return { text, tries: old?.text === text ? old.tries : [] }
}
/** The loop asks for these with the model's thinking off, since what a local model thinks is not sent back to it. */
const atOnce = (data.atOnce ??= {})
Object.assign(atOnce, {
  before: asking(atOnce.before, notesRequest('nothing', false, false)),
  first: asking(atOnce.first, notesRequest('nothing', false, false)),
  firmly: asking(
    atOnce.firmly,
    `${AT - 1} requests in this turn, and nothing is written yet. Do not read any more files now. If the task needs changes, your next call must be Write or Edit: start with a small first version of one file, and look up what you still need afterwards. If it needs none, give your answer.`
  ),
  after: asking(atOnce.after, startNow(AT - 1))
})
/** What was tried before the loop's words: asked for "notes", and, in the second, told more exactly where they go and what the file is. */
const FULL = 'The context is nearly full: the results of your earlier tool calls will be removed after this answer. So write notes for yourself first,'
const LEARNED =
  'what you learned from those results that this task needs (files, names and patterns to follow), and the steps you will take (or your answer, if the task needs no changes). Then take the first of these steps in the same answer: call Write or Edit'
const words = (data.words ??= {})
for (const [name, text] of [
  ['notes', `${FULL} in at most 200 words: ${LEARNED}.`],
  ['here', `${FULL} right here, in at most 200 words: ${LEARNED} to make the first file of the change itself.`]
]) words[name] = { before: asking(words[name]?.before, text), first: asking(words[name]?.first, text) }
const ending = (body, text) => ({ ...body, think: false, messages: [...body.messages, { role: 'user', content: text }] })

// Each way, and right after it the same with the reminder: the server still has that prompt.
await fill((data.asSent ??= []), 'as sent', () => after)
await fill((told.asSent ??= []), 'told to start', () => withAdded(START))
await fill(atOnce.after.tries, 'notes and the first step', () => ending(after, atOnce.after.text), written)
await fill((data.untrimmed ??= []), 'without the trim', () => untrimmed)
await fill((told.untrimmed ??= []), 'without the trim, told to start', () => ({ ...untrimmed, messages: [...untrimmed.messages, { role: 'user', content: START }] }))
await fill(atOnce.firmly.tries, 'without the trim, told firmly', () => ending(untrimmed, atOnce.firmly.text), written)
await fill(atOnce.before.tries, 'without the trim, notes and the first step', () => ending(untrimmed, atOnce.before.text), written)
for (const [name, at] of Object.entries(words)) await fill(at.before.tries, `without the trim, other words (${name})`, () => ending(untrimmed, at.before.text), written)
await fill(atOnce.first.tries, 'without the first trim, notes and the first step', () => ending(first, atOnce.first.text), written)
for (const [name, at] of Object.entries(words)) await fill(at.first.tries, `without the first trim, other words (${name})`, () => ending(first, at.first.text), written)
await fill((data.ownPlan ??= []), 'own plan', () => withAdded(asNotes(plan)))
await fill((told.ownPlan ??= []), 'own plan, told to start', () => withAdded(asNotes(plan), START))

data.asked ??= []
const { tools: _, ...noTools } = untrimmed
while (data.asked.length < TRIES) {
  const out = await chat({ ...noTools, think: false, options: { ...noTools.options, stop: WRITING }, messages: [...untrimmed.messages, { role: 'user', content: ASK }] })
  // It may go on from its notes to a call. With no tools offered, that comes as text.
  const [notes, ...call] = out.text.split('<tool_call>')
  const then = call.length ? { name: /<function=(\w+)>/.exec(call[0])?.[1] ?? '', on: onOf({ input: { file_path: /<parameter=(?:file_path|command)>\s*(.+)/.exec(call[0])?.[1] } }) } : null
  made(data)
  data.asked.push({ notes: [notes.trim(), listOf(call[0])].filter(Boolean).join('\n\n'), then, call: call[0]?.trim().slice(0, 2000), prompt: out.prompt, tokens: out.tokens, readMs: out.readMs, writeMs: out.writeMs })
  console.log(`notes | ${Math.round(out.ms / 1000)} s | ${out.tokens} tokens | then ${JSON.stringify(then)} | ${data.asked.at(-1).notes.replace(/\s+/g, ' ').slice(0, 300)}`)
  save()
}
for (const one of data.asked) {
  one.next ??= await nextStep('asked for notes', withAdded(asNotes(one.notes)))
  save()
}

await fill((told.asked ??= []), 'asked for notes, told to start', (i) => withAdded(asNotes(data.asked[i].notes), START))
save()
console.log(`Wrote ${FILE}`)
