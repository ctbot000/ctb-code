# Scorecard

[Comparing models](08-comparing-models.md) says what to look at in a race;
this chapter keeps the results. In each run below, every lane got the same
task from the same commit, and each lane gets two scores: one for its
**model** and one for its **harness**. A lane is one of each, and a poor run
can be the fault of either. Newest run first; each run links to its session,
published read-only, as CTB Code showed it.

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

## The models

What each model is, by its maker's account, and how the runs here used it.
Sizes, windows and benchmark scores are the makers' own figures.

| | GLM-5.4 | ornith-1.5:9b |
|---|---|---|
| Maker | Zhipu AI (Z.ai) | Ornith Team |
| Released | not stated | 2026-08-19 |
| Parameters | not published | 8.95B, dense |
| Where it runs | Z.ai's API | anywhere: open weights, MIT license |
| Context window | 1M tokens | 256K tokens |
| Output limit | 128K tokens | not stated |
| Input | text, images, video, files | text, images |
| Thinking | always on | on by default |
| Price per 1M tokens | $1.40 in, $0.26 cached, $4.40 out | none |

How the runs here served them:

| | GLM-5.4 | ornith-1.5:9b |
|---|---|---|
| Served by | Z.ai, OpenAI-compatible API | Ollama 0.40.22 |
| On | Z.ai's servers | a MacBook Air: M5, 16 GB |
| Quantization | not stated | 4-bit (Q4_K_M), 6.6 GB |
| Context window | 1M tokens | 32K tokens (`num_ctx`) |
| Output per request | up to 32K tokens | up to 16K tokens |
| Reasoning effort | low | no setting |
| Sampling | Z.ai's defaults | Ollama's defaults |

**GLM-5.4.** Z.ai calls it the first model built on a Loop Transformer: 28
layers of the GLM-5 base model, at the 750B scale, run twice over, which Z.ai
says brings it level with models of 2 to 3 trillion parameters. It gives no
total or active parameter count. Its thinking cannot be switched off. Z.ai
suggests reasoning effort `max`; CTB Code's profile asks for `low`, to keep a
lane quick and cheap, and still 7.2k of its 16.1k output tokens in the run
below were reasoning.

**ornith-1.5:9b.** The smallest Ornith-1.5 (Ollama also has 35B, 122B and
397B ones). Its card says Ornith-1.5 extends Ornith-1.0, which was built on
Qwen3.5 and Gemma 4 with further pre-training, mid-training and
post-training, and that it improves itself by reinforcement learning on tasks
it sets itself. Its GGUF metadata gives the Qwen3.5 layout: 32 layers, full
attention in every fourth and linear attention in the rest, with a 456M
vision encoder beside the 9B. The card reports 70.6 on SWE-bench Verified and
46.2 on Terminal-Bench 2.1, from the maker's own runs. Here it ran 4-bit, in
an eighth of its window, on a 16 GB laptop, and with Ollama's default
sampling rather than the settings the card suggests for coding (temperature
0.6, top_p 0.95, top_k 20).

Sources, read on 2026-12-18: Z.ai's [GLM-5.4
overview](https://docs.z.ai/guides/llm/glm-5.4) and
[pricing](https://docs.z.ai/guides/overview/pricing); the [Ornith-1.5-9B
model card](https://huggingface.co/ornith-ai/Ornith-1.5-9B) and [Ollama's
ornith-1.5 page](https://ollama.com/library/ornith-1.5); `ollama show
ornith-1.5:9b` for the layout.

## 2026-12-16 · A daily reward

**In short:** GLM-5.4 built the whole feature in under six minutes for
$0.73, and two small fixes are left; ornith-1.5:9b read for 28 minutes and
changed nothing.

**See it** as CTB Code showed it:
[the session](https://ctbot000.github.io/ctb-code/sessions/2026-12-16-daily-reward/),
read-only. Both lanes side by side, every tool call with what went back to
the model, and each lane's inspector: its trace (the newest 200 entries, all
the app saved back then) and its changes.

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

**Finished afterwards** (2026-12-19), outside CTB Code: the test's reload
replaced with a fresh page in the same browser, the button added to the
gated title's list and to its test, and one more fix that no test had
covered. When a guest's progress is joined to a login's, the reward kept
whichever was taken last, so a guest's first day could end a login's
six-day streak; now the days either of them took it count as one run. All
1,587 tests of the game passed, and the feature shipped as kids-world
[`150f8fe`](https://github.com/ctbot000/kids-world/commit/150f8fe). The
book tells the story in
[Checking an agent's work](../book/checking-the-work.md).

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
[trimming](../src/main/agent/loop.ts#export%20function%20trimToolResults) ran 10
times, turning 54 of the 62 tool results into stubs that say "Run it again
if you need it". The model did. Each trim also rewrote the start of the
conversation, so Ollama could not reuse the prompt it had already processed:
the first token took 50 seconds on average after a trim and 11 seconds
otherwise, about six extra minutes in the last 28 requests alone. Most of
the blame is the model's, which never made a plan; but a window that holds
three files at a time gave it little chance to.

### What changed in CTB Code after this run

The four changes this run suggested are in; the next run will show what they
are worth.

- **A warning before the cap.** Five requests before the end of a turn, the
  loop tells the model how many are left and asks it to check its work and
  sum up; on the last request it asks for the summary instead of more tool
  calls ([addReminders](../src/main/agent/loop.ts#private%20addReminders)).
  The cap itself is still 40 requests, a setting.
- **Reads sized to the window.** A `Read` returns at most about 8% of the
  window, in whole lines, and says which `offset` to read on from: some
  9,000 characters in a 32K window, where it used to return up to 17,000
  with the middle cut out
  ([maxReadChars](../src/main/agent/loop.ts#get%20maxReadChars)).
- **Stubs that say what they replaced, and remarks on re-reading.** A stub
  names the call, and for a `Read` the lines it held. A model that reads the
  same lines a third time in a turn is told so, and one that goes 20
  requests without a Write or Edit is asked to start on the change, or to
  answer ([rereadRemark](../src/main/agent/loop.ts#private%20rereadRemark)).
- **Deeper, rarer trims.** Trimming still starts at 70% of the window but
  now goes down to 30% instead of 50%, so each trim frees twice the room,
  and a local model has to process its whole prompt again about half as
  often ([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).

Found later, reading the run again for the book: Ollama reports how much of
each prompt it reused (`prompt_eval_cached_count`), and CTB Code had ignored
it. Local lanes now show those tokens as *from cache*, as hosted lanes do
([ollama.ts](../src/main/providers/ollama.ts#prompt_eval_cached_count)).

Not tried yet: sending ornith the sampling settings its card suggests.

## Adding a run

For each run, write down the date and time (KST), the project and commit,
the prompt word for word, the lanes and their permission mode, and the turn
summary each lane ends with: requests, tool calls, tokens, cost, time, and
why it stopped. Then check the work yourself: read each diff and run the
tests, the lane's own included. Score each lane's model and harness with the
table above, giving a reason for each score, add a row to Results, and put
the run's section at the top. A model that is new here goes into The models,
from its maker's pages, with how the run served it.

Then publish the session, before removing its lanes (their changes go with
them):

```bash
node scripts/export-session.mjs <session id> <date-and-name>
```

It writes `docs/sessions/<date-and-name>.json`: the session as the app shows
it and each lane's diff, with your home folder, user name, host name, git
email, API keys and cookies taken out. Read it before you commit it, since
tool results hold whatever the commands printed. The tutorials site then
shows it at `sessions/<date-and-name>/`, drawn by the app's own components
([viewer.tsx](../src/renderer/src/viewer.tsx)).

Last, write down what the run taught, in the book. Each lesson goes at the
top of [Lessons from the runs](../book/lessons.md), with what changed
because of it and the chapter that explains it, and that chapter is
written or extended to cover it. The rules for writing it are in the
repository's
[CLAUDE.md](https://github.com/ctbot000/ctb-code/blob/main/CLAUDE.md).
