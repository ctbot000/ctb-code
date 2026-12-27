# The context window

A model has no memory between requests. Everything it knows about your task
arrives in the request: the system prompt, the tool schemas, and the whole
conversation so far, every tool call and every result. The **context window**
is the most tokens one request (plus its answer) may hold.

The thin bar under each lane's name is that window, and the Context tab of the
inspector breaks it down.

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

Each loop iteration sends the previous request again, plus the model's last
answer and the tool results. A turn that reads ten files sends the first file
ten times. Tool results are by far the biggest part: a test log or a large
file is thousands of tokens, and once in the conversation it stays.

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

## What CTB Code does about it

Four mechanisms, in [loop.ts](../src/main/agent/loop.ts), from mild to drastic:

1. **Cap each result.** No tool result may exceed about a fifth of the
   window (between 3,000 and 60,000 characters). A longer one is cut in the
   middle, keeping its start and end, where errors and summaries usually
   are, and a note there says how much is missing
   ([clip](../src/shared/clip.ts#export%20function%20clip)). A `Read`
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
   often ([Context for a long task](../book/context-for-a-long-task.md)).
   This is done only for providers where history may be edited: GLM's
   preserved reasoning and Claude's signed thinking need the conversation
   exactly as it was.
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
if it needs to. What a trim and a summary each keep is in the book's chapter
on a [long task](../book/context-for-a-long-task.md).

## Local models: the 4,096-token trap

Ollama loads a model with a 4,096-token window unless told otherwise. An
agent's system prompt and tool schemas alone take a few thousand tokens once
the model's chat template has formatted them, so after one file the start of
the prompt — the instructions and the tools — is silently cut,
and the model forgets it is an agent.

Only Ollama's native API takes the window size (`num_ctx`) per request; its
OpenAI-compatible endpoint ignores it. That is why the local lane uses the
native API ([ollama.ts](../src/main/providers/ollama.ts)). It also asks
Ollama for the model's maximum and never requests more.

A larger window can still fill up, and Ollama then does what it did at
4,096: it drops the oldest messages, your task first, and says nothing. Two
fields of the native API turn that off. With `truncate: false`, a prompt
that is too long is an error, which the loop can act on; with
`shift: false`, an answer that reaches the end of the window ends there,
instead of pushing out the start of the conversation. (Both need Ollama
0.12.6 or later; an older one ignores them.)

### Claude Code on a local model

Claude Code talks to Ollama's Anthropic-compatible endpoint, which has no
field for the window either. There a model gets the window written into it,
or Ollama's default. In one that is too small, the model may never see your
task, and nothing says so ([One long prompt](../book/one-long-prompt.md)).

So a Claude Code lane runs on a copy of the model that has the window written
in, such as `ctb-code/ornith-1.5:9b-64k`. CTB Code makes it when the lane
starts ([withWindow](../src/main/providers/ollama-window.ts#export%20async%20function%20withWindow)).
The copy is a name and a few settings. It shares the model's files, so it
takes no room of its own. To free the room the model takes, remove both.

How large the window has to be follows from how Claude Code divides it
([summarizesAt](../src/main/engines/claude-code-lane.ts#export%20function%20summarizesAt)).
The lane's profile asks for 65,536 tokens, with answers of up to 16,384:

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

### One model, one window

Ollama keeps one copy of a model loaded, with one window. Two lanes that ask
for different sizes make it load the model again every time they take turns,
and read the whole conversation again. So lanes of a session that run on the
same local model all get the largest window any of them asks for
([sharedWindow](../src/main/providers/ollama-window.ts#export%20function%20sharedWindow)).
When a lane that needs more joins later, the others follow at their next
message. A larger window takes more memory: `ollama ps` shows how much.

### One lane at a time

Ollama also answers one request at a time. Two lanes that use a model side by
side wait for each other at every step, and neither one's time says how long
it worked. So lanes on the same model of your own take turns, in all your
sessions together: one starts when the one before it is done, or waits for you
([ModelQueue](../src/main/model-queue.ts#export%20class%20ModelQueue)). The
first is done sooner that way, and the last no later. Lanes that get a message
together begin in the order in which the session shows them. Until its turn, a
lane shows *Waiting its turn*, and after whom.

Some servers do answer several requests at once, and share the computer
between them. That gains little: on a Mac with oMLX, two answers of 350 tokens
side by side were both there after 16.4 seconds, and one after the other after
18.6. But each took 1.5 to 1.8 times as long as alone. If the time of the
whole matters more to you than the time of each lane, turn this off in
Settings.

## Prompt caching: why re-sending is affordable

Since every request starts with the previous one, providers cache that
prefix:

- **Claude**: the request asks for caching (`cache_control`); reading the
  cached prefix costs a small fraction of fresh input. The lane meters show
  *from cache* tokens.
- **GLM on Z.ai** caches automatically and reports
  `prompt_tokens_details.cached_tokens`.
- **Ollama** keeps the model and the processed prompt in memory
  (`keep_alive: 30m`), so only new tokens are evaluated. It reports the
  whole prompt as `prompt_eval_count` and the part it reused as
  `prompt_eval_cached_count`, which the local lane shows as *from cache*.
  Changing an early message, as a trim does, leaves little to reuse
  ([the book on it](../book/the-window-and-the-cache.md)).

Compare the *in* and *from cache* numbers at the end of a turn: most of a
long turn's input usually comes from the cache.

## Try it

- Ask a lane to read a large file, and watch the bar grow.
- Open the Context tab before and after a turn. In a Claude Code lane, note
  how much is used before the first message.
- In step mode, look at `messages` in the paused request: it holds the whole
  conversation, every time.

Next: [Wire formats](06-wire-formats.md).
