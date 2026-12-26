# Comparing models

A session runs up to five lanes side by side. Each lane is a **model** in a
**harness** (CTB Code's loop or Claude Code), working in its **own copy** of
your project. The composer sends one message to every idle lane you have
selected, so they all get the same task from the same starting point.

## Each lane gets its own workspace

Agents editing one folder at the same time would overwrite each other, and you
could not tell whose change was whose. So when you create a session you choose
([workspace.ts](../src/main/workspace.ts)):

| Isolation | What a lane gets | Use it for |
|---|---|---|
| Git worktree per lane | a git worktree on its own branch (`ctb/…`), sharing the repository's history | git projects (the default) |
| Copy per lane | a plain copy (without `node_modules` and build output), made a git repository with one baseline commit | folders that are not git repositories |
| Shared folder | your folder itself, for every lane | questions that change nothing |

A worktree starts from the last commit: uncommitted changes in your folder are
not in it (the New session dialog warns you). Worktrees live in
`~/.ctb-code/workspaces`. Removing a lane removes its worktree, but keeps its
branch if the agent committed to it.

**Compare changes** shows every lane's diff against where it started,
committed or not, side by side.

## What to compare

- **Did it work?** Read the diff, run the tests. A tidy explanation over a
  wrong fix is still a wrong fix.
- **Tool calls.** How many, and were they sensible? Did it read before
  editing, and check its work afterwards?
- **Reliability.** Small local models write tool calls as text (the **from
  text** badge), call tools that do not exist, or say "I'll fix it now" and
  stop without a call (the loop explains this in a notice). Large models
  rarely do.
- **Requests and tokens.** Shown at the end of each turn: requests, tool calls,
  tokens in and out, how much came from the cache, cost, time.
- **Context.** How much of the window the lane used, and how much of that was
  there before the task began.

## Separate the model from the harness

The default profiles pair models and harnesses so you can change one at a
time:

| | CTB Code's loop | Claude Code |
|---|---|---|
| Claude Opus | Claude Opus 5.5 · API | Claude Code · Opus 5.6 |
| GLM-5.4 | GLM-5.4 · Z.ai | Claude Code harness · GLM-5.4 |
| Ornith 1.5 9B (local) | Local · ornith-1.5:9b | Claude Code harness · local ornith-1.5 |

Across a row the model is the same and only the harness differs; down a
column, the other way round. The Claude row is the exception for now: its two
lanes are one release apart. To compare harnesses on Claude, first set the
Claude Code profile's model id to `claude-opus-5-5` in **Settings**.

## One run, for example

The task: *"The add() function in math.js is wrong. Fix it, then run `node
test.js` to check."* (from CTB Code's live test, December 2026):

| Lane | Outcome |
|---|---|
| Local · ornith-1.5:9b | Fixed it and ran the test: 4 requests, 4 tool calls, 9.6k tokens in, 307 out, free, 27 s |
| GLM-5.4 · Z.ai | Fixed it and ran the test; under $0.01 |
| Claude Code harness · GLM-5.4 | Fixed it and ran the test: 3 requests, 4 tool calls, 40k tokens in (29k from cache), 314 out, $0.025, 18 s |

Same model, two harnesses, and the Claude Code harness used more tokens: its
prompt and tools are larger (see [The context window](05-context-window.md)).
On a task this small that is overhead; on large tasks its extra tools and
skills earn their keep. One run proves little, since models are not
deterministic: run a task a few times before drawing conclusions. The
[Scorecard](10-scorecard.md) keeps the runs since, with each lane's model
and harness scored.

## A fair race

- Give every lane the same permission mode. *Auto-accept edits* keeps lanes
  moving without hiding commands.
- Start from a clean, committed state, so every lane sees the same code.
- Remember what each model was asked to spend: effort levels, and how much
  each model thinks, change both quality and cost.
- Lanes on the same local model work one after the other, so that each one's
  time is its own ([One lane at a time](05-context-window.md)).
- Prices are list prices from the date in each profile; the costs shown are
  estimates. Each request is priced on its own, since some models charge more
  for a long prompt: Haiku 5.5 takes five times as much for one of more than
  100,000 tokens.

## Your own models

Settings lists the model profiles, and **Add profile** makes a new one:

- **For CTB Code's loop**, any OpenAI-compatible server (LM Studio, vLLM,
  llama.cpp's server, OpenRouter) or any Ollama model: the base URL, the
  model name, the environment variable that holds its key (keys are read from
  the environment, never typed into the app), the context window, and prices
  if you want costs.
- **For Claude Code**, choose it as the engine and type a Claude model's id,
  such as `claude-haiku-5-5`. An empty base URL means your own Claude Code
  login. With an address in it, Claude Code runs on the model of that server.

The form fills in what follows from your choices: the window that goes with
the engine, and the list price of a model that CTB Code knows. What you type
yourself stays ([profiles.ts](../src/shared/profiles.ts)).

Next: [How CTB Code is built](09-how-ctb-code-is-built.md).
