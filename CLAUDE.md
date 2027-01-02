# CTB Code

Notes for anyone, person or agent, working in this repository.

## The book: CTB Code Internal

`book/` is a book on how large language models and AI coding agents work,
from the basics up, and on how CTB Code itself does it. It is read in the
app (**CTB Code Internal** in the sidebar) and on the web at
<https://ctbot000.github.io/ctb-code/book/>, and it grows out of CTB Code's
own runs. It is the only documentation: a change to the app belongs in the
chapter that describes what changed.

After each scored run (`book/scorecard.md`, *Adding a run*):

- Add what the run taught at the top of `book/lessons.md`: what happened,
  what changed because of it, and the chapter that explains it.
- Write or extend that chapter. A chapter still to come is a bold title
  without a link in the contents of `book/index.md`; once a run gives it
  something real to show, write its page, link it there and number it.
- Ground every claim in something measured or found: a run's trace, a
  session in `docs/sessions/`, the model's own files, or a source you can
  cite. Do not write what was not checked.
- Link into the source as `../src/….ts#text on the line`, so the app can
  show that line, and to another chapter as `slug.md`, or to a heading in it
  as `slug.md#the-heading`.
- Short sentences, plain words, for a reader new to the subject. Each
  chapter ends with *Try it*: where in the app to see what it describes.
- Show it as well as say it: give each chapter figures and tools the
  reader can work, drawn from real data. A block fenced as
  ` ```widget name ` draws one, its body the caption. Each is a component
  in `src/renderer/src/book/widgets/`, named in `names.ts` and registered
  in `Widget.tsx`; logic worth testing goes in `book/logic/`, tested in
  `test/book-logic.test.ts`. `scripts/book-data.mjs` takes a run's numbers
  from its recorded session into `book/data/`, `scripts/book-protocol.mjs`
  Claude Code's messages, and `scripts/book-capture.mjs` records a model's
  own probabilities from Ollama. What a figure shows of the code itself (the
  tools, the requests) comes from the code, too: `test/book-code.test.ts`
  fails when it no longer matches, and with `-u` writes it again. Follow
  the charts' rules in `kit.tsx`: one axis, a legend, a table view, and both
  themes.

The scorecard's points are in `book/logic/scores.ts`, each fault with its kind.
`test/book-scores.test.ts` writes the chapter's two tables from there with `-u`,
and names every heading, reason and sentence that says something else.

`test/book.test.ts` checks that the contents match the pages, that every
link in the book still resolves, to its page, heading, file or line, that
every figure the book names exists, and that its data still matches the
session it came from; `npm run check` runs it. `scripts/build-pages.mjs`
publishes the book, with the recorded sessions, on each push to `main` that
touches it: on the site the book is the app's own reader
(`vite.book.config.ts`), so its figures work there too. The script also
keeps the addresses that ten of the chapters had before they moved into the
book from a guide of their own (`docs/01-…` to `docs/10-…`).
