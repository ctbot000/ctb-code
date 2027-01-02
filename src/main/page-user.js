import { userEvent } from '@testing-library/user-event'

// Runs in a page before the model's script, and gives it the hands of a user
// (open-page.ts): userEvent, from Testing Library. It clicks and types as a
// person does, one key after the other, with all the events that go with it.
// A script that sets the value of a field finds a page to work that nobody
// can type in (book/checking-the-work.md).
const hands = userEvent.setup({ delay: 0 })

// The library leaves out keyCode, since it is out of date. Pages still go by it.
const KEY_CODES = {
  ...{ Backspace: 8, Tab: 9, Enter: 13, Escape: 27, Space: 32, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 },
  ...{ Semicolon: 186, Equal: 187, Comma: 188, Minus: 189, Period: 190, Slash: 191, Backquote: 192, BracketLeft: 219, Backslash: 220, BracketRight: 221, Quote: 222 }
}
for (const type of ['keydown', 'keypress', 'keyup']) {
  window.addEventListener(
    type,
    (event) => {
      const value = event.keyCode || (type === 'keypress' ? event.charCode : (KEY_CODES[event.code] ?? /^(?:Digit|Key)(.)$/.exec(event.code)?.[1].charCodeAt(0) ?? 0))
      for (const name of ['keyCode', 'which']) Object.defineProperty(event, name, { value, configurable: true })
    },
    true
  )
}

// A script can also make a key itself, a KeyboardEvent, and send it to a field.
// The page hears of it, but no browser types anything for it. A small model
// does not know, and what fails after that looks like a fault of the page
// (book/checking-the-work.md). So it is known whether the text of such a key
// was in the field when the script went on: it may have put it there itself.
/** How many steps of the user's hands are under way. Their keys do type. */
let acting = 0
/** The last key that the script made, and the field it went to. */
let made = null
let inVain = false
function lookForIt() {
  if (made && !(made.field.value ?? made.field.textContent).includes(made.key)) inVain = true
  made = null
}
for (const type of ['keydown', 'click', 'submit']) {
  window.addEventListener(
    type,
    (event) => {
      lookForIt()
      const [field] = event.composedPath()
      // One character is text. Enter, or Ctrl and a letter, is none.
      if (type === 'keydown' && !acting && event.key?.length === 1 && !event.ctrlKey && !event.metaKey && field.matches?.(':read-write')) made = { field, key: event.key }
    },
    true
  )
}

const nameOf = (element) => (element.id ? `#${element.id}` : `<${element.localName}> "${element.textContent.trim().slice(0, 40)}"`)

/** The element to use, if a person can use it: nothing hides it, or lies on it. */
function reach(target, action) {
  const element = typeof target === 'string' ? document.querySelector(target) : target
  if (element?.nodeType !== Node.ELEMENT_NODE) throw new Error(`userEvent.${action}: ${typeof target === 'string' ? `${target} is not` : 'that element is not'} in the page.`)
  // The field for a file is often hidden behind a button.
  if (action === 'upload') return element
  const cannot = (why) => new Error(`userEvent.${action}: a user cannot do that, because ${nameOf(element)} ${why}.`)
  if (!element.checkVisibility({ visibilityProperty: true })) throw cannot('is hidden')
  if (element.disabled) throw cannot('is disabled')
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  const { left, top, width, height } = element.getBoundingClientRect()
  const front = element.getRootNode().elementFromPoint(left + width / 2, top + height / 2)
  if (!front) throw cannot('is outside the window')
  const same = element.contains(front) || front.contains(element) || [...(element.labels ?? [])].some((label) => label.contains(front))
  if (!same) throw cannot(`is behind ${nameOf(front)}`)
  return element
}

// A script may end before its steps do. Small models put them into timers, or
// leave out an await. So it is known what is still to be done, and a user does
// one thing after the other.
const left = new Set()
let last = Promise.resolve()

/** Does a step, which counts as left until it is done. */
async function step(act) {
  const token = {}
  left.add(token)
  try {
    return await act()
  } finally {
    left.delete(token)
  }
}

function inTurn(act) {
  const before = last
  const done = step(() => before.then(act))
  last = done.catch(() => {})
  // For the script, which may not look at it: then the browser reports what went wrong.
  return done.then((value) => value)
}

/** Whether it typed into a field that held text already. A model may not think of that, and take what comes of it for a fault of the page. */
let added = false

window.userEvent = new Proxy(hands, {
  get(_, action) {
    if (action === 'setup') return () => window.userEvent
    if (typeof hands[action] !== 'function') return hands[action]
    const free = /^(keyboard|pointer|tab|copy|cut|paste)$/.test(action)
    return (...given) =>
      inTurn(async () => {
        if (!free) given[0] = reach(given[0], action)
        // Keys such as {Enter} are no text.
        if (action === 'type' && given[0].value && `${given[1]}`.replace(/{.*?}/g, '')) added = true
        acting++
        try {
          return await hands[action](...given)
        } finally {
          acting--
        }
      })
  }
})

// Three models started the timed round of their game, looked at the first second
// of it, and called the game done. What was wrong came after the last one
// (book/checking-the-work.md). So a script can move the page's clock on. It is
// Chromium that does it (open-page.ts), and says when it is there.
const ask = window.ctbCodeMoveClock
delete window.ctbCodeMoveClock
let moved = false
let arrived
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

window.passTime = (seconds) =>
  inTurn(async () => {
    if (!(seconds > 0)) throw new Error('passTime takes how many seconds are to pass, as in passTime(60).')
    moved = true
    for (const end = performance.now() + seconds * 1000; performance.now() < end - 1; ) {
      const there = new Promise((resolve) => (arrived = resolve))
      ask(String(Math.ceil(end - performance.now())))
      if (!(await there)) throw new Error('passTime: the page had too much to do in that time. Let less of it pass.')
    }
    // For what the page draws frame by frame.
    await nextFrame()
    await nextFrame()
  })

/** The clocks of the page (page-start.js), and those among them that ran before the script. They go on without end, or nobody has asked for theirs. */
const { clocks } = window[Symbol.for('CTB Code')]
const before = new Set(clocks)

/** The script's own timers, so that those of the page do not count. */
window[Symbol.for('CTB Code')] = {
  /** The clock has been moved on, or could not be. */
  arrived: (there) => arrived(there),
  setTimeout: (act, ms, ...given) => {
    const id = setTimeout(() => {
      left.delete(id)
      return step(() => act(...given))
    }, ms)
    left.add(id)
    return id
  },
  clearTimeout: (id) => {
    left.delete(id)
    clearTimeout(id)
  },
  /** Waits for what is left to be done, but not for long. Says whether there was anything, and what else to know of the script. */
  async settle(ms) {
    const late = left.size > 0
    for (const end = Date.now() + ms; left.size && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 20))
    lookForIt()
    return { late, added, inVain, clock: moved ? 'passed' : [...clocks].some((id) => !before.has(id)) ? 'runs' : undefined }
  },
  /** The same of a script that failed. Nothing of it is left to be done. */
  get inVain() {
    lookForIt()
    return inVain
  }
}
