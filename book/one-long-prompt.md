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
(the [guide's Wire formats](../docs/06-wire-formats.md) shows the JSON).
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
says what is kept). Z.ai does this by itself and reports how much was
reused. In the run, 96% of what GLM sent came from its cache, and cached
tokens cost $0.26 a million instead of $1.40.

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

## What this means for a harness

Everything that follows comes from these facts:

- **Keep the start the same.** The cache only helps while the prefix is
  identical, token for token. A clock in the system prompt, or tools listed
  in a different order, would make every request fresh.
- **Add at the end.** Rewriting an old message changes the prefix from that
  point on, and everything after it is processed again.
- **Long results are paid for again and again.** A 5,000-token test log in
  request 3 is sent in every request after it. That is why tools cap their
  results, and why a long turn is worth trimming
  ([the guide on the context window](../docs/05-context-window.md)), even
  though trimming rewrites old messages.

## Try it

- In a GLM lane, the meters under the lane's name show *in* and *from
  cache* for the turn. Their ratio is the share that was reused.
- In the Trace tab, open two requests in a row and compare their bodies:
  the second is the first, plus the answer and the results.
- **Step mode** pauses before each request, with the exact body about to be
  sent ([the agent loop](../docs/02-the-agent-loop.md)).
