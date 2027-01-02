// Runs in a page before its own scripts (open-page.ts). Nobody sits in front of
// the window, so a dialog is answered the way most users would, with OK, and
// speech is silent. The console says that they happened.
for (const [name, answer] of Object.entries({ alert: () => undefined, confirm: () => true, prompt: (_text, value = '') => value, print: () => undefined, close: () => undefined })) {
  window[name] = (...args) => {
    console.log(`(${[name, ...args.slice(0, 1)].join(': ')})`)
    return answer(...args)
  }
}
// The clocks of the page: what it does again and again, every second or more often.
const clocks = new Set()
window[Symbol.for('CTB Code')] = { clocks }
const { setInterval, clearInterval, clearTimeout, requestAnimationFrame } = window
window.setInterval = (act, ms, ...given) => {
  const id = setInterval(act, ms, ...given)
  if (!(ms > 1000)) clocks.add(id)
  return id
}
// Either of them ends either kind.
for (const [name, clear] of Object.entries({ clearInterval, clearTimeout })) {
  window[name] = (id) => {
    clocks.delete(id)
    clear(id)
  }
}
// When a script has moved the clock on (passTime in page-user.js), frames still go by the old one.
window.requestAnimationFrame = (act) =>
  requestAnimationFrame((time) => {
    const now = performance.now()
    act(now - time > 1000 ? now : time)
  })
if (window.SpeechSynthesis) {
  const { speak } = SpeechSynthesis.prototype
  SpeechSynthesis.prototype.speak = function (utterance) {
    utterance.volume = 0
    return speak.call(this, utterance)
  }
}
