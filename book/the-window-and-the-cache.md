# The window and the cache

A model's **context window** is the most tokens it can take into account at
once: the whole prompt plus the answer it writes. This chapter is about why
there is a limit, what a model keeps for every token in the window, and
how keeping it makes a long conversation affordable, until something
changes near its start. What fills an agent's window, and what CTB Code does
when it is full, comes later ([What fills the window](what-fills-the-window.md)).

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
part it already had. Three requests in a row from that run:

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
of everything read so far cannot be wound back to an earlier token. So the
server saves the summary at a few points as it goes, and a request can only
resume from one of them. Ollama runs ornith with llama.cpp (`ollama ps`
names the runner), whose server keeps up to 32 such **checkpoints** of a
conversation. Reading in Ollama's batches of 512 tokens, it saves two near
the end of every prompt, 512 tokens and 4 tokens before it. When a prompt
changes, it goes back to the last checkpoint before the change, or reads
everything again
([server-context.cpp](https://github.com/ggml-org/llama.cpp/blob/b13085/tools/server/server-context.cpp)).
So with no trim, each request reused all of the one before but its last 4
tokens. After every trim in the first run, the point left was 2,153 tokens
in, where the turn's first prompt ended: the instructions, the tool
schemas and the task (counted again, they come to 2,152). Everything after
it was read again, even when the first stub was thousands of tokens
further on. In the second scored run the point was 2,429 tokens in at
first. Later it was 7,423, 512 tokens before the end of request 26's
prompt: by then the trims had stubbed every result before it, so the start
of the conversation no longer changed, and that checkpoint stayed good. A
test on the same laptop shows the same: change one line of a 10,000-token
prompt, near its start or near its end, and Ollama reuses none of it, for
ornith and for gemma3:4b, many of whose layers look back only over the
last 1,024 tokens.

The run trimmed this way 9 times in its last 28 requests, and once before
them, at request 12: the trace kept only the last 28 requests, but request
14's prompt holds that trim's stubs. The 9 took 49 seconds on average to
read their prompt; the other 19 took 11.
About six minutes of the 28-minute run went on reading what had been read
before.

A hosted model is no different, but the bill shows it instead of the clock.
GLM-5.4's window of 1M never needed a trim in the first run, and 96% of its
prompts came from the cache. After a trim, the same tokens would have been
fresh, at $1.40 a million instead of $0.26.

## When the window overflows

A trim needs something to trim. In the second scored run, ornith's first
answer read eight files at once, about 117,000 characters. CTB Code left
the results of the last two requests alone, the ones the model is most
likely to need, so the next prompt went out whole: some 46,800 tokens, for
a window of 32,768.

A server cannot read more than its window. Ollama makes a chat fit by
dropping whole messages from the front until the rest fits. It always
keeps the system prompt and the newest message, and it says nothing
([prompt.go](https://github.com/ollama/ollama/blob/v0.40.22/server/prompt.go)).
The first message after the system prompt is the task. A test on the same
laptop shows it: in a window of 2,048 tokens, tell ornith a secret word in
a message of about 3,200 tokens, then ask for the word. Ollama read 48
tokens, little more than the system prompt and the question, and the model
answered *UNKNOWN*.

In that run, the model's next answer began *"I'll explore the project
structure to understand what we're working with before deciding how to
help."* It no longer knew what it had been asked. Two requests later, a
trim stubbed six of the eight results, and the task was back in view.

```widget window-overflow
The second run's first answer read eight files at once. What Ollama kept
of the next prompt, and what it dropped, for the reads of that build and
of CTB Code now, in windows of other sizes.
```

Ollama can be told not to cut. Sent with `"truncate": false`, the test
above fails at once, with HTTP 400 and *"request (3260 tokens) exceeds the
available context size (2048 tokens)"*. An error is better than a silence:
it says that the prompt was too long, and by how much. CTB Code's local
lanes now ask for it
([ollama.ts](../src/main/providers/ollama.ts#truncate:%20false)).

## What this means for a harness

A replay shows what the rules do. It takes a run's answers and calls as
they were and does the trimming again. Under the rules the first run had,
it trims where that run did, all ten times, and reads within 1% of the
tokens the run read. It does the same for the second run: all 16 trims,
at the same requests, each stubbing as many results.

```widget trim-sim
A run replayed under other rules: when it trims, what the server reads
again, and how long that takes. *After the first run* has the first two
changes below, and *After the second* has them all. *CTB Code now* has what
the fourth run changed as well.
```

- **Trim seldom, and deeply.** Every trim costs a whole rebuild, however
  little it removes. After the first run, CTB Code's loop trims down to 30%
  of the window instead of 50%
  ([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).
  Replayed, that alone saves one trim of the ten.
- **Make results small to begin with.** A `Read` now returns at most about
  a tenth of the window
  ([maxReadChars](../src/main/agent/loop.ts#get%20maxReadChars)). With
  both changes, the replay of the first run trims 8 times instead of 10 and
  spends 10.5 minutes reading prompts instead of 13.2.
- **Let the server count.** The replay found what kept the trims coming.
  CTB Code estimated a prompt from its characters, at 3.5 a token, and
  counted the model's thinking, which a local model is never sent again. By
  the last request of the first run the estimate was 21% too high, and that
  part of it no trim can remove. The obvious fix is to leave the thinking
  out, and it is not enough. ornith's tokenizer makes a token of every 2.8
  characters in these runs, so the estimate then falls 22% short, and the
  prompts come close to the window without the loop knowing. The two errors
  had been hiding each other. But every answer comes with the server's own
  count of its prompt. Starting from the last count, the loop has only the
  changes since to estimate
  ([PromptSize](../src/shared/prompt-size.ts#export%20class%20PromptSize)).
  The table below checks all three against what Ollama counted.
- **Never send more than the window.** Only the harness knows which part
  of a prompt matters; the server only knows which is oldest. Now the
  results of one answer share at most half the window
  ([resultRoom](../src/main/agent/loop.ts#private%20resultRoom)), and a
  prompt that would still not fit is shortened from the least important
  part up: old results and files, then the newest results, then the oldest calls
  ([fit](../src/main/agent/loop.ts#private%20fit)). The task stays.
- **Count what was reused.** CTB Code's local lanes now report Ollama's
  `prompt_eval_cached_count` as *from cache*, so a trim shows up in the
  meters as a drop
  ([ollama.ts](../src/main/providers/ollama.ts#prompt_eval_cached_count)).

How far each estimate was from Ollama's count of the same prompt, on
average and at worst:

| The loop estimates from | First run, 27 requests | Second run, 26 requests |
|---|---|---|
| all the model wrote, at 3.5 characters a token | 14%, at worst 38% too high | 49%, at worst 109% too high |
| only what is sent, at 3.5 | 22%, always too low | 24%, always too low |
| the server's last count | 1.6%, at worst 7% too low | 2.0%, at worst 6% too low |

With all of this, the replay of the first run trims 7 times and reads for
9.7 minutes, and the second's 8 times instead of 16, for 9.5 minutes
instead of 17.4. No prompt is longer than 69% of the window, where the
second run's longest was 146%.

Then came a run with all of this in place, the fourth. The loop's estimates
were 3.6% off on average, at worst 16% too low, and no prompt was longer than
67% of the window. But the trims were no rarer:
15 in 40 requests, in a window twice as large. Each cost 91 seconds, against
33 for the other requests, and together they took 23 of the 36 minutes that
the lane spent on reading. What had gone wrong was not when the loop cut, but
what was left after it
([Context for a long task](context-for-a-long-task.md)).

So since then a trim leaves only the newest results alone. It also comes one
request later, once the model has been asked to say what it has learned.
Under these rules the replay of the fourth run trims 8 times instead of 15.
That of the first run trims 5 times and reads for 8.3 minutes, and that of the
second 6 times, for 8.6. The price is a longer prompt: up to 79% of the
window, where 85% is the most that the loop sends.

There is no free choice of what to cut. Cutting the newest results would
keep more of the cache, but those are the results the model is most likely
to need. [Context for a long task](context-for-a-long-task.md) weighs
trimming against summing up.

## Try it

- In a local lane's Trace tab, open a response and find the last line of
  the stream, with `done: true`: it holds `prompt_eval_count`,
  `prompt_eval_cached_count` and both durations.
- In the Trace tab, each trim is a *context* entry that says how many
  results it cut and how many tokens are left. Compare the reading time of
  the response after it with the one before.
