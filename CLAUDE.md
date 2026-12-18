# CTB Code

Notes for anyone, person or agent, working in this repository.

## The book: CTB Code Internal

`book/` is a book on how large language models and AI coding agents work,
from the basics up. It is read in the app (**CTB Code Internal** in the
sidebar) and on the tutorials site at `/book/`, and it grows out of CTB
Code's own runs.

After each scored run (`docs/10-scorecard.md`, *Adding a run*):

- Add what the run taught at the top of `book/lessons.md`: what happened,
  what changed because of it, and the chapter that explains it.
- Write or extend that chapter. A chapter still to come is a bold title
  without a link in the contents of `book/index.md`; once a run gives it
  something real to show, write its page, link it there and number it.
- Ground every claim in something measured or found: a run's trace, a
  session in `docs/sessions/`, the model's own files, or a source you can
  cite. Do not write what was not checked.
- Link into the source as `../src/….ts#text on the line`, so the app can
  show that line, and to the guide as `../docs/….md`.
- Short sentences, plain words, for a reader new to the subject. Each
  chapter ends with *Try it*: where in the app to see what it describes.

`test/book.test.ts` checks that the contents match the pages and that every
link in the book and the guide still resolves; `npm run check` runs it.
`scripts/build-pages.mjs` publishes the book with the guide on each push to
`main` that touches either.
