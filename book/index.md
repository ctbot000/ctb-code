# CTB Code Internal

How large language models and AI coding agents work, from the first idea
to the hard parts, told through what
[CTB Code](https://github.com/ctbot000/ctb-code) shows when it runs them.

Every chapter starts from something you can check: a token stream, a timing,
a bill, a bug an agent left behind, or the code that does the work. Each says
where in the app to see it for yourself. CTB Code is the example all the way
through, so this is also the book on how CTB Code works.

## How it grows

The book is written as CTB Code is used. Each run on the
[Scorecard](scorecard.md) is read for what it teaches. Every lesson
goes into [Lessons from the runs](lessons.md) and into the chapter that
explains it, which is written or extended for it. The chapters below
without a link are still to come; a run will make the case for each.

## How to read it

If the subject is new to you, read it in order: each chapter builds on the
ones before. If you came for the app, start with
[What a coding agent is](what-is-a-coding-agent.md). In CTB Code, open
**CTB Code Internal** in the sidebar. There, links into the source open the
code that is running. On the web, the book is at
<https://ctbot000.github.io/ctb-code/book/>.

Most chapters have figures you can work: a tokenizer to type into, the
model's real choices to draw from, a permission gate to put a command through,
the run replayed under other rules. Each is drawn from the runs' recorded data
or runs the app's own code, and says where its numbers came from.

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

6. [What a coding agent is](what-is-a-coding-agent.md): the program around
   the model, and what each of the two does
7. [The agent loop, step by step](the-agent-loop.md): what happens between
   your message and the final answer, and what stops a turn
8. [Tool calls are text too](tool-calls.md): how a model asks to act, and
   how a harness turns the asking into action
9. [Tools](tools.md): the eight tools of CTB Code, and what each does to keep
   the work safe and its results true
10. [Permissions](permissions.md): who decides whether a call runs, and why
    a rule for one command can let in another
11. [The budget of a turn](the-budget-of-a-turn.md): requests, time and
    money, and why a model should know how much is left
12. [Reasoning and effort](reasoning-and-effort.md): thinking tokens, what
    they buy, what they cost, and how a model can spend a whole answer on them
13. [What fills the window](what-fills-the-window.md): what an agent sends
    with every request, and what it does when there is no more room
14. [Context for a long task](context-for-a-long-task.md): what to keep, what
    to cut, and when to sum up instead

- **Trust**: instructions a model finds in files, and whose it should follow

### Part III · Inside the harnesses

15. [Wire formats](wire-formats.md): one conversation in the formats of three
    providers, as it leaves the machine
16. [Inside Claude Code](inside-claude-code.md): how a program runs the real
    Claude Code, and what it can see of it
17. [How CTB Code is built](how-ctb-code-is-built.md): its processes, the way
    of a token to the screen, and a map of the source

### Part IV · Judging the work

18. [Comparing models](comparing-models.md): a fair race, and how to tell what
    the model did from what the harness did
19. [Checking an agent's work](checking-the-work.md): read the diff, run the
    tests, have the agent use what it built, and what it took to finish one
    agent's feature

- **Benchmarks and your own tasks**: what a published score says about your
  project
- **Choosing a model**: size, price, speed and the work in front of you

### The runs

20. [Scorecard](scorecard.md): who is ahead, and every scored run, with the points
    of each lane's model and harness and the reasons for them
21. [Lessons from the runs](lessons.md): every lesson so far, newest first,
    with the run it came from and the chapter that explains it
