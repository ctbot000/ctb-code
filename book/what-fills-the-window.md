# What fills the window

Everything a model knows about your task arrives in the request: the system
prompt, the tool schemas, and the whole conversation so far, every tool call
and every result. All of that, and the answer, has to fit in the context
window. [The window and the cache](the-window-and-the-cache.md) says why there
is a limit, and what it costs to cut. This chapter is about what goes in, and
what CTB Code does when there is no more room.

## What fills it

For a lane on CTB Code's own loop, three things, all re-sent with every
request:

| Part | Size | Changes? |
|---|---|---|
| System prompt ([system-prompt.ts](../src/main/agent/system-prompt.ts)) | ~400 tokens, plus the project's CLAUDE.md or AGENTS.md | no |
| Tool schemas (8 tools) | ~1,800 tokens | no |
| Conversation | grows | with every call and result |

Claude Code carries much more before you type a word. Measured in one run
(Claude Code on GLM-5.4, after a short bug-fix task):

| Category | Tokens | In the window? |
|---|---|---|
| System prompt | 1,620 | yes |
| System tools | 6,649 | yes |
| Skills | 2,072 | yes |
| Messages (the conversation) | 3,247 | yes |
| **Total** | **13,588** | |
| System tools (deferred) | 5,199 | no: loaded only when the model looks one up |
| Autocompact buffer | 33,000 | no: kept free |

About three quarters of those tokens were there before the task began.
The numbers move with each version and setup; open a Claude Code lane's
Context tab to see yours. *Deferred* tools are listed by name only, and their
full definitions are fetched when the model searches for one, which keeps
rarely used tools from costing tokens on every request. The *autocompact
buffer* is room Claude Code keeps free so it can summarize the conversation
before the window overflows.

## Why it fills up

Each time round, the loop sends the previous request again, plus the model's
last answer and the tool results. A turn that reads ten files, one after the
other, sends the first one ten times. Tool results are most often the biggest
part: a test log or a large file is thousands of tokens, and once in the
conversation it stays. In a small window, so is what the model writes itself
([Context for a long task](context-for-a-long-task.md)).

```widget window-fill
What each request of three turns held. With a million tokens the results pile
up. In a small window they have to go, and what the model wrote takes their
place. Your own words are there every time, too small to see.
```

## One long result

Most results are short, and now and then one is not. In the eighth run two lanes opened the
project's test page, to see whether all of its tests pass. The first line says so. The rest of
the page names every test, a thousand of them and more.

```widget long-result
Two turns that opened the project's test page. Cut the page's text, and see what the next
request costs Haiku, or how long it takes Muse. OpenPage cuts it at 4,000 characters now.
```

Haiku got 39,899 characters, as many as a result may have in its lane. They came to 35,451
tokens, and the prompt grew from 96,593 tokens to 132,325. That it had to read them is the
smaller part of the price. Over 100,000 tokens, everything in a request costs five times as
much: the new text, what comes from the cache, and the answer. So this one request, the last of
the turn, cost $0.042. The 25 before it cost $0.051 together. With 3,500 characters of that page
the prompt would have stayed under the mark, and the whole turn would have cost $0.053.

Muse runs on a computer of our own, and pays in time. It had written a script to get two values
from the page, and the script returned them, in one line. The page's text came along, 59,898
characters, and Muse read for 4 minutes and 40 seconds before it could go on.

The cap on a result did what it is for, and kept the window from running over. But a result can
fit the window and still be much longer than it is worth. Up to that day, a model had opened a page
23 times in the lanes that we have recorded. None of the other 21 results is longer than 3,655
characters.

So `OpenPage` now shows no more than 4,000 characters of a page, in both harnesses: its start and
its end. The answer says that there is more, and how to see it: with a script that returns the text
of just that part ([MOST_SHOWN](../src/main/tools/page.ts#const%20MOST_SHOWN)). We opened the test
page of that run again. Its first line, the one that both had come for, is still there, in 4,360
characters for Haiku and 4,476 for Muse. Haiku's turn would have cost $0.062 that way, instead of
$0.093, and Muse would have read for about 20 seconds. In the next run Muse opened the home page and
the test page in one go, and read both in 45 seconds.

And if the model needs what is missing? We made a page that runs 3,000 tests. Two of them fail,
far from the start and from the end. Haiku was asked which ones:

| | Up to 40,000 characters | Up to 4,000 |
|---|---|---|
| Found both | 2 times out of 2 | 3 times out of 3 |
| The first look at the page | 39,900 characters, and the two are not among them | 4,191 characters, and the two are not among them |
| Then, with a script that picks out what did not pass | the two, and 39,900 characters once more | the two, in 4,383 to 4,740 characters |
| The turn cost | $0.0078 and $0.0091 | $0.0025 to $0.0035 |

Ten times the text did not hold the answer either. A model that has to ask for a part anyway is
better off with a short page before it.

## How full is it?

Only the model's server can say, and only afterwards: each answer comes with
the count of the prompt it answered. So CTB Code starts from the last count
and estimates just what changed since, at 2.8 characters a token, or fewer
if the conversation has turned out denser
([PromptSize](../src/shared/prompt-size.ts#export%20class%20PromptSize)).
It estimates what the model is sent, and no more. A model's thinking goes
back to Claude and GLM, and takes up room there; a local model never sees
its own again
([sentChars](../src/main/agent/conversation.ts#export%20function%20sentChars)).
[The window and the cache](the-window-and-the-cache.md) compares this estimate
with two that were worse.

## What CTB Code does about it

Four mechanisms, in [loop.ts](../src/main/agent/loop.ts), from mild to drastic:

1. **Cap each result.** No tool result may exceed about a fifth of the
   window (between 3,000 and 60,000 characters). A longer one is cut in the
   middle, keeping its start and end, where errors and summaries usually
   are, and a note there says how much is missing
   ([clip](../src/shared/clip.ts#export%20function%20clip)). Of a web
   page, `OpenPage` shows 4,000 characters at most, however large the window
   is ([One long result](#one-long-result)). A `Read`
   gets less, about a tenth of the window, in whole lines: in a 32K window
   that is some 9,000 characters, so several files fit at once. A read that
   stops early ends between two functions where it can, and says which
   `offset` to go on from
   ([maxReadChars](../src/main/agent/loop.ts#get%20maxReadChars)). A model
   may ask for many results in one answer: together they get at most half
   the window
   ([resultRoom](../src/main/agent/loop.ts#private%20resultRoom)).
2. **Shorten what is old.** When the conversation passes 70% of the window,
   the oldest bulky tool results become one-line stubs until it is under 30%.
   Each stub says what it replaced ("Earlier output of Read src/app.ts,
   lines 1-240, removed to save context… Read those lines again only if you
   still need them"), so the model knows what it has seen. The latest
   results stay: the model has not seen them yet
   ([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).

   Once a model has written a few files, its own calls can fill the window
   with next to no results left to shorten. So where the results are not
   enough, the text of old `Write` and `Edit` calls becomes a stub, too, oldest
   first: the file on the disk has it, and the stub says to read it there. The
   newest one stays whole, however old it is, and a script in a `Bash` call
   always does, since what it did cannot be looked up
   ([trimFileWrites](../src/main/agent/loop.ts#export%20function%20trimFileWrites)).
   The transcript still shows you everything in full.

   What the model learned from old results would go with them. So the loop
   asks for it first: when a trim is due, it sends one more request with
   everything still in it, and asks the model to say what it has learned, and
   to go on from there in the same answer. The trim comes with the request
   after that, and what the model said stays
   ([askForNotes](../src/main/agent/loop.ts#private%20askForNotes)). If
   there is no room for such a request, it trims at once.

   A model that reads the same lines a third time in a turn is told so
   ([rereadRemark](../src/main/agent/loop.ts#private%20rereadRemark)): a
   small model may otherwise go round reading what it already had.
   Why trim so far at once: a trim rewrites the start of the conversation,
   and a local model then has to process its whole prompt again, which takes
   a small machine most of a minute; fewer, deeper trims cost that less
   often ([Context for a long task](context-for-a-long-task.md)).
   This is done only for models whose history may be edited: GLM's
   preserved reasoning, and what Claude and Gemini sign, need the
   conversation exactly as it was, through OpenRouter and Kilo, too
   ([mayTrim](../src/main/providers/registry.ts#export%20function%20mayTrim)).
3. **Never send more than fits.** A prompt leaves room for the answer: 15%
   of the window, or the longest answer the lane allows, if that is less.
   When a trim is not enough, the loop gives up what matters least until the
   prompt fits: the previous exchange's results and the newest file it wrote
   become stubs too, the newest results are cut shorter, and then the oldest
   calls go altogether, with a note in their place. What you asked for always stays
   ([fit](../src/main/agent/loop.ts#private%20fit)). If the server still
   finds the prompt too long, its error says by how much, and the loop
   shortens it by that and sends it again
   ([send](../src/main/agent/loop.ts#private%20async%20send)). A server of
   your own may also run out of memory while it reads a prompt that fits the
   window. Then the lane shortens it once, goes on with a window as large as
   the prompt that failed, and says how large that is, so that you can set it
   in the profile. If the shorter one fails, too, something else there has the
   memory, and the lane waits a little before it tries again.
4. **Compact.** Between turns, when the last request used more than 80% of
   the window, the model is asked to summarize the conversation, and the
   summary replaces it ([compact](../src/main/agent/loop.ts#async%20compact)).
   Type `/compact`, or use the lane's menu, to do it yourself. Claude Code
   does the same on its own; a notice shows when it happens.

Compaction loses detail. The summary keeps the goal, decisions, files and
what is left, but not the exact code the model read; it will read it again
if it needs to. [Context for a long task](context-for-a-long-task.md) weighs
what a trim and a summary each keep.

## Local models: the 4,096-token trap

On a laptop with 16 GB, Ollama loads a model with a window of 4,096 tokens
unless it is told otherwise. The system prompt and the tool schemas take more
than half of that, so one file is enough to fill it. Ollama then drops the
oldest messages, your task first, and says nothing
([The window and the cache](the-window-and-the-cache.md) shows it happen).

Only Ollama's native API takes the size of the window (`num_ctx`) with a
request. Its OpenAI-compatible endpoint ignores it. That is why a lane on Ollama
uses the native API ([ollama.ts](../src/main/providers/ollama.ts)). It also
asks Ollama for the model's maximum, and never requests more.

A larger window can still fill up. Two fields of the native API keep Ollama
from cutting then. With `truncate: false`, a prompt that is too long is an
error, which the loop can act on. With `shift: false`, an answer that reaches
the end of the window ends there, instead of pushing out the start of the
conversation. (Both need Ollama 0.12.6 or later; an older one ignores them.)

## Claude Code on a local model

Claude Code talks to Ollama's Anthropic-compatible endpoint, which has no
field for the window either. There a model gets the window written into it,
or Ollama's default. In one that is too small, the model may never see your
task, and nothing says so ([One long prompt](one-long-prompt.md)).

So a Claude Code lane runs on a copy of the model that has the window written
in, such as `ctb-code/qwen4:8b-64k`. CTB Code makes it when the lane
starts ([withWindow](../src/main/providers/ollama-window.ts#export%20async%20function%20withWindow)).
The copy is a name and a few settings. It shares the model's files, so it
takes no room of its own. To free the room the model takes, remove both.

How large the window has to be follows from how Claude Code divides it
([summarizesAt](../src/main/engines/claude-code-lane.ts#export%20function%20summarizesAt)).
On most servers, a profile that Settings makes asks for 65,536 tokens, with
answers of up to 16,384:

| | Tokens |
|---|---|
| Claude Code's instructions and tools, and a short task | 14,000 |
| Room for the work, until Claude Code summarizes the conversation | 22,152 |
| Kept free for the longest answer (it counts up to 20,000) | 16,384 |
| Kept free as a reserve | 13,000 |

A profile that asks for less than Claude Code can work in gets what it needs.
If the model cannot have that much, the lane says so instead of starting.
Claude Code has to be told the size, too: it takes a model it does not know
for one with a window of a million tokens, and would never summarize.

## Try it

- The thin bar under each lane's name is its window. Ask a lane to read a
  large file, and watch the bar grow.
- The inspector's **Context** tab breaks the window down. Open it before and
  after a turn. In a Claude Code lane, note how much is used before the first
  message.
- In step mode, look at `messages` in the paused request: it holds the whole
  conversation, every time.
