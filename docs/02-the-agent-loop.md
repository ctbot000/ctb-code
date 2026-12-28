# The agent loop, step by step

CTB Code's own agent loop is one file: [loop.ts](../src/main/agent/loop.ts).
The method that runs a turn is [`runTurn`](../src/main/agent/loop.ts#async%20runTurn).
One *turn* is everything that happens between your message and the agent's
final answer. Inside a turn the loop goes round as many times as the model
keeps asking for tools:

```
 ┌──▶ 1. Compose   system prompt + whole conversation + tool schemas
 │    2. Request   send it to the model's API
 │    3. Stream    show the answer as it arrives
 │    4. Parse     did the model ask for tools?  ── no ──▶ turn ends
 │    5. Permit    may each call run? (rules, mode, or ask you)
 │    6. Execute   run the tools
 └─── 7. Append    add the results to the conversation
```

The inspector's **Loop** tab lights up the phase each lane is in right now.

## 1. Compose

The request is rebuilt from scratch every time:

- the **system prompt** — standing instructions, the working directory, the
  date, and the project's `CLAUDE.md` or `AGENTS.md`
  ([system-prompt.ts](../src/main/agent/system-prompt.ts));
- the **tool schemas** — name, description and JSON Schema of each tool
  ([Tools](03-tools.md));
- the **conversation** — every message so far, in a provider-neutral form
  ([conversation.ts](../src/main/agent/conversation.ts)).

## 2–3. Request and stream

The loop hands the request to a *provider*, which translates it into one API's
wire format and streams the answer back
([Wire formats](06-wire-formats.md)). As pieces arrive, the transcript shows
them: thinking, text, and tool calls whose JSON arguments grow token by token
(expand a tool card while it says *writing call…*).

Each request starts the transcript with a divider, *Request #3*, and once
the answer is in, the divider shows the input tokens counted for it, the
tokens written and how long it took. Everything up to the next divider came
with that one answer, including the results of its tool calls; the Trace
tab is divided the same way.

Requests fail sometimes — overloaded servers, dropped connections. The loop
retries what is worth retrying, with a growing pause
([`callModel`](../src/main/agent/loop.ts#private%20async%20callModel)).

## 4. Parse

The answer is added to the conversation first, then the loop looks for tool
calls. **No tool calls means the turn is over.** This is the only way a turn
ends normally: the model decides it is done.

That decision is the model's, which is why small models stumble here. They
often write *"I'll fix the file now."* and then stop — words, but no tool
call, so the loop ends. CTB Code points it out in the transcript, but does not
paper over it: watching it happen is the lesson.

There are two exceptions:

- When the loop itself asked for words, such as what the model has learned
  before old results go ([The context window](05-context-window.md)), an
  answer with nothing but those does not end the turn. The loop asks for the
  next step, or for the final answer
  ([STEP_NOW](../src/main/agent/reminders.ts#export%20const%20STEP_NOW)).
- When the model has changed a web page, and nobody has opened it since, the
  loop asks it to do that first, and to fix what does not work
  ([askToOpen](../src/main/agent/loop.ts#private%20askToOpen)). It asks once
  for each change, and takes no for an answer: a page may need a server.
  The result of the change has asked for it, too, and so does the reminder
  near the end of a turn. After the turn, CTB Code names the pages that nobody
  opened, and those that had an error or a script that failed when they were
  last opened, whatever the model's own summary says
  ([UnopenedPages](../src/main/agent/pages.ts#export%20class%20UnopenedPages)).
  A page that does the wrong thing without an error is not among them.

## 5. Permit

Every call passes the permission gate before it runs. Reading is allowed;
editing and running commands depend on rules, the lane's mode, and you
([Permissions](04-permissions.md)). A denial is not an error: the model gets a
tool result saying it was denied, and why, and adapts.

## 6. Execute

The loop validates the model's arguments against the tool's schema (they are
untrusted input), then runs the tool. Consecutive read-only calls — say, three
`Read`s — run in parallel; anything that changes things runs alone, in order
([`runTools`](../src/main/agent/loop.ts#private%20async%20runTools)). The
results share the room the context window has for them, so that asking for
ten files at once cannot push your task out of it
([The context window](05-context-window.md)).

## 7. Append

The results go into the conversation as the next message, and the loop starts
over at step 1, with a slightly longer conversation.

## Safety stops

- **Max requests per message** (Settings) stops a turn that never ends. A model
  cannot see that limit, so the loop tells it: five requests before the end it
  asks the model to check its work and sum up, and on the last request to reply
  with its summary instead of calling tools
  ([`addReminders`](../src/main/agent/loop.ts#private%20addReminders)). If
  nothing is written by then, there is no work to check. Then it asks the model
  to begin, or to answer. If a changed page is still to be opened, that comes
  before anything else. The limit holds in Claude Code's lanes, too, but there
  the model is not told of it ([inside Claude Code](07-claude-code-inside.md)).
  If you change the number, a lane goes by the new one from your next message
  on.
- **Reading without end.** The same method steps in when 20 requests went by
  without a Write or Edit, and again every 10 while nothing is written at
  all. *"Start now"* alone does not help a small model that wants one more
  look. So the loop asks for two things in one answer: what the model has
  learned, in its own words, and the first step
  ([Context for a long task](../book/context-for-a-long-task.md)).
- **Interrupt** (the square button) aborts the request or tool in flight. The
  loop then repairs the conversation: every tool call must have a result, so
  unfinished ones get "Not run: the turn was interrupted"
  ([`repairHistory`](../src/main/agent/loop.ts#private%20repairHistory)).
- **Output limit.** If the answer is cut off mid-call, the truncated call is
  not run (it might parse as valid but incomplete JSON). The model is told
  what to send first and how many lines at a time
  ([`shorterCall`](../src/main/agent/loop.ts#function%20shorterCall)). Some
  servers leave such a call out without a word, which only their token count
  gives away. Then the loop asks for a shorter one all the same
  ([`askForShorterCall`](../src/main/agent/loop.ts#private%20askForShorterCall)).
  An answer can also reach the limit while the model is still thinking. Then
  there is nothing to keep, and the loop asks for one small step, now
  ([`askForOneStep`](../src/main/agent/loop.ts#private%20askForOneStep)).
  After three such answers in a row, of either kind, the loop stops: each is
  as slow as an answer can be, and leaves nothing behind.
- **Silence.** A server that sends nothing for five minutes is given up,
  except one of your own. A local model may be silent for longer and still be
  at work ([`patientFetch`](../src/main/providers/local-server.ts#export%20const%20patientFetch)).

## Try it: step mode

Click the footprints icon on a lane. The loop now pauses:

- **before every request** — the Loop tab shows the exact JSON body about to
  be sent. Look at `messages`: the whole conversation, again;
- **before every tool call** — you see the call before it runs.

Press **Step** to continue. A few steps through a task teach more than any
diagram.

In Claude Code lanes, step mode pauses before tool calls only (through a
`PreToolUse` hook): Claude Code sends its own requests, so they cannot be held.

Next: [Tools](03-tools.md).
