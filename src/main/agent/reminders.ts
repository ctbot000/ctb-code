// What the loop tells the model about the limits it cannot see
// (AgentLoop.addReminders and askForNotes in loop.ts).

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

/** After an answer that calls the work done, with pages in it that nobody has opened since they changed. */
export const openFirst = (pages: string[]): string =>
  `You have not opened ${listed(pages)} since you last changed ${pages.length > 1 ? 'them' : 'it'}. Do that before you call the work done: open the page with OpenPage, ` +
  'use it with script the way its user will, and fix what does not work. If it cannot run there, because it needs a server or a build step, say so in your answer.'

/** A few requests before the last: what to use them for, and how the transcript puts it. `pages`: those nobody has opened since they changed. */
export const fewLeft = (done: Done, pages: string[]): [text: string, notice: string] =>
  done === 'begun' && pages.length
    ? [
        `Nobody has opened ${listed(pages)} since the last change, so nobody knows whether it works. Before anything else that is left, open it now with OpenPage, use it with script the way its user will, and fix what does not work. ` +
          'Then end with a short summary: what you changed, what works, and what is left.',
        `open ${listed(pages)}, fix what does not work and sum up`
      ]
    : FEW_LEFT[done]

const FEW_LEFT: Record<Done, [text: string, notice: string]> = {
  begun: ['Use them to check your work (run the tests, if there are any) and end with a short summary: what you changed, what works, and what is left.', 'check its work and sum up'],
  nothing: [`Nothing is written yet. ${BEGIN}`, 'begin, or to answer'],
  plan: ['Look up only what you still need, and end with your plan, or your answer.', 'finish its plan']
}

/** The last request: what to end with. `pages`: those nobody has opened since they changed. */
export const lastRequest = (done: Done, pages: string[]): [text: string, notice: string] => {
  const [text, notice] = LAST_REQUEST[done]
  return [pages.length ? `${text} Say, too, that nobody has opened ${listed(pages)} since the last change.` : text, notice]
}

const LAST_REQUEST: Record<Done, [text: string, notice: string]> = {
  begun: ['reply with a short summary of what you changed, what works, and what is left.', 'its summary'],
  nothing: [
    'nothing was written in this turn. If the task needs no changes, give your answer. If it does, say what the next turn needs: what you learned (files, names and patterns to follow), and the steps to take.',
    'its answer, or notes for the next turn'
  ],
  plan: ['reply with your plan, or your answer, from what you know now.', 'its plan']
}
