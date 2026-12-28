# A model on your own computer

A model is a very long list of numbers, its **parameters**, learned in
training, and a fixed recipe for computing with them. Running one yourself
comes down to two questions: do the numbers fit in memory, and how fast can
the computer get through them?

The first scored run put ornith-1.5:9b on a MacBook Air with an M5 chip
and 16 GB of memory. This chapter works through what that means.

## Parameters and bits

ornith-1.5:9b has 9.0 billion parameters, plus a vision encoder of 456
million that it uses to look at images. Models are usually published with
each parameter in 16 bits, two bytes, which would make 18 GB: more than the
whole laptop.

**Quantization** stores the parameters in fewer bits. The weights are cut
into small blocks, and each block keeps one scale of its own plus a few bits
per weight, so the numbers come back close to what they were, but not
exactly. Ollama's ornith is quantized to `Q4_K_M`. Its file lists 217
tensors in a 4-bit format, 33 in a 6-bit one for parts that are more
sensitive to rounding, and 177 small ones, such as the normalization
weights, left at 32 bits. On average that comes to between 5 and 6 bits a
weight, and the file is 6.6 GB.

Rounding costs some quality, and how much depends on the model and the
task. The maker's benchmark scores come from its own runs, not this one:
ornith's card reports 70.6 on SWE-bench Verified, a set of real GitHub
issues to fix, and the run here scored 1 out of 5. A 4-bit file in an eighth
of its window, on a laptop, is a different model to work with from the one
on the card. A chapter still to come, *Benchmarks and your own tasks*, will
look at the gap.

## What fits in 16 GB

Loaded with a 32K window, Ollama reported 6.2 GB in use (`ollama ps`), all
of it on the GPU. On a Mac the GPU shares the main memory with everything
else, so that 6.2 GB comes out of the same 16 GB as macOS, CTB Code and
whatever the lanes run. On a PC, the model would have to fit in the graphics
card's own memory to run at full speed.

The window is the part you choose. At 32K the KV cache takes 1 GiB, and the
model's full 256K would take 8 GiB
([The window and the cache](the-window-and-the-cache.md)). The run's window
was set by what fit, not by what the task needed.

```widget memory-fit
ornith's weights at any number of bits a weight, and its cache at any
window, against the laptop's 16 GB.
```

## Why writing is slow

To write one token, the model has to compute with every one of its weights,
which means reading all of them from memory, once per token. So the speed of
writing is set mostly by how fast memory can be read. Apple gives the M5's
memory bandwidth as 153 GB/s
([MacBook Air specs](https://www.apple.com/macbook-air/specs/)); at about
6 GB a token, that allows at most some 25 tokens a second. The run got
12.6. Reading the KV cache costs memory traffic too, and a fanless laptop
slows itself down as it warms up, which is part of the gap.

```widget speed-limit
The ceiling on writing speed, memory bandwidth over what is read for each
token, against what the run measured.
```

Reading a prompt is different. Its tokens are all there at once, so each
weight read from memory is used for many tokens before the next is read.
The limit is then the chip's arithmetic, not its memory, which is why the
laptop read prompts at 253 tokens a second.

## Where the 28 minutes went

The trace kept the last 28 of the run's 40 requests. In those 28, ornith
spent 11 minutes reading prompts and 12 writing answers: its reasoning, its
words and its tool calls. The other 5 minutes went to the first 12
requests, the tools and CTB Code itself.

The same task took GLM-5.4 on Z.ai's servers under six minutes, and its
answers streamed at about 75 tokens a second.

```widget time-split
Both turns on one scale: reading, writing, and everything else.
```

## One model, two windows

The size of the window is fixed when a model is loaded. Ask Ollama for
another size and it loads the model again. The third scored run had ornith in
two lanes at once: in CTB Code's own loop, which asks for 32,768 tokens, and
in Claude Code, which cannot ask and got Ollama's default. On this laptop
that is 4,096
([its rule](https://github.com/ollama/ollama/blob/v0.40.22/docs/context-length.mdx)
goes by the graphics memory: 4K under 24 GB).

So Ollama loaded the model for the first lane, again for the second, and
again when the first lane's next request came. Each time took 3 to 5
seconds. The larger loss was the cache, which goes with the model: the first
lane's second request had to read its whole prompt again.

The small window decided the second lane's run. Its first prompt was almost
six times the size, and Ollama refused it. Two lanes on one local model
should ask for the same window, and it has to be one that the larger harness
fits ([One long prompt](one-long-prompt.md) shows both).

They do now. A lane looks at the others in its session before it asks, and
takes the largest window any of them needs
([sharedWindow](../src/main/providers/ollama-window.ts#export%20function%20sharedWindow)).
When a lane that needs more joins later, the others follow at their next
message. With Claude Code among them that is 65,536 tokens, and 2 GiB of cache
instead of 1. We had both lanes fix a small bug side by side. Ollama loaded
the model once and kept it. It worked for one lane at a time, but neither
lost its place: while the first lane waited, Ollama read the whole of Claude
Code's first prompt, and then only 67 new tokens of the first lane's 2,298.

## One lane at a time

Working for one lane at a time has its price, though. Two lanes that use a
model side by side wait for each other at every step. In the fourth run both
were at work for half an hour, and the first one spent 18 of its 71 minutes
waiting for its turn. Nothing said so while it happened; its requests only
looked slow. So neither lane's time said how long it had worked.

Since then, lanes on the same model of your own take turns, in all your
sessions together. One starts when the one before it is done, or waits for you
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

## A model on another computer

The laptop has room for a model of some 7 GB. A second computer in the same
network may have room for a larger one, and a lane can send its requests there.
We connected CTB Code to a Mac that runs Qwen4-35B-A3B with
[oMLX](https://github.com/jundot/omlx), a server for models on a Mac:

| | ornith-1.5:9b on the laptop | Qwen4-35B-A3B on the other Mac |
|---|---|---|
| Parameters | 9.0 billion | 35 billion |
| Memory the model takes | 6.2 GB, with its cache | 23.5 GB |
| Reading speed | 253 tokens a second | 358 |
| Writing speed | 12.6 tokens a second | 37.5 |

It has almost four times the parameters, and writes three times as fast. It is a
**mixture of experts**. Each of its layers has 256 small networks, the experts,
and sends a token through 8 of them, and one more that all tokens share.
[Its card](https://huggingface.co/Qwen/Qwen4-35B-A3B) counts 3 billion
parameters at work for each token. So all of them have to fit in memory, but only
a few are read from it to write the next token, and that sets the speed.

The card also says that it takes prompts of up to a million tokens, and the
server repeats that. The server's memory says something else. The model alone
takes 23.5 GB, and the server gave up when it had 25.2 to 25.7 in use, depending
on what else was running there. So a prompt gets 2 GB at most. One of 42,000
tokens went through, and one of 61,000 failed after 9 seconds. In a real turn, a
little later, 43,000 were already too many, and then 32,000. No list of models
tells you this beforehand.

So CTB Code asks for a window of 65,536 tokens at most on such a server. When the
memory runs out all the same, the lane shortens its prompt, and goes on with a
window as large as the prompt that failed
([OutOfMemoryError](../src/main/providers/types.ts#export%20class%20OutOfMemoryError)).
It says how large that is. Set it in the profile, and the next lane does not have
to find out: a trim that comes in time can ask the model first what it has
learned ([Context for a long task](context-for-a-long-task.md)), and one after
an error cannot.

But an error says what failed, not why. In that turn, the lane sent less than
half of the prompt that had just failed, and it failed again, within a second:
the server's memory was still full. The lane took it for the length, and cut its
window to 14,600 tokens, too few to work with. Now it shortens a prompt once.
If that fails, too, it waits: 15 seconds, then 30
([send](../src/main/agent/loop.ts#private%20async%20send)). In the next turn, a
prompt of 28,000 tokens failed. The lane shortened it, waited 5 seconds, and the
33 requests from there on all went through.

How much room there is changes from day to day, with whatever else runs on that
computer. In the turn above it was 28,000 tokens. In the fifth run, a day
later, the lane was down to 22,658 at its seventh request. It made do with
that. Claude Code cannot. With 16,384 tokens set aside for an answer, it needs
a window of 53,248 to get any work done
([smallestWindow](../src/main/engines/claude-code-lane.ts#export%20function%20smallestWindow)).

## An error that looks like an answer

That run also had Qwen in Claude Code's harness, on the same server. The lane
ended after five minutes, and was shown as done. Its last answer is a long
thought on what a speed game might be, and it ends like this:

```text
Actually, OK — there's one more angle I haven't considered: maybe the user is a
Korean speaker and "speed game" is

[Error: Request aborted during generation: process memory limit exceeded …]
```

The server had run out of memory in the middle of the answer. By then it had
sent the first part, and could no longer refuse the request. So it wrote the
error into the answer, as text, and closed the answer as if it were complete.
Claude Code took it for the model's last word: no tool call, so the turn is
over, and all went well.

CTB Code's own loop knows how this server words it, and takes it for an error.
Its Claude Code lanes do not yet. So when a lane on a server of your own ends
early, read the last lines of its last answer. An answer that stops in the
middle of a sentence was not the model's idea.

## Local or hosted

From that one run:

| | ornith-1.5:9b on the laptop | GLM-5.4 on Z.ai |
|---|---|---|
| Writing speed | 12.6 tokens a second | about 75 |
| Wait for the first token | 11 s on average, for prompts of 11K–25K tokens; 49 s after a trim | 2–5 s, for prompts of 33K–79K tokens |
| Cost of the run | none (electricity) | $0.73 |
| Your code leaves your computer | no | yes |
| Score on the task | 1 | 4 |

A local model is private, free to run, and works offline, and every part of
it can be looked at, down to its next-token scores
([The next token](the-next-token.md)). It is also smaller and slower. A
small model can still do useful work when the task is sized for it: the
place to change named, the plan written down, and a test that says when it
is done. Whether it can is what the next runs on the scorecard are for.

## Try it

- `ollama ps` shows a loaded model's memory, how much of it is on the GPU,
  and its window.
- `ollama show --verbose <model>` lists every tensor with its format, the
  attention layout, and the vocabulary.
- In Settings, a local model's profile sets its window. Try a smaller one on
  a big task and watch the trims in the Trace tab.
