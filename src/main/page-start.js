// Runs in a page before its own scripts (open-page.ts). Nobody sits in front of
// the window, so a dialog is answered the way most users would, with OK, and
// speech is silent. The console says that they happened.
for (const [name, answer] of Object.entries({ alert: () => undefined, confirm: () => true, prompt: (_text, value = '') => value, print: () => undefined, close: () => undefined })) {
  window[name] = (...args) => {
    console.log(`(${[name, ...args.slice(0, 1)].join(': ')})`)
    return answer(...args)
  }
}
if (window.SpeechSynthesis) {
  const { speak } = SpeechSynthesis.prototype
  SpeechSynthesis.prototype.speak = function (utterance) {
    utterance.volume = 0
    return speak.call(this, utterance)
  }
}
