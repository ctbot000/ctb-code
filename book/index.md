# CTB Code Internal

How large language models and AI coding agents work, from the first idea
to the hard parts, told through what
[CTB Code](https://github.com/ctbot000/ctb-code) shows when it runs them.

Every chapter starts from something measured in a real run: a token stream,
a timing, a bill, a bug an agent left behind. Each says where in the app to
see it for yourself. The [guide](../docs/01-what-is-a-coding-agent.md) tells
you how CTB Code works. This book tells you why models and agents behave as
they do.

## How it grows

The book is written as CTB Code is used. Each run on the
[scorecard](../docs/10-scorecard.md) is read for what it teaches. Every lesson
goes into [Lessons from the runs](lessons.md) and into the chapter that
explains it, which is written or extended for it. The chapters below
without a link are still to come; a run will make the case for each.

## How to read it

If the subject is new to you, read it in order: each chapter builds on the
ones before. In CTB Code, open **CTB Code Internal** in the sidebar. There,
links into the source open the code that is running, and links to the guide
open the guide's chapter. On the web, the book is at
<https://ctbot000.github.io/ctb-code/book/>.

Most chapters have figures you can work: a tokenizer to type into, the
model's real choices to draw from, the run replayed under other rules. Each
is drawn from the runs' recorded data, and says where its numbers came from.

```widget book-map
The book so far: open a chapter from here. The ones still to come are
dashed.
```

## Contents

### Part I · How a language model works

1. [Tokens](tokens.md): what a model reads and writes, and why everything
   is counted in them
2. [The next token](the-next-token.md): a model writes by guessing one
   token at a time, and the guess is drawn by chance
3. [One long prompt](one-long-prompt.md): how a conversation becomes the
   text a model reads, and why every request sends all of it again
4. [The window and the cache](the-window-and-the-cache.md): what a model
   keeps for every token, and why trimming a conversation can cost a minute
5. [A model on your own computer](a-model-on-your-computer.md): parameters,
   bits, memory and speed, and what a 16 GB laptop can do

- **Attention, closer up**: how each token looks back at the ones before
  it, and why the cost grows with the length
- **How a model is trained**: pre-training, post-training, and learning to
  be an agent by trial and reward

### Part II · From a model to an agent

6. [Tool calls are text too](tool-calls.md): how a model asks to act, and
   how a harness turns the asking into action
7. [The budget of a turn](the-budget-of-a-turn.md): requests, time and
   money, and why a model should know how much is left
8. [Reasoning and effort](reasoning-and-effort.md): thinking tokens, what
   they buy, what they cost, and how a model can spend a whole answer on them
9. [Context for a long task](context-for-a-long-task.md): what to keep, what
   to cut, and when to sum up instead

- **Trust**: instructions a model finds in files, and whose it should follow

### Part III · Judging the work

10. [Checking an agent's work](checking-the-work.md): read the diff, run the
    tests, have the agent use what it built, and what it took to finish one
    agent's feature

- **Benchmarks and your own tasks**: what a published score says about your
  project
- **Choosing a model**: size, price, speed and the work in front of you

### Lessons

11. [Lessons from the runs](lessons.md): every lesson so far, newest first,
    with the run it came from and the chapter that explains it
