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

```widget kv-cache
The cache for ornith's shape at any window, at 16, 8 or 4 bits a number,
and what it would be if all 32 layers used full attention.
```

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

```widget cache-timeline
ornith's last 28 requests: how much of each prompt Ollama reused, how much
it read, and how long the reading took. Each dashed line is a trim.
```

## What a trim costs

Between requests 15 and 16, the window had passed 70% full, and CTB Code
**trimmed** it: the oldest tool results were replaced by short stubs. With
attention layers alone, the cache could be reused up to the first token
that changed. ornith's linear-attention layers rule that out: their summary
of everything read so far cannot be wound back to an earlier token. So
Ollama saves the summary at a few points as it goes, and a request can only
resume from one of them
([prefix_cache.go](https://github.com/ollama/ollama/blob/v0.40.22/mlxrunner/prefix_cache.go)).
After every trim in the run, the point left was 2,153 tokens in, where the
turn's first prompt ended: the instructions, the tool schemas and the task
(counted again, they come to 2,152). Everything after it was read again,
even when the first stub was thousands of tokens further on. A test on the
same laptop shows the same: change one line of a 10,000-token prompt, near
its start or near its end, and Ollama reuses none of it, for ornith and for
gemma3:4b, many of whose layers look back only over the last 1,024
tokens.

The run trimmed this way 9 times in its last 28 requests, and once before
them, at request 12: the trace kept only the last 28 requests, but request
14's prompt holds that trim's stubs. The 9 took 49 seconds on average to
read their prompt; the other 19 took 11.
About six minutes of the 28-minute run went on reading what had been read
before.

A hosted model is no different, but the bill shows it instead of the clock.
GLM-5.4's window of 1M never needed a trim in the run, and 96% of its
prompts came from the cache. After a trim, the same tokens would have been
fresh, at $1.40 a million instead of $0.26.

## What this means for a harness

A replay shows what the rules do. It takes the run's answers and calls as
they were and does the trimming again. Under the rules the run had, it
trims where the run did, all ten times, and reads within 1% of the tokens
the run read.

```widget trim-sim
The run replayed under other rules: when it trims, what the server reads
again, and how long that takes.
```

- **Trim seldom, and deeply.** Every trim costs a whole rebuild, however
  little it removes. After this run, CTB Code's loop trims down to 30% of
  the window instead of 50%
  ([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).
  Replayed, that alone saves one trim of the ten.
- **Make results small to begin with.** A `Read` now returns at most about
  8% of the window
  ([maxReadChars](../src/main/agent/loop.ts#get%20maxReadChars)). With
  both changes, the replay trims 8 times instead of 10 and spends 10.5
  minutes reading prompts instead of 13.2.
- **Count what is sent.** The replay found what kept the trims coming. CTB
  Code's estimate of the prompt counts the model's thinking
  ([estimateMessageTokens](../src/main/agent/conversation.ts#export%20function%20estimateMessageTokens)),
  but a local model is never sent its thinking again. By the last request
  the estimate was 21% over the real prompt, 25,003 against 20,690, and
  that part of it no trim can remove. Counting only what is sent, the
  replay trims 5 times and reads for 8.7 minutes. Its prompts then come
  closer to the window: the largest is 27,014 tokens, 82% of it, against
  76% in the run. That still leaves 5,754 tokens for an answer, and the
  run's longest answer was 955.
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
