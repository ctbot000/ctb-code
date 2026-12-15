# Scorecard

[Comparing models](08-comparing-models.md) says what to look at in a race;
this chapter keeps the results. In each run below, every lane got the same
task from the same commit, and each lane gets two scores: one for its
**model** and one for its **harness**. A lane is one of each, and a poor run
can be the fault of either. Newest run first.

## How a lane is scored

Nothing is taken from a lane's own account of its work. After the run, its
diff is read and the tests are run: the project's and the lane's own.

| | Model: what it did with the task | Harness: how well it carried the model |
|---|---|---|
| 5 | Done and checked; nothing to fix | Nothing got in the way |
| 4 | Done; small fixes needed | One problem that cost the result a little |
| 3 | Partly done, or done with real fixes needed | Problems that cost much time, money or result |
| 2 | A start, little of use | Problems that likely decided the outcome |
| 1 | Nothing of use | Broke the run: a crash, lost work, calls it could not read |

## Results

| Date (KST) | Task | Lane | Model | Harness |
|---|---|---|---|---|
| 2026-12-16 | A daily reward | GLM-5.4 · Z.ai | 4 | 4 |
| 2026-12-16 | A daily reward | Local · ornith-1.5:9b | 1 | 2 |

## 2026-12-16 · A daily reward

**In short:** GLM-5.4 built the whole feature in under six minutes for
$0.73, and two small fixes are left; ornith-1.5:9b read for 28 minutes and
changed nothing.

**The task**, sent at 02:02 KST: *"Provide a daily reward."* Two lanes, each
a git worktree of [kids-world](https://github.com/ctbot000/kids-world) at
[`8fc0599`](https://github.com/ctbot000/kids-world/commit/8fc0599), a browser
game of about 700 files and 238,000 lines of JavaScript. One line and no
hints: a lane has to find out what a reward could be in this game and where
it would go. Both lanes ran in *Bypass permissions* and in CTB Code's own
loop, so this run compares models; the harness scores say how well the loop
carried each one.

| | GLM-5.4 · Z.ai | Local · ornith-1.5:9b |
|---|---|---|
| Ended | at the cap of 40 requests | at the cap of 40 requests |
| Tool calls | 43: 37 Bash, 2 Write, 1 Edit, 1 Read, 2 TodoWrite | 62: 33 Read, 23 Grep, 3 Glob, 3 Bash |
| Changed | 8 files edited, 2 added, +341 lines | nothing |
| Tokens in | 2.17M, 96% of them from the cache | 646k |
| Tokens out | 16.1k, 7.2k of them reasoning | 12.0k |
| Cost | $0.73 | free (runs locally) |
| Time | 5 min 39 s | 28 min 24 s |
| Context at the end | 80k of 1M | 25k of 33k, after 10 trims |

### GLM-5.4 · Z.ai: model 4, harness 4

It read the README, found where coins live (the player's profile, which the
island keeper copies between devices and merges), wrote down a plan, and
built the whole feature the way the game builds others:

- A shared module, `public/js/shared/daily.js`: 10 coins on the first day,
  2 more for each day in a row up to 20, and 30 more on every seventh; miss
  a day and it starts again. One reward per calendar day by the device's
  clock, and a clock turned back waits.
- The reward kept in the profile, cleaned and merged by the keeper with the
  rest of it (the profile changed last wins, as it does for coins), and
  joined in when a guest logs in.
- A 🎁 Daily reward button on the title screen that wiggles while one is
  waiting (unless the player asked for reduced motion), a window to take it
  in, a toast.
- A What's new entry, a README paragraph, 7 unit tests and an end-to-end
  test.

Along the way it caught a bug of its own before any test ran (a date check
that could never work) and fixed the two unit tests it had got wrong.

**Checked afterwards:**

- All 1,434 unit tests pass, its own 7 among them, and so do the project's
  other 150 end-to-end tests.
- Its end-to-end test **fails as written**. After `page.reload()` it expects
  the reward to stay taken, but the test helper puts a fresh profile into
  `localStorage` with Puppeteer's `evaluateOnNewDocument`, which runs again
  on every reload. Without those three lines the test passes, seventh-day
  bonus and all, so the feature works. The lane never ran it: the cap came
  first.
- **A gap.** On a server where nobody plays without a login, the title
  screen hides its buttons by id (`#title.gated :is(…)` in `style.css`), and
  the new `#btn-daily` is not in the list, so a guest who must log in first
  still sees 🎁 Daily reward. The model had looked there and decided "CSS
  handles the gate presumably". Adding the button to the end-to-end test of
  the gated title makes that test fail.
- A harmless slip: a `grep` for "Daily reward is taken" found nothing because
  the test it had just written says "daily". It blamed the emoji and the
  locale, then checked the file another way.

**Model 4/5.** A complete feature, put where the game would put it, with
tests, in under six minutes. Two small fixes are left: three lines of a test
and one selector.

**Harness 4/5.** No errors in 40 requests, every tool call well-formed, and
96% of the input read from Z.ai's cache (still three quarters of the cost,
since every request sends the whole conversation again). The one problem was
the budget: the [cap of 40 requests](../src/main/agent/loop.ts#Stopped%20after)
ended the turn just after `npm ci`, one request before the end-to-end test
that would have shown the wrong assertion. The model was never told the end
was near, so the turn ended without a summary, only the notice.

### Local · ornith-1.5:9b: model 1, harness 2

It searched for "daily", "reward", "lastLogin" and the like, read file after
file, and at every step decided it had to understand more before starting:
62 tool calls, all reads and searches, and no plan or edit. Its calls were
all well-formed (none had to be recovered from text), and only one failed: a
Read of a file that does not exist.

- It read `profile.js` 10 times and `main.js` 8 times, a range at a time,
  getting back what trimming had taken out of its context.
- `git branch -a` showed it its own lane's branch,
  `ctb/…-local-ornith-1-5-9b-…`, and it took the model's name for a clue to
  the project ("The game is 'Ornith'") and went looking for bird features.
- It read a system prompt written for another agent in the project and
  followed it as its own. That prompt held the project's conventions, so no
  harm was done here, but a model that obeys instructions it finds in files
  can be steered by whoever wrote them.

**Model 1/5.** Nothing to show for 28 minutes.

**Harness 2/5.** The wire work was right: Ollama's native API with
`num_ctx` 32,768 (Ollama alone would have used 4,096; see [The context
window](05-context-window.md)), and every call parsed. The window was the
problem. A tool result may take up [15% of the
window](../src/main/tools/types.ts#export%20function%20clip), here about
17,000 characters, so the prompt and three reads passed the 70% mark, and
[trimming](../src/main/agent/loop.ts#private%20trimOldToolResults) ran 10
times, turning 54 of the 62 tool results into stubs that say "Run it again
if you need it". The model did. Each trim also rewrote the start of the
conversation, so Ollama could not reuse the prompt it had already processed:
the first token took 50 seconds on average after a trim and 11 seconds
otherwise, about six extra minutes in the last 28 requests alone. Most of
the blame is the model's, which never made a plan; but a window that holds
three files at a time gave it little chance to.

### What this run says to change in CTB Code

- **Warn before the cap.** A few requests before `maxStepsPerTurn`, tell the
  model to check its work and say where it stands, so that a lane that runs
  out leaves its tests run and a summary rather than a bare notice. And 40
  requests is tight for a feature in a large project.
- **Size reads to the window.** In a 32K window, a Read of up to 2,000 lines
  is too much at once; a smaller default for small windows keeps several
  files in view.
- **Say what a stub replaced, and notice re-reading.** A stub could name the
  file and lines it held, and the loop could say so when a model reads the
  same lines again, or goes 20 requests without an edit, as it already does
  for an announced action with no tool call.
- **Trim further, less often.** Trimming to well under 50% means fewer
  trims, so a local model processes its whole prompt again less often, at
  the price of more context lost each time.

## Adding a run

For each run, write down the date and time (KST), the project and commit,
the prompt word for word, the lanes and their permission mode, and the turn
summary each lane ends with: requests, tool calls, tokens, cost, time, and
why it stopped. Then check the work yourself: read each diff and run the
tests, the lane's own included. Score each lane's model and harness with the
table above, giving a reason for each score, add a row to Results, and put
the run's section at the top.
