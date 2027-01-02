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
issues to fix, and in the run here it got no points. A 4-bit file in an eighth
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

CTB Code's own loop knew how this server words it, and took it for an error. Its
Claude Code lanes do so since the next day
([abortIn](../src/main/providers/types.ts#export%20function%20abortIn)). Another
server may word it in another way, though. So when a lane on a server of your
own ends early, read the last lines of its last answer. An answer that stops in
the middle of a sentence was not the model's idea.

## Guessing ahead

One more computer in that network runs Muse-Glimmer-1.5-30B, with the server of
[llama.cpp](https://github.com/ggml-org/llama.cpp). In size the model is close
to Qwen, but it is **dense**: each of its 27.9 billion parameters is at work for
every token. So the computer has to go through the whole file, 15.7 GB, to write
the next one. It manages that about eight times a second. And yet our lanes got
24 to 53 tokens a second.

They got several tokens out of each pass. Something small and quick guesses the
next six, and the model checks all six at once, as it would read a prompt. It
still draws every token itself. As long as that is the one that was guessed, the
next guess counts, too, so one pass can yield up to seven tokens. That is
**speculative decoding**. The text is the model's own, only sooner. Meta
publishes a model of 2.8 billion parameters to do the guessing for this one
([its card](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B)).

The server counts its guesses, so we can see when it works well. These are two
answers from one turn:

| | A file of JavaScript | A long thought |
|---|---|---|
| Tokens | 680 | 2,476 |
| Guessed right | 553 | 1,774 |
| Passes through the model | 126 | 701 |
| Tokens for each pass | 5.4 | 3.5 |
| Tokens a second | 42 | 27 |

Code is easier to guess than thoughts. So a model that thinks less is done sooner
for two reasons: it writes less, and it writes faster.

## Why one takes longer

In the eighth run both models built the same game on CTB Code's loop, on the same evening, each
on its own computer. They had about the same amount of work:

| | Qwen4-35B-A3B | Muse-Glimmer-1.5-30B |
|---|---|---|
| Requests | 40 | 39 |
| Tokens written | 36,090 | 39,214 |
| Writing them | 11 min 15 s, 53 tokens a second | 29 min 42 s, 22 tokens a second |
| Waiting for the first token, all requests together | 9 min 24 s | 23 min 3 s |
| Reading speed, where more than 5,000 tokens were new | some 310 tokens a second | some 120 tokens a second |
| The whole turn | 20 min 43 s | 53 min 2 s |

Muse is the smaller of the two, and took two and a half times as long. How many parameters a model
has says little about its speed. What counts is how many of them work on each token: 3 billion of
Qwen's 35, and all 27.9 billion of Muse's. Guessing ahead makes up for some of that, and least of
all when Muse thinks. Its longest thought, right before the first file, came at some 15 tokens a
second and took eight minutes. Its files came at 23 to 32.

The two computers are not the same, so part of the difference may be theirs. And the slower one was
not the worse one: Muse's game is on every list of the project, and Qwen's is on none ([the
scorecard](scorecard.md)).

## What a server says of itself

CTB Code needs a server's address, and a key if the server wants one. The rest it
asks ([askServer](../src/main/providers/own-servers.ts#export%20async%20function%20askServer)),
and the answers have to be read with some care. llama.cpp's server gave these:

- **The model's name** is the path of its file, with all the folders on that
  computer. The lane goes by the name of the file alone
  ([fileName](../src/shared/servers.ts#export%20const%20fileName)).
- **The window** is what the server was started with: 32,768 tokens at first. The
  model could take a million.
- **The levels of thinking** are low, medium, high and xhigh. The model's
  template has them, and a request that names none gets the highest.

How much does the highest level gain? We gave the model one small task, a quiz
game for adding two numbers, once at each of three levels:

| Level | Time | Requests | Characters of thinking |
|---|---|---|---|
| low | 66 s | 5 | 109 |
| high | 153 s | 8 | 3,581 |
| xhigh | 268 s | 10 | 10,047 |

At xhigh a single answer took 94 seconds. It was a long thought, and then a list of
three things to do. We played all three games to the end, and all three work. The
one made at low has no button to play again. The one made at xhigh shows the right
answer after a wrong one, and then gives a point for typing it in.

One try at each level is no measurement. But the model's card recommends high or
xhigh for coding, and high took little more than half the time. So a profile that
Settings makes for such a model asks for *high*
([serverProfile](../src/shared/servers.ts#export%20function%20serverProfile)). You
can change that there.

## When nothing answers

One night the card of a model on another Mac said that its server was *"not reachable"*,
and asked: *"Is it running, and is this computer in its network?"* The Mac had been away
from the network for a few minutes. When it was back, the card still said the same. The
start page had asked once, when it was opened, and never again.

Nor did the card have to ask. A call to a server can fail in more than one way, and each
says something. We tried the first four of these. The last one is from [llama.cpp's
source](https://github.com/ggml-org/llama.cpp/blob/b13368/tools/server/server-http.cpp):

| What is wrong | What a call gets |
|---|---|
| The computer is off | nothing, for as long as you care to wait |
| It is asleep | nothing either, though its Wi-Fi card still answers a ping, up to a quarter of a second late |
| It is on, but its server is off | a refusal, after about 0.3 seconds |
| The server is stuck | somebody picks up, and then says nothing |
| The server is still loading its model | *"Loading model"*, whatever you ask for |

So a refusal is good news: somebody has to be there to refuse. (A Mac in [stealth
mode](https://support.apple.com/guide/mac-help/mh17133/mac) keeps silent instead, and so it
seems to be off.) Silence is harder to read, because a computer that is off sounds just like
a server that is stuck. After five seconds
of it CTB Code calls once more, and only listens for somebody to pick up
([whyNoAnswer](../src/main/providers/own-servers.ts#async%20function%20whyNoAnswer)). So
now the card says which of the two needs you: *"Mac mini is off or asleep"*, or *"Mac mini
is on, but its server is off"*. A lane that loses its server says the same, and [waits for
it](#a-lane-that-waits).

And the start page keeps asking. What gave no answer is asked again every five seconds, and
all the servers when you come back to the window, since one that was there may have gone
to sleep
([NewSession.tsx](../src/renderer/src/components/NewSession.tsx#gave%20no%20answer%20is%20asked%20again)).

## A larger window, and another harness

A window of 32,768 tokens is enough for CTB Code's loop, but not for Claude Code,
which needs 49,152 when a quarter of them is for the answer. So Settings offered
this model for CTB Code's loop alone, and said what was missing. The next morning
the server was started again, with 131,072 tokens (`-c` sets that). For this model
it is cheap. Only 13 of its 52 layers look back at the whole conversation. The
others see its last 2,048 tokens. So the cache grows by 13 KiB for each token
([Unsloth's count](https://unsloth.ai/docs/models/muse-glimmer)), and by 1.2 GiB
for the 98,304 more. For ornith the same step would take 3 GiB.

llama.cpp's server takes that memory when it starts, whether a prompt needs it or
not. So a profile for it asks for the whole window
([serverProfile](../src/shared/servers.ts#export%20function%20serverProfile)), and
not for 65,536 tokens at most.

But a profile keeps what the server said on the day it was made. In the sixth
scored run, two profiles from before that change were still in use. One asked for
a quarter of the window, the other for half of it, and neither for a level of
thinking. Now a profile remembers what CTB Code filled in by itself. When the
start page or Settings asks your servers, that part follows them. What you typed
stays ([followServers](../src/shared/servers.ts#export%20function%20followServers)).

Now Claude Code could work with this model, too. It made the same quiz game, at the
same level, *high*:

| | CTB Code's loop | Claude Code | Claude Code, after a change |
|---|---|---|---|
| First prompt, in tokens | 2,703 | 12,289 | 12,265 |
| Of these, the server had | 0 | 0 | 9,805 |
| Time to read the rest | 17.6 s | 81.1 s | 16.7 s |
| Requests | 8 | 4 | 4 |
| The whole turn | 153 s | 151 s | 83 s |

We played these games to the end, too, and they work. It was one try each, so the
number of requests says little. The first prompt says more. This computer reads
some 150 tokens a second, and Claude Code begins with some 12,000 tokens of
instructions and tools. Reading them took more than half of its first turn.

Yet the server had just read the same instructions, in another conversation. It
could not use that, because Claude Code's very first line changes with the task.
CTB Code now leaves that line out ([Claude Code with another
model](inside-claude-code.md#claude-code-with-another-model)). Then the server had
most of the prompt already, and the turn took 68 seconds less.

And a prompt that nearly fills the window? We sent one of 113,426 tokens: chapters
of this book and some of the code, with the codes of three gates hidden near the
start, in the middle and near the end. The model named all three. But the server
read for 17 and a half minutes before it answered. It also got slower on the way:
130 tokens a second for the first 40,000, and 98 for the rest.

A lane seldom has to wait like that, because its conversation grows bit by bit.
The next question in this one was answered after 8 seconds, since only 43 tokens
were new. Then two other conversations used the server, and it still had the first.
It keeps earlier ones in memory, 8 GiB of them unless told otherwise
([its documentation](https://github.com/ggml-org/llama.cpp/blob/b13368/tools/server/README.md)).

What does take time is a trim ([What a trim
costs](the-window-and-the-cache.md#what-a-trim-costs)). In this window it aims at
39,000 tokens, and reading all of those again would take five minutes. In a window
half as large that takes half as long, but comes twice as often.

## When the computer slows down

In the sixth scored run this model had two lanes, one after the other. The one on CTB
Code's loop was done after 29 minutes. The one in Claude Code's harness was stopped by hand
after 207. For the most part that was its window's fault ([Context for a long
task](context-for-a-long-task.md#a-lane-that-only-sums-up)). But for two hours the
computer was also a slow one:

| Tokens a second | 09:36 to 09:56 | 09:56 to 11:58 | After 11:58 |
|---|---|---|---|
| Reading the prompt | 111 to 138 | 29 to 46 | 124 to 134 |
| Writing the answer | 19 to 43 | 4 to 9 | 22 to 38 |

It was the same model, on the same server, at the same task. Reading had become
slow together with writing, and by as much. So it was the computer. (One answer in
these two hours was as quick as before: the first one after the server had been gone
for a while.)

From here we could not see why. A computer that has to save power does the same
work more slowly, which is what a Mac's [Low Power
Mode](https://support.apple.com/en-us/101613) is for. One that is too hot does so,
too, and one that is short of memory, or busy with something else.

And three times the server was gone, for four to eight minutes. The second time we
could look while it lasted. The computer still answered when we asked it ten times a
second whether it was there, but only in bunches, one about every 300 milliseconds.
That is a Wi-Fi card saving power: it listens now and then. Then, from one moment to
the next, each answer took about 6 milliseconds, and the server was back, with all it
had read before still in its memory. So nothing had crashed. By all signs, the
computer had been asleep.

A Mac goes to sleep when nobody touches it for a while, even with a server at work on
it. To keep it awake, start the server through `caffeinate`, a program that comes with
every Mac: `caffeinate -i llama-server …`. Or set it to stay awake on its power adapter
while the display is off ([Apple's
guide](https://support.apple.com/guide/mac-help/set-sleep-and-wake-settings-mchle41a6ccd/mac)).

Nor did the lane say anything. It showed that the model was at work, and that was
true. But a summary that takes 39 minutes looks just like one that hangs.

So CTB Code now times each answer, from its first token to its last. It knows what
is usual for the model: the tokens of its last eight answers, over the time they took
together, in all lanes that use it. An answer at less than two fifths of that is slow.
After two in a row the lane says so, once
([WritingSpeed](../src/shared/writing-speed.ts#export%20class%20WritingSpeed)).
Here that would have been at 10:07, and again at 11:19:

> The model has become slow: it now writes about 4 tokens a second, and wrote
> about 25 before. Look at the computer it runs on.

Why two fifths, and why twice? The speed of this model goes up and down all the
time, since some things are [easier to guess](#guessing-ahead) than others. While
the computer was well, it wrote its answers at 19 to 63 tokens a second. A rule
with too little patience takes a long thought for a slow computer:

```widget slow-computer
The answers of both lanes, one after the other, and how fast each was written.
Move the limit, and see which warnings would come, and how many of them for
nothing. Then choose the ninth run, and the middle one of eight.
```

At first the usual speed was the middle one of the last eight speeds. In the ninth run
that went wrong. Muse's first three answers were short: 76, 264 and 357 tokens, and two
of them came at 48 and 50 tokens a second. They were hardly more than calls of a tool, and
those are [easy to guess](#guessing-ahead). Then came two long thoughts, of 3,174 and 2,362
tokens, at 15 and 14 a second. *"The model has become slow"*, said the lane. *"Look at
the computer it runs on."* There was nothing to see. All through the run it read its
prompts at 89 to 145 tokens a second, and it slowed down only as they grew.

Three short answers are a poor measure. Counted by their tokens, a long one weighs more,
and then the two thoughts are at 57% and 84% of the usual. We went through 209 answers
in our recorded lanes, all from a computer that was well. By the middle one of eight, seven
of them came below two fifths. Now none comes below 51%.

## When the computer falls asleep

The day after, both computers went away, and this time it ended their lanes. On CTB Code's
loop Muse was four minutes into its ninth answer when the connection broke. Twenty minutes
later Qwen's server was gone, too, in the middle of a summary for Claude Code. When a server
fails, a program asks again, waits a little longer each time, and at some point gives up:

| Who was asking | For how long | Its last words |
|---|---|---|
| A lane that was about to begin | 8 seconds | *"Nothing answers at …. Start the server there."* |
| CTB Code's loop | 56 seconds | *"Could not reach …. Check the URL and your network connection."* |
| Claude Code | 7 and a half minutes | *"Connection refused — a firewall or proxy may be blocking it"* |

Yet the address was right, there was no firewall, and both servers were running. Nor had
anybody refused. We gave the same Claude Code, 2.1.358, an address where no computer is. After
75 seconds it said the same words, and its debug log said why: *"A connection failed to open
with ETIMEDOUT; reported as ECONNREFUSED"*. The first means that nobody answered, the second
that somebody said no. ([We reported it](https://github.com/anthropics/claude-code/issues/121469).)

Rules like these are made for a service that many people share. Either it is back in a moment, or it is
down and somebody is at work on it. A computer of your own knows a third way to be gone.

How do we know that Muse's computer slept? Its server told us, hours later. llama.cpp's server
counts what it does. It had written 2,481 tokens of that ninth answer, and the lane had got
some 2,460 of them, so next to nothing was written after the break. But it also keeps the time
that it takes to write, from the end of the prompt to the last token, by a clock that goes on
while a Mac sleeps
([ggml_time_us](https://github.com/ggml-org/llama.cpp/blob/b13368/ggml/src/ggml.c); `man
clock_gettime` says so of `CLOCK_MONOTONIC`). By that clock the answer took 472 seconds, and
the lane had seen 241 of them. So the computer stood still for almost four minutes. Then its
server wrote a few more words, and found that nobody was listening any more. The lane had
given up three minutes before.

So how long should a lane ask?

```widget who-waits
Five times in two days that a computer with a model was gone, from the moment its lane lost
it. Choose how long a lane keeps asking, and see which lanes would have gone on.
```

After the 56 seconds of CTB Code's loop, none of the five was back. Ten minutes would have
been enough for all four that we know of. The fifth was gone for longer than anybody asked.

## A lane that waits

Waiting costs next to nothing here. Whoever else wants this model needs the same computer,
and when it wakes up, its server still has all that it had read. So a lane on a server of
your own now waits until that is back, or until you stop it
([ServerWatch](../src/main/providers/server-watch.ts#export%20class%20ServerWatch)). Every
five seconds it looks again, and it says what it is waiting for:

> Mac mini is off or asleep, or not in this network (192.0.2.1). This lane waits for it, and
> then goes on by itself.

Then it sends the same request once more. What the model was writing is lost, but not what it
had read. The line under the turn says how much of the time went into waiting, and the
model's speed does not suffer for it.

One kind of server is not worth the wait: one that this very request brings down, for lack of
memory, say. It would go down each time that it came back. So when a server is gone four times
in a row while its computer is on, the lane gives up, and says why.

Claude Code sends its own requests, and has its own patience. It can be told to try [up to 300
times](https://code.claude.com/docs/en/errors#tune-retry-behavior). But then it does so for
every error of a server, also for one that never gets better, and only at the end does it say
what the server complains of. So we put something in between instead: a small server in CTB
Code, on this computer, which Claude Code takes for the model's own. It hands on every request
and every answer as they are. While the real server is gone, it keeps the request, and to
Claude Code the answer is only slow in coming
([openRelay](../src/main/providers/relay.ts#export%20async%20function%20openRelay)). We kept
one for 20 minutes, and Claude Code was still there to take the answer.

An answer that breaks off in the middle cannot be hidden like that. Claude Code says so, and
asks again after a second. That is the request that is kept.

Then we stopped a real Ollama while it was writing, and started it again 15 seconds later,
once for each harness. Both lanes went on by themselves.

Keep the computer awake all the same, with `caffeinate -i` as above: each time that it sleeps,
an answer is lost. And if you stop a lane that waits, send it *continue* later. It still has
the whole conversation.

## Local or hosted

From the first run:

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
- Add a server in Settings at `localhost:9999`, where nothing runs. Then change its
  address to `192.0.2.1:8000`, which is [kept for
  examples](https://www.rfc-editor.org/rfc/rfc5737) and belongs to nobody. What does CTB
  Code say now, and how long does it take?
- On the Mac that runs the model, `pmset -g` says in one line whether it saves power
  (`lowpowermode 1`). `pmset -g therm` says whether heat has slowed it down, where
  the Mac keeps track of that. `pmset -g log` has a line for each time it went to sleep
  or woke up.
- Turn the Wi-Fi of that Mac off for two minutes while a lane is at work. What does the lane
  say is wrong, and what does it do when the Mac is back?
