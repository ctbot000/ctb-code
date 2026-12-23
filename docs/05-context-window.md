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
| Tool schemas (7 tools) | ~1,500 tokens | no |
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
   that is some 9,000 characters, so several files fit at once, and a read
   that stops early says which `offset` to go on from
   ([maxReadChars](../src/main/agent/loop.ts#get%20maxReadChars)). A model
   may ask for many results in one answer: together they get at most half
   the window
   ([resultRoom](../src/main/agent/loop.ts#private%20resultRoom)).
2. **Shorten old results.** When the conversation passes 70% of the window,
   the oldest bulky tool results become one-line stubs until it is under 30%.
   Each stub says what it replaced ("Earlier output of Read src/app.ts,
   lines 1-240, removed to save context… Read those lines again only if you
   still need them"), so the model knows what it has seen. The latest
   exchanges are not touched
   ([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).
   A model that reads the same lines a third time in a turn is told so
   ([rereadRemark](../src/main/agent/loop.ts#private%20rereadRemark)): a
   small model may otherwise go round reading what it already had.
   Why trim so far at once: a trim rewrites the start of the conversation,
   and a local model then has to process its whole prompt again, which takes
   a small machine most of a minute; fewer, deeper trims cost that less
   often. This is done only for providers where history may be edited: GLM's
   preserved reasoning and Claude's signed thinking need the conversation
   exactly as it was.
3. **Never send more than fits.** A prompt leaves room for the answer: 15%
   of the window, or the longest answer the lane allows, if that is less.
   When a trim is not enough, the loop gives up what matters least until the
   prompt fits: the previous exchange's results become stubs too, the newest
   are cut shorter, and then the oldest calls go altogether, with a note in
   their place. What you asked for always stays
   ([fit](../src/main/agent/loop.ts#private%20fit)). If the server still
   finds the prompt too long, its error says by how much, and the loop
   shortens it by that and sends it again
   ([send](../src/main/agent/loop.ts#private%20async%20send)).
4. **Compact.** Between turns, when the last request used more than 80% of
   the window, the model is asked to summarize the conversation, and the
   summary replaces it ([compact](../src/main/agent/loop.ts#async%20compact)).
   Type `/compact`, or use the lane's menu, to do it yourself. Claude Code
   does the same on its own; a notice shows when it happens.

Compaction loses detail. The summary keeps the goal, decisions, files and
what is left, but not the exact code the model read; it will read it again
if it needs to.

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

Claude Code on a local model talks to Ollama's Anthropic-compatible endpoint,
which cannot set `num_ctx` either. Its prompt alone is ~20k tokens, so start
Ollama with a larger default: `OLLAMA_CONTEXT_LENGTH=32768 ollama serve`.
With a window that is larger but still too small, the model may never see
your task. Claude Code sends a second system message after yours, and of a
prompt that is too long, Ollama keeps the system messages and the last
message. Yours is dropped, and nothing says so
([One long prompt](../book/one-long-prompt.md)).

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
