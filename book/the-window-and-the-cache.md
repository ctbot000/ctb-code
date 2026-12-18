# The window and the cache

A model's **context window** is the most tokens it can take into account at
once: the whole prompt plus the answer it writes. This chapter is about why
there is a limit, what a model keeps for every token in the window, and
how keeping it makes a long conversation affordable, until something
changes near its start. The [guide](../docs/05-context-window.md) covers
what fills CTB Code's window and what the app does when it is full.

## What a model keeps for every token

To pick the next token, a model looks back at every token before it. This
is **attention** (a chapter of its own is still to come). In each attention
layer, every token leaves behind two lists of numbers, a **key** and a
**value**, and each new token compares itself with all the keys and reads
from the values. Computing them again for every new token would be
wasteful, so the server keeps them as it goes. That store is the **KV
cache**, and it grows with every token.

Its size follows from the model's shape, which Ollama shows. ornith-1.5:9b
has 32 layers, and every fourth one uses full attention. Each of those 8
layers keeps 4 keys and 4 values of 256 numbers per token, at 2 bytes a
number:

| | Per token | At 32K tokens | At 256K tokens |
|---|---|---|---|
| ornith-1.5:9b, 8 full-attention layers | 32 KiB | 1 GiB | 8 GiB |
| the same with all 32 layers full | 128 KiB | 4 GiB | 32 GiB |

The other 24 layers use **linear attention**. They keep a summary of fixed
size instead of a list that grows, which is one way newer models make long
windows cheaper. Even so, the whole 256K window would need 8 GiB for the
cache, on top of the 6.6 GB model, on a laptop with 16 GB. That is why the
run used 32K ([A model on your own computer](a-model-on-your-computer.md)).

So a window is limited three ways: by **memory**, since the cache grows with
every token; by **time**, since every new token is compared with all the
earlier ones in the full-attention layers; and by **training**, since a
model works well only up to the lengths it learned on.

## Two speeds

A model reads a prompt and writes an answer at very different speeds. The
prompt's tokens are all there at once, so they can be processed together.
The answer has to be written one token at a time, since each depends on the
one before. On the laptop in the first scored run, over its last 28
requests, ornith-1.5:9b:

| | Tokens | Time | Speed |
|---|---|---|---|
| read prompts | 166,071 | 657 s | 253 tokens a second |
| wrote answers | 9,109 | 724 s | 12.6 tokens a second |

Reading was twenty times faster per token. It still took as long as
writing, because there was so much more to read.

## Keeping the cache between requests

Every request of an agent's turn starts with the one before it
([One long prompt](one-long-prompt.md)). So the server keeps the KV cache
of the last prompt, and when a new prompt begins with the same tokens, it
reads only the rest. Ollama reports both numbers in every response:
`prompt_eval_count`, the whole prompt, and `prompt_eval_cached_count`, the
part it already had. Three requests in a row from the run:

| Request | Prompt | Already had | Read | Time to read |
|---|---|---|---|---|
| 15 | 24,847 | 24,315 | 532 | 2.8 s |
| 16 | 17,517 | 2,153 | 15,364 | 58.6 s |
| 17 | 20,020 | 17,513 | 2,507 | 11.0 s |

Request 16 is shorter than request 15 and took twenty times as long to
read.

## What a trim costs

Between requests 15 and 16, the window had passed 70% full, and CTB Code
**trimmed** it: the oldest tool results were replaced by short stubs. The
cache can only be reused up to the first token that changed, and the oldest
result came right after the instructions, the tool schemas and the task. So
all that was left to reuse were those first 2,153 tokens, and everything
after them had to be read again.

The run trimmed this way 9 times in its last 28 requests. Those requests
took 49 seconds on average to read their prompt; the other 19 took 11.
About six minutes of the 28-minute run went on reading what had been read
before.

A hosted model is no different, but the bill shows it instead of the clock.
GLM-5.4's window of 1M never needed a trim in the run, and 96% of its
prompts came from the cache. After a trim, the same tokens would have been
fresh, at $1.40 a million instead of $0.26.

## What this means for a harness

- **Trim seldom, and deeply.** Every trim costs a whole rebuild, however
  little it removes. After this run, CTB Code's loop trims down to 30% of
  the window instead of 50%, so each trim frees more room and there are
  about half as many
  ([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).
- **Make results small to begin with.** A `Read` now returns at most about
  8% of the window, so fewer trims are needed at all
  ([maxReadChars](../src/main/agent/loop.ts#get%20maxReadChars)).
- **Count what was reused.** CTB Code's local lanes now report Ollama's
  `prompt_eval_cached_count` as *from cache*, so a trim shows up in the
  meters as a drop
  ([ollama.ts](../src/main/providers/ollama.ts#prompt_eval_cached_count)).

There is no free choice of what to cut. Cutting the newest results would
keep more of the cache, but those are the results the model is most likely
to need. A later chapter, *Context for a long task*, will weigh trimming
against summing up.

## Try it

- In a local lane's Trace tab, open a response and find the last line of
  the stream, with `done: true`: it holds `prompt_eval_count`,
  `prompt_eval_cached_count` and both durations.
- In the Trace tab, each trim is a *context* entry that says how many
  results it cut and how many tokens are left. Compare the reading time of
  the response after it with the one before.
