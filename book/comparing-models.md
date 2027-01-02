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
| A model of your own | made in Settings | made in Settings |

Across a row the model is the same and only the harness differs; down a
column, the other way round. The Claude row is the exception for now: its two
lanes are one release apart. To compare harnesses on Claude, first set the
Claude Code profile's model id to `claude-opus-5-5` in **Settings**.

```widget model-or-harness
The fifth scored run: one task, three models, two harnesses. Group the lanes by
model to see what the harness changes, or by harness to see what the model does.
```

## One run, for example

The task: *"The add() function in math.js is wrong. Fix it, then run `node
test.js` to check."* (from CTB Code's live test, December 2026):

| Lane | Outcome |
|---|---|
| Local · ornith-1.5:9b | Fixed it and ran the test: 4 requests, 4 tool calls, 9.6k tokens in, 307 out, free, 27 s |
| GLM-5.4 · Z.ai | Fixed it and ran the test; under $0.01 |
| Claude Code harness · GLM-5.4 | Fixed it and ran the test: 3 requests, 4 tool calls, 40k tokens in (29k from cache), 314 out, $0.025, 18 s |

Same model, two harnesses, and the Claude Code harness used more tokens: its
prompt and tools are larger ([What fills the window](what-fills-the-window.md)).
On a task this small that is overhead; on large tasks its extra tools and
skills earn their keep. One run proves little, since models are not
deterministic: run a task a few times before drawing conclusions. The
[Scorecard](scorecard.md#who-is-ahead) keeps the runs since. It gives each lane's
model and harness their points, and ranks the lanes by them.

## One model, six runs

Claude Haiku 5.5 has had the same sentence six times, *Add a speed game for addition*, in
the same harness and at the same level of thinking:

| | 25 December | 28 December | 29 December | 30 December | 30 December, evening | 2 January |
|---|---|---|---|---|---|---|
| Time | 1 min 26 s | 1 min 43 s | 2 min 27 s | 2 min 47 s | 2 min 30 s | 1 min 58 s |
| Cost | $0.03 | $0.03 | $0.05 | $0.05 | $0.09 | $0.04 |
| Lines added | 637 | 588 | 1,057 | 916 | 1,016 | 748 |
| Its own tests, all passed | 19 | 24 | 24 | 37 | 18 | 12 |
| The worst fault | the help teaches carrying the wrong way round | a note gives the answer away | a note speaks of a carry where there is none | nobody sees the result of a round | a note speaks of a carry where there is none | a round that never ends |
| Points of the model, of 100 | 85 | 89 | 92 | 74 | 93 | 83 |

These are six whole games, and no two are alike. Each passes its own tests, and each has a
fault that they do not see. The project changed little in between: five commits, and two of them
added a game. What differs is the draw ([The next
token](the-next-token.md#why-the-same-task-gives-different-runs)). The cost can jump, too: almost
half of the fifth one is a single request, after a page with a long text ([What fills the
window](what-fills-the-window.md#one-long-result)). So ten points more, in one run, do not make a
lane the better one. Qwen4-35B-A3B on CTB Code's loop got 39 points for this sentence. Two days
later, with three times the window, it got 16, and twenty hours after that 59. How sure a place is,
the [Scorecard](scorecard.md#how-sure-is-a-place) works out.

## A fair race

- Give every lane the same permission mode. *Auto-accept edits* keeps lanes
  moving without hiding commands.
- Start from a clean, committed state, so every lane sees the same code.
- Remember what each model was asked to spend: effort levels, and how much
  each model thinks, change both quality and cost.
- Lanes on the same model of your own work one after the other, so that each
  one's time is its own ([A model on your own
  computer](a-model-on-your-computer.md)).
- Prices are list prices from the date in each profile; the costs shown are
  estimates. Each request is priced on its own, since some models charge more
  for a long prompt: Haiku 5.5 takes five times as much for one of more than
  100,000 tokens. OpenRouter and Kilo say with each answer what it cost, and
  there the lane shows that
  ([costIn](../src/main/providers/openai.ts#export%20function%20costIn)).

## Free models

Five models that cost nothing are built in: a hosted API gives each away up to a
limit (as of 31 December 2026). Each has two profiles, one for CTB Code's loop and
one for Claude Code's harness. The same hosts have more, free or not ([Any other
model](#any-other-model)).

| Model | How much is free | Its key |
|---|---|---|
| Nemotron 3.5 Super VL · Kilo | up to an hourly limit that Kilo does not publish. Without a key, we reached it after about 100 requests in ten minutes, and another time after about 65 in twenty | none, or `KILO_API_KEY` for a limit of your own |
| GLM-5.3 · OpenRouter | [20 requests a minute and 50 a day](https://openrouter.ai/docs/api_reference/limits), or 1,000 a day once you have bought $10 of credit | `OPENROUTER_API_KEY` |
| Nemotron 3.5 Super VL · NVIDIA | up to 40 requests a minute, [for evaluation only](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf) | `NVIDIA_API_KEY` |
| Gemini Helium · Google | about 5 requests a minute and 20 a day, [as others report](https://github.com/frbelotto/health-coach-bot/issues/45). Google shows you yours in AI Studio. A project with billing on pays | `GEMINI_API_KEY` |
| GLM-4.7-Flash · Z.ai | [all of it](https://docs.z.ai/guides/overview/pricing), but the server is overloaded | `ZAI_API_KEY`, as for GLM-5.4 |

The start page and Settings say which key is missing, and where to make it
([HOSTS](../src/shared/hosts.ts#export%20const%20HOSTS)).

**In Claude Code's harness** it is the same model, with the same key and the same
limit. Two of the five hosts cannot answer Claude Code in its format. There CTB
Code translates ([From one format into
another](wire-formats.md#from-one-format-into-another)).

**Count requests, not tokens.** Every step of the loop is one request. The small
task below took seven to nine of them on CTB Code's loop, and nine to seventeen in
Claude Code's harness. A big one can take all of the 40 that a turn may have. So
50 a day is one big task, and 20 a day is a small one or two. The report on
Gemini has about 500 a day for the smaller `gemini-3.5-flash-lite`: put that
model in the profile if 20 are too few.

**Your prompts are part of the price**, and your code is in them. Google [uses
them](https://ai.google.dev/gemini-api/docs/pricing) to improve its products,
NVIDIA logs them, and some of [Kilo's free
models](https://kilo.ai/docs/gateway/usage-and-billing) require that they may be
collected. We found no policy of Decart, which runs GLM-5.3 for OpenRouter. So use
these for code that anyone may see.

**They are not equally ready.** On 31 December and 1 January some of them got a
small task: mend one function, write a second, and test both. We then ran 8 checks
that the model had not seen.

| | On CTB Code's loop | In Claude Code's harness |
|---|---|---|
| Nemotron 3.5 Super VL · Kilo | 7 requests, 16 seconds: 8 of 8 | not run: the server was down that day |
| Nemotron 3.5 Lightning · Kilo | 9 requests, 26 seconds: 8 of 8 | 17 requests, 68 seconds: 8 of 8 |
| the same again | 9 requests, 30 seconds: 5 of 8, since its discount function returned the discount, not the new price | 9 requests, 30 seconds: 8 of 8 |
| through the translator | | 12 requests, 36 seconds: 8 of 8 |
| the same again | | 8 of 8, but Kilo's hourly limit ended it at the 13th request, before its own tests had passed |
| GLM-4.7-Flash · Z.ai | 18 requests, 14 refused as overloaded: gave up at the fifth step | 34 requests, 24 refused. We stopped it after 100 seconds: 8 of 8, but its own tests had not passed |
| the same again | | 29 requests, 23 refused. We stopped it after 300 seconds: the same |

- **Kilo had no key from us**, and needs none. But from 11:45 KST on 1 January to
  09:08 on the 2nd it answered all we asked of Nemotron 3.5 Super VL with *503,
  temporarily unavailable*. So we took another of its free models, Nemotron 3.5
  Lightning. **More models…** on the start page has it.
- **Kilo needs no translator.** We sent it two of the runs through ours anyway, to
  try that with a real model.
- **Claude Code's harness reads more**: 12,700 tokens in the first request, and
  126,000 to 259,000 in a whole run. CTB Code's loop read 33,000 in a run. Here
  that costs nothing. On a model that you pay for, it does.
- **Claude Code is more patient.** It sends a request eleven times before it gives
  up, and CTB Code's loop six times. On an overloaded server it gets further, and
  takes longer.

**A free model can be down for a day, and its host knows.** [The ninth scored
run](scorecard.md) had two lanes with Nemotron 3.5 Super VL. They asked Kilo for one
and for three minutes, and got nothing but that 503. Kilo runs no model itself, and
neither does OpenRouter. They pass a request on to whoever does, and keep count of how
those are. Anyone may ask, without a key:
[`…/models/nvidia/nemotron-3.5-super-vl:free/endpoints`](https://openrouter.ai/api/v1/models/nvidia/nemotron-3.5-super-vl:free/endpoints)
has a `status` for each server behind a model. 0 means that it is well, and less than
0 that it is not. On the morning of 2 January both had -2 for the only server of this
model, and OpenRouter counted it as up for 69% of the last day.

So the start page asks them now, at most once a minute, about each such model in your
profiles. If none of its servers is well, it says: *"Kilo has trouble with this model
now, so a lane may get no answer"*
([inTrouble](../src/main/providers/gateway-trouble.ts#export%20async%20function%20inTrouble)).
It is a hint, and no more. In five minutes of that morning, three of 15 requests got
through after all. And when a lane has got nothing but errors from a hosted API, its last
line says where the trouble is, and how to go on with another model
([troubleAt](../src/shared/hosts.ts#export%20const%20troubleAt)).

We have no key for the other three, so none of them has run a task here yet, in
either harness. We know that their servers answer at the addresses in the
profiles, and turn a wrong key away.

## Any other model

These five hosts have many more. On 1 January 2027 their lists had 827 for an agent
to work with. Many are there twice: Kilo and OpenRouter share 333.

| Host | In its list | For an agent | Free of those |
|---|---|---|---|
| Kilo | 482 | 428 | 14 |
| OpenRouter | 489 | 343 | 15 |
| Google | 37 | 22 | 2, and some more as long as billing is off |
| Z.ai | 21 | 21 | 3 |
| NVIDIA | 33 | 13 | 13 |

**More models…** on the start page shows them all, the newest first. So does **Add
lane** in a session, and **Choose a model** in Settings. Search by name, host or
both, such as *kimi openrouter*, and choose a harness. That makes a profile like any
other ([hostProfile](../src/shared/host-models.ts#export%20function%20hostProfile)).

**The lists are live.** CTB Code asks for them when you open the picker, and keeps
them for an hour ([hostModels](../src/main/providers/host-lists.ts#export%20async%20function%20hostModels)).
[OpenRouter](https://openrouter.ai/api/v1/models) and Kilo say all that it has to
know: the window, the prices, and whether a model can call tools. NVIDIA gives bare
names, and Google and Z.ai give nothing without a key. What is missing there stands
at [models.dev](https://models.dev), an open catalogue of models and their hosts. None
of this needs a key. With yours for Google, its own list decides which of its models
are still there.

**What is left out** cannot do the work, or nobody says that it can. An agent needs a
model that calls tools and answers in text, at once. Some only paint, speak or compare
texts. 92 of OpenRouter's answer in batches, hours later. And of 17 of NVIDIA's the
catalogue knows nothing.

**What a row tells you:**

- *needs …* names the variable with the key that is missing. Kilo's free models do
  without.
- *learns* means that your prompts may be used for training.
- *until …* is the day on which the host takes the model away. On 1 January, 34 had
  one.
- *varies* in place of a price means a router, such as *Auto Router*: it picks a model
  for each request, and you pay what that one costs.
- **Claude Code** is greyed out where the window is too small for its harness. Six
  models are like that, such as Qwen3 14B. They run on CTB Code's loop.

**They cost money, unless they say *free*.** The account that your key belongs to
pays. The prices go from $0.02 to $30 for a million tokens in the prompt, and half of
them are $0.50 or less.

**To be in a list is not to work.** At 21:03 KST on 1 January we asked each of Kilo's
14 free models for a single tool call. 11 made it, and three were down. One of the 11,
Solar Mini 4.5, answers in OpenAI's format alone, though Kilo speaks Anthropic's, too.
So in Claude Code's harness it gets the translator. Some then got the small task from
above, each with the profile that the picker makes:

| | On CTB Code's loop | In Claude Code's harness |
|---|---|---|
| Solar Mini 4.5 · Kilo | 6 requests, 13 seconds: 8 of 8 | 6 requests, 34 seconds, through the translator: 8 of 8 |
| Flint v1.1 · Kilo | 6 requests: 8 of 8. We stopped it after 170 seconds, in the middle of its last words | 8 requests, 88 seconds: 8 of 8 |
| Beam · Kilo | 8 of 8 in 13 seconds, but Kilo's hourly limit took its last words | not run |
| Auto Free · Kilo | not run | the hourly limit ended it at the eighth request, before it had changed a file |
| GLM-4.5-Flash · Z.ai | overloaded: refused six times in 74 seconds | not run |
| GLM-4.6V-Flash · Z.ai | not run | 8 requests answered, and 7 refused as overloaded. We stopped it after 170 seconds. Three of its four edits had failed |

No model that costs money has run with a profile from the picker. We have no key for
Kilo, OpenRouter, NVIDIA or Google, and our account at Z.ai has no credit now.

## Your own models

Is there another computer in your network that runs models, with oMLX, LM
Studio, vLLM, llama.cpp or Ollama on it? In Settings, **Add server** takes its
address and the name of the environment variable that holds its key. Any page
of the server will do for the address, such as its dashboard. CTB Code then
asks the server the rest ([askServer](../src/main/providers/own-servers.ts#export%20async%20function%20askServer)):

- which models it runs, and how long a prompt and an answer each takes;
- which formats it speaks. OpenAI's or Ollama's is for CTB Code's loop, and
  Anthropic's for Claude Code's harness;
- how hard a model may think, where the server knows. llama.cpp's reads that from
  the model's chat template.

Under *On your servers but not in a profile*, one click makes a profile of a
model, in the harness of your choice
([serverProfile](../src/shared/servers.ts#export%20function%20serverProfile)).
It asks for a window of 65,536 tokens at most, whatever the model could take:
a longer prompt needs more memory, and a computer of your own reads it slowly.
Change that in the profile if yours has the memory, or if it has less. oMLX can
measure it: its *Context Benchmark* tries how long a prompt can get, and from
then on the server gives that as the model's window.

llama.cpp gives the window that it was started with, and has set the memory for
it aside. So there a profile asks for all of it. In one under 49,152 tokens
Claude Code can do nothing. Then Settings offers the model for CTB Code's loop
alone, and says why
([tooSmallForClaudeCode](../src/shared/servers.ts#export%20const%20tooSmallForClaudeCode)).
The start page says when a server is off, or the whole computer, or when the model is no
longer there. It keeps asking until there is an answer ([When nothing
answers](a-model-on-your-computer.md#when-nothing-answers)).

Ollama on this computer needs no server in the list. Under *Installed in Ollama
but not in a profile*, Settings has the models that you have pulled.

Settings also lists the model profiles, and **Add profile** makes one by hand:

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

## Try it

- Give *GLM-5.4 · Z.ai* and *Claude Code harness · GLM-5.4* the same small bug
  to fix. It is one model in two harnesses, so what differs is the harness. The
  line at the end of each turn has the requests, the tool calls, the tokens, the
  cost and the time.
- Open **Compare changes** to read the two diffs side by side.
- Or compare the harnesses for nothing: *Nemotron 3.5 Super VL · Kilo* and *Claude
  Code harness · Nemotron 3.5 Super VL · Kilo* are free, and need no key.
- Open **More models…** on the start page, and tick *Free only*. What does *kilo*
  have today? Give two of them the same task.
- If the run is worth keeping, [Scorecard](scorecard.md#adding-a-run) says how to
  record it, so that it can be compared with the next one.
