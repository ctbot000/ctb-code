import { WRAP_UP_LEFT } from '@shared/loop-limits'

// What the loop tells the model about the limits it cannot see
// (AgentLoop.addReminders and askForNotes in loop.ts). A Claude Code lane
// tells it of the end of the turn, too (engines/claude-agent-sdk.ts).

/** What a turn has come to: files it changed, nothing so far, or, in plan mode, nothing that it could change. */
export type Done = 'begun' | 'nothing' | 'plan'

// How to get a small model that only reads to begin. Told to stop reading and
// start, ornith-1.5 read on. Asked to say what it learned, and to begin in the
// same answer, it often did both. These words were tried on recorded requests
// (book/context-for-a-long-task.md): asked for "notes", it often left them in
// the project as a file, and took that for the first step.
const FIRST = 'before any tool call and in at most 200 words'
const BEGIN_IT =
  'that this task needs (files, names and patterns to follow), and the steps you will take (or your answer, if the task needs no changes). ' +
  'Then, in the same answer, take the first of these steps: call Write or Edit to begin the change itself.'
const BEGIN = `First say, ${FIRST}: what you have learned ${BEGIN_IT}`

/** Before a trim: put into words what it will take, and go on from that. */
export function notesRequest(done: Done, hasNotes: boolean, again: boolean): string {
  const learned = `what you learned from those results${hasNotes ? ' and have not said yet' : ''}`
  const what: Record<Done, string> = {
    begun: `${learned} that you still need, what is done, and what is left. Then, in the same answer, go on with the next step.`,
    nothing: `${learned} ${BEGIN_IT}`,
    plan: `${learned} that your plan needs. Then, in the same answer, go on.`
  }
  return (
    `The context is nearly full: the results of your earlier tool calls will be removed after this answer. ${again ? 'Your last answer did not say what was in them. ' : ''}` +
    `So first say, ${FIRST}: ${what[done]}`
  )
}

/** After an answer that only said what the loop had asked for, without a step. */
export const STEP_NOW =
  'There was no tool call in your answer. If the task is not done yet, take the next step now. If it is done, or needed only an answer, give your final answer.'

/** After `idle` requests in which nothing was written. */
export const startNow = (idle: number): string => `${idle} requests in this turn, and nothing is written yet. ${BEGIN}`

/** After `idle` requests without a change, in a turn that has made some. */
export const goOn = (idle: number): string =>
  `${idle} requests in this turn without a Write or Edit. If the task needs more changes and you know enough, go on with them now, a part at a time. If it needs none, give your answer.`

/** File names as a sentence lists them: "a.html, b.html and c.html". */
export const listed = (names: string[]): string => names.join(', ').replace(/, ([^,]*)$/, ' and $1')

/** In the result of a change to a page, or to a file that it loads: nobody has opened it since. */
export const openSoon = (pages: string[]): string =>
  `Nobody has opened ${listed(pages)} since this change. As soon as all the files of the page are written, open it with OpenPage and use it with script the way its user will. Do that before you go on to other files.`

/** What nobody has checked since it was written, by the names of the files. */
export interface Unchecked {
  /** Pages that nobody has opened since they changed. */
  unopened: string[]
  /** Pages that failed when they were last opened, and have not changed since… */
  failed: string[]
  /** …with what was wrong, in a sentence for each. */
  whatFailed: string
  /** Tests that nobody has run since they changed, or what they test. */
  unrun: string[]
  /** Tests that failed when they were last run, or the commands that ran them. */
  failedTests: string[]
}

const them = (names: string[]): string => (names.length > 1 ? 'them' : 'it')
const they = (names: string[]): string => (names.length > 1 ? 'they' : 'it')

/** After an answer that calls the work done: what to do before it is. */
export const checkFirst = ({ unopened, failed, whatFailed, unrun, failedTests }: Unchecked): string =>
  [
    unopened.length &&
      `You have not opened ${listed(unopened)} since you last changed ${them(unopened)}. Do that before you call the work done: open the page with OpenPage, ` +
        'use it with script the way its user will, and fix what does not work. If it cannot run there, because it needs a server or a build step, say so in your answer.',
    failed.length &&
      `${whatFailed} Fix that before you call the work done, and open ${them(failed)} again with OpenPage to see that it works. If nothing is wrong with the page itself, say in your answer why it failed.`,
    unrun.length &&
      `You have not run ${listed(unrun)} since you last changed ${them(unrun)} or what ${they(unrun)} test${unrun.length > 1 ? '' : 's'}. Do that before you call the work done: run ${them(unrun)} with Bash, and fix what fails. If ${they(unrun)} cannot run here, say so in your answer.`,
    failedTests.length &&
      `When you last ran ${listed(failedTests)}, ${they(failedTests)} failed. Find the cause, fix it, and run ${them(failedTests)} again with Bash before you call the work done. If your changes have nothing to do with it, say so in your answer.`
  ]
    .filter(Boolean)
    .join(' ')

/** The same in short, for the transcript and for the model's summary: "nobody has opened a.html since the last change". */
export const gaps = ({ unopened, failed, unrun, failedTests }: Unchecked): string =>
  [
    unopened.length && `nobody has opened ${listed(unopened)} since the last change`,
    failed.length && `${listed(failed)} failed when last opened`,
    unrun.length && `nobody has run ${listed(unrun)} since the last change`,
    failedTests.length && `${listed(failedTests)} failed when last run`
  ]
    .filter(Boolean)
    .join(', and ')

/** A few requests before the last: what to use them for, and how the transcript puts it. */
const fewLeft = (done: Exclude<Done, 'nothing'>, unchecked: Unchecked): [text: string, notice: string] => {
  const { unopened, failed, whatFailed, unrun, failedTests } = unchecked
  if (done !== 'begun' || !gaps(unchecked)) return FEW_LEFT[done]
  const facts = [
    unopened.length && `Nobody has opened ${listed(unopened)} since the last change, so nobody knows whether it works.`,
    whatFailed,
    unrun.length && `Nobody has run ${listed(unrun)} since the last change.`,
    failedTests.length && `When you last ran ${listed(failedTests)}, ${they(failedTests)} failed.`
  ]
  const steps = [
    unopened.length && `open ${listed(unopened)} now with OpenPage, use it with script the way its user will, and fix what does not work`,
    failed.length && `fix ${listed(failed)}, and open ${them(failed)} again to see that it works`,
    unrun.length && `run ${listed(unrun)} with Bash, and fix what fails`,
    failedTests.length && `find out why ${listed(failedTests)} failed, fix that, and run ${them(failedTests)} again`
  ]
  const short = [
    unopened.length && `open ${listed(unopened)}`,
    failed.length && `mend ${listed(failed)}`,
    unrun.length && `run ${listed(unrun)}`,
    failedTests.length && `see why ${listed(failedTests)} failed`
  ]
  return [
    `${facts.filter(Boolean).join(' ')} Before anything else that is left, ${steps.filter(Boolean).join('; then ')}. Then end with a short summary: what you changed, what works, and what is left.`,
    `${short.filter(Boolean).join(', ')}, fix what does not work and sum up`
  ]
}

const FEW_LEFT: Record<Exclude<Done, 'nothing'>, [text: string, notice: string]> = {
  begun: ['Use them to check your work (run the tests, if there are any) and end with a short summary: what you changed, what works, and what is left.', 'check its work and sum up'],
  plan: ['Look up only what you still need, and end with your plan, or your answer.', 'finish its plan']
}

/** What the user is told after a turn, whatever the model says of its work. First, of pages that nobody has opened… */
export const leftUnopened = (pages: string[]): string => `Nobody has opened ${listed(pages)} since the last change, so ${they(pages)} may not work.`
/** …of those with a clock, such as that of a timed round, when the model has only seen it begin… */
export const leftRunning = (pages: string[]): string => `A clock was still running in ${listed(pages)} when the model last used ${them(pages)}. Nobody has seen what comes when the time is up.`
/** …of tests that nobody has run… */
export const leftUnrun = (tests: string[]): string => `Nobody has run ${listed(tests)} since the last change, so ${they(tests)} may not pass.`
/** …of those that failed before that change, which may have mended them, or not… */
export const leftOutdated = (tests: string[]): string => `Nobody has run ${listed(tests)} since the last change. Before that ${they(tests)} failed, so ${they(tests)} may still not pass.`
/** …of those that failed, with no change since… */
export const leftFailing = (tests: string[]): string => `When the model last ran ${listed(tests)}, ${they(tests)} failed, so something may not work.`
/** …and of those among them that its work has nothing to do with, as far as names tell. In three of nine scored runs that was a test which fails in Node whatever one does. */
export const leftFailingElsewhere = (tests: string[]): string =>
  `When the model last ran ${listed(tests)}, ${they(tests)} failed. In this turn it has changed neither ${them(tests)} nor what ${they(tests)} test${tests.length > 1 ? '' : 's'}, so ${they(tests)} may have failed before, too.`

/** The turn's end is near: what to tell the model before its next request, and the transcript. `begin`: how to ask it to begin, if it has not. */
export function endIsNear(left: number, done: Done, unchecked: Unchecked, begin = NOTHING_YET): [text: string, notice: string] | null {
  if (left === 1) {
    const [text, notice] = lastRequest(done, unchecked)
    return [`This is the last model request in this turn. Do not call any more tools: ${text}`, `Last request of this turn: asked the model for ${notice}.`]
  }
  if (left !== WRAP_UP_LEFT) return null
  const [text, notice] = done === 'nothing' ? [begin, 'begin, or to answer'] : fewLeft(done, unchecked)
  return [
    `${left} model requests are left in this turn; then the loop stops until the user says to continue. ${text}`.trimEnd(),
    `${left} requests left in this turn: asked the model to ${notice}.`
  ]
}

/** CTB Code's own loop asks for words first, and goes on when it gets no more than that. */
const NOTHING_YET = `Nothing is written yet. ${BEGIN}`
/**
 * Claude Code would end the turn there. And one time in three, Haiku took only
 * one small step in each answer after those words, and got no further than
 * writing (book/the-budget-of-a-turn.md).
 */
export const ALL_AT_ONCE =
  'Nothing is written yet. If the task needs changes, make them now, as many in one answer as you can, then check them, and end with a short summary: what you changed, what works, and what is left. If it needs none, give your answer.'

/** The last request: what to end with. */
const lastRequest = (done: Done, unchecked: Unchecked): [text: string, notice: string] => {
  const [text, notice] = LAST_REQUEST[done]
  const open = gaps(unchecked)
  return [open ? `${text} Say, too, that ${open}.` : text, notice]
}

const LAST_REQUEST: Record<Done, [text: string, notice: string]> = {
  begun: ['reply with a short summary of what you changed, what works, and what is left.', 'its summary'],
  nothing: [
    'nothing was written in this turn. If the task needs no changes, give your answer. If it does, say what the next turn needs: what you learned (files, names and patterns to follow), and the steps to take.',
    'its answer, or notes for the next turn'
  ],
  plan: ['reply with your plan, or your answer, from what you know now.', 'its plan']
}
