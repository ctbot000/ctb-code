# One long prompt

A chat looks like an exchange of messages, but the model reads a single
text. Before every request, the conversation is written out as one long
string of tokens, with special tokens marking who said what. The model
continues that string, and its continuation is the next message.

## The chat template

How the messages become one text is set by the model's **chat template**,
which it was trained with. ornith-1.5:9b's template ships inside its model
file, and Ollama applies it. Shortened, the first request of an agent's turn
comes out like this:

```text
<|im_start|>system
# Tools

You have access to the following functions:

<tools>
{"type": "function", "function": {"name": "Read", "description": …}}
…
</tools>
…
You are CTB Code, a coding agent working inside a desktop app. …<|im_end|>
<|im_start|>user
Provide a daily reward.<|im_end|>
<|im_start|>assistant
<think>
```

`<|im_start|>` and `<|im_end|>` are single tokens that open and close a
message. The tool schemas are JSON inside the system message, ahead of
CTB Code's own instructions. The text ends inside an assistant message the
template has opened, with a `<think>` tag, and the model writes on from
there. In the first scored run, one of ornith's answers, shortened, was:

```text
The "daily copies" is just server-side backup retention — not relevant to
a player daily reward. There is no existing "daily reward" feature in this
codebase. …
</think>

Let me understand the reward system and conventions thoroughly before
implementing.
<tool_call>
<function=Read>
<parameter=file_path>
public/js/shared/stickers.js
</parameter>
</function>
</tool_call>
```

First its reasoning, then a sentence for the user, then a tool call, all of
it text, in the format the template taught it. Ollama reads the call out of
the text and hands it to the agent as JSON, which is what the Trace tab
shows ([Tool calls are text too](tool-calls.md)). The agent runs the call,
and the next request carries the result back inside a *user* message:

```text
<|im_start|>user
<tool_response>
     1  // The stickers you earn for what you do, and the things the game counts
     2  // that earn them. …
</tool_response><|im_end|>
```

A model reads its own template best, because it was trained on text in
exactly that shape. A wrong template, or one the server fills in badly,
gives you a model that is confused for no reason you can see.

With a hosted model you never see this string. GLM-5.4 on Z.ai and Claude
take the messages as JSON and apply their templates on their own servers
([Wire formats](wire-formats.md) shows the JSON).
The idea is the same: one text, continued.

```widget chat-template
The messages CTB Code holds, and the one text ornith reads, in three
stages: the first request, the model's answer, and the request after it.
Hover either side to see which part is which.
```

## The model remembers nothing

Nothing is kept between requests. To go on with a conversation, the agent
sends all of it again every time: the system prompt, the tool schemas,
every message, every tool call and every result. An agent's turn of 40
requests sends its beginning 40 times.

In the first scored run, GLM-5.4's prompt grew with every request:

| Request | Prompt tokens | From the cache |
|---|---|---|
| 9 | 33,614 | 29,632 |
| 19 | 62,107 | 60,672 |
| 30 | 71,695 | 71,104 |
| 40 | 79,332 | 78,272 |

By the end, the conversation was about 80k tokens long, but the lane had
sent 2.17 million: each part of the conversation went out some 27 times on
average.

```widget resend
Every request GLM-5.4 sent in the run, split into what came from the
provider's cache and what was fresh, or added up as the turn went on.
```

## Caching the start

Since each request begins with the one before it, providers keep the work
they did on that beginning, the **prefix**, and reuse it when the next
request starts the same way ([The window and the cache](the-window-and-the-cache.md)
says what is kept). Z.ai does this by itself. Claude does it when the request
asks for it, with `cache_control`. Ollama keeps the last prompt for as long as
the model stays loaded, and CTB Code asks it to stay for 30 minutes
(`keep_alive`). All three report how much was reused. In the run, 96% of what
GLM sent came from Z.ai's cache, and cached tokens cost $0.26 a million instead
of $1.40.

The cache made the run cheap. It did not make sending free. GLM's $0.73
was:

| | Tokens | Price per million | Cost |
|---|---|---|---|
| Sent, from the cache | 2.08M | $0.26 | $0.54 |
| Sent, fresh | 0.09M | $1.40 | $0.12 |
| Written | 16.1k | $4.40 | $0.07 |

Three quarters of the bill was the conversation being read again. A turn
twice as long costs more than twice as much, since it has more requests
*and* each of them is longer. In a simple model of the run, where every
request adds the same 1,290 tokens, 80 requests would cost $1.95, 2.7 times
as much as 40.

```widget turn-cost
That model, at GLM-5.4's prices: change the turn's length and how much each
request adds, or turn the cache off.
```

## Paying to fill the cache

Z.ai charges nothing for keeping a prompt in its cache, for now
([its prices](https://docs.z.ai/guides/overview/pricing)). Anthropic charges
for putting it there, and how much depends on how long it should stay. For
Claude Sonnet 5.5, a million fresh tokens cost $2. Written to a cache that
lasts five minutes, they cost $2.50, and to one that lasts an hour, $4. Read
back, they cost $0.10. So a cache is a bet that the prompt will be needed
again before the time is up.

Claude Code bets on the hour. In the third scored run it needed only four
requests, and most of the bill was filling the cache:

| | Tokens | Price per million | Cost |
|---|---|---|---|
| Sent, from the cache | 129k | $0.10 | $0.01 |
| Sent, and written to the cache | 36k | $4 | $0.15 |
| Written by the model | 8.3k | $10 | $0.08 |

The lane's meter in CTB Code said $0.19 where this comes to $0.24. It knew
one price for writing to the cache, the five-minute one. Now it knows both,
and counts each part at its own
([costOf](../src/shared/models.ts#export%20function%20costOf)).

## What goes out before your task

The first request of a turn is much more than your message. How much more
depends on the harness:

```widget first-prompt
The first request for the third run's task in two harnesses. Pick a window
to see what fits, and which parts never reach the model.
```

CTB Code's own loop sent seven tools and a page of instructions. Claude
Code sent 13 tools, described at length. It puts its notes into your
message, ahead of the task: the instructions in the project's folder and in
every folder above it, and what it wrote down about the project before. That
is how it knows a project when you begin. After your message comes a second
system message, with the folder it works in, the date, and the skills it
could use.

In the third run some of those notes were not the project's. The lane worked
in a folder inside the home folder, so the instructions of the person
running CTB Code, in `~/.claude`, counted as the instructions of a folder
above it. They went to every model that Claude Code drove. Telling Claude
Code to leave out the *user's* settings does not stop that; it takes a list
of the files to skip. CTB Code now gives it one
([projectOnlySettings](../src/main/engines/claude-code-lane.ts#export%20function%20projectOnlySettings)).
Such a list can fail without a word. Our first one had a backslash before the
brackets of a folder named "Work (old)", the usual way to write them in a
pattern, and skipped nothing there. Only the prompt itself showed it. Take
the personal notes out of the figure to see what is left without them.

The fourth run found one more way in. A Claude login can have **connectors**,
which give Claude tools for other services, and claude.ai adds one of its own,
*Claude Docs*. Claude Code loads what the login has, so a lane that was to
write a game for children also got 719 tokens on how to write documents, and
tools that act for the account, such as one that sets up scheduled tasks. The
model stopped to think about them, and decided that it did not need them.
CTB Code now keeps both out. A setting turns the connectors off
(`disableClaudeAiConnectors`), and the tools that act beyond the lane are left
out by name
([BEYOND_THE_LANE](../src/main/engines/claude-code-lane.ts#export%20const%20BEYOND_THE_LANE)).
Tried on a lane of Haiku's, that took the first prompt from 18,269 tokens to
17,423, and from 29 tools of Claude Code's own to 23.

The prompt also met a window of 4,096 tokens, which is what Ollama gives a
model on this laptop unless it is asked for more. Ollama refused it, and
ornith never saw the task. Claude Code cannot ask for more, so CTB Code now
gives it a copy of the model with a window of 65,536 tokens written in
([What fills the window](what-fills-the-window.md)).

A larger window can be worse. Unless it is told not to, Ollama shortens a
prompt that is too long: it keeps the system messages and the last message,
and drops others from the front
([its source](https://github.com/ollama/ollama/blob/v0.40.22/server/prompt.go)).
Claude Code's last message is that second system message, so the one that
goes is yours, with the task in it. We sent ornith this prompt in a window
of 16,384 tokens. There was no error. It read 13,144 tokens of tools and
instructions, thought *"The user hasn't given me a specific task yet"*, and
asked to list the files in its folder.

Where everything fits, ornith still does not read all of it. Its chat
template writes out the system messages at the start of a conversation and
skips any that come later. So what a harness sends is not always what the
model reads. The server says how many tokens it read, and that number is
worth comparing with what was sent. Take the one at the end of the answer:
Ollama begins with an estimate.

One of the messages it skips says where a file goes on. Claude Code shows only
the first part of a long one, and tells the model so in a system message after
it. To ornith the file simply ended there. In a lane on a model of your own,
CTB Code writes it at the end of the part itself
([withWhereItStops](../src/main/engines/claude-code-lane.ts#export%20function%20withWhereItStops)).

## What this means for a harness

Everything that follows comes from these facts:

- **Keep the start the same.** The cache only helps while the prefix is
  identical, token for token. A clock in the system prompt, or tools listed
  in a different order, would make every request fresh.
- **Send less.** Every tool and every instruction is paid for in each
  request, and takes its place in the window before the work begins.
- **Add at the end.** Rewriting an old message changes the prefix from that
  point on, and everything after it is processed again.
- **Long results are paid for again and again.** A 5,000-token test log in
  request 3 is sent in every request after it. That is why tools cap their
  results, and why a long turn is worth trimming
  ([What fills the window](what-fills-the-window.md)), even though trimming
  rewrites old messages.

## Try it

- In a GLM lane, the meters under the lane's name show *in* and *from
  cache* for the turn. Their ratio is the share that was reused.
- In the Trace tab, open two requests in a row and compare their bodies:
  the second is the first, plus the answer and the results.
- **Step mode** pauses before each request, with the exact body about to be
  sent ([the agent loop](the-agent-loop.md)).
