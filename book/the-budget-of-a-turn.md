# The budget of a turn

When you send an agent a task, it starts a **turn**: request after request,
each answer a tool call whose result goes into the next request, until the
model answers without calling a tool. Nothing in the model decides when
that happens. A turn needs a budget, and it goes better when the model
knows what the budget is.

## Four budgets

Every turn spends four things at once:

| Budget | What runs out | In CTB Code's own loop |
|---|---|---|
| Requests | the loop's patience | a cap, 40 requests a turn unless you set another |
| Tokens | the window | trims, and shorter results when a prompt would not fit |
| Time | yours | each request's time in the transcript, the turn's in its summary |
| Money | yours | the cost so far, in the meters under the lane's name |

The money is counted request by request, because a price can depend on the
length of the prompt. Claude Haiku 5.5 costs five times as much when the
prompt is over 100,000 tokens. In the fourth run no single prompt of its lane
was that long, but all of them together were. Counted on that sum, the turn
would have cost $0.144. It cost $0.029
([costOf](../src/shared/models.ts#export%20function%20costOf)).

The cap is a safety stop: without one, a model that keeps calling tools
would go on until something else gave out
([The agent loop, step by step](the-agent-loop.md#safety-stops)). When the turn
reaches it, the loop stops and tells you, and you can send *continue*
([Stopped after](../src/main/agent/loop.ts#Stopped%20after)).

Inside a turn, each answer has a limit of its own, and that one is easy to
forget. On ornith's lane it was 16,384 tokens. In the third run a single answer
used it up, all of it on thinking. The turn ended after two requests, with
38 left ([Reasoning and effort](reasoning-and-effort.md)).

## The first run hit the cap twice

In the first run on the [scorecard](scorecard.md), both lanes
ended at the cap of 40 requests:

- **GLM-5.4** had built the whole feature by then. Its 40th answer called
  `npm ci`, to install what the game's end-to-end tests need. The next
  request would most likely have run those tests and found that one of its
  own was wrong. There was no next request. The turn ended on the loop's
  notice, with no word from the model on what it had done.
- **ornith-1.5:9b** spent its 40 requests reading: 62 calls, every one a
  read or a search, and no edit. It was still deciding what to change.

The two failures look different, but they share a cause: neither model knew
where the end was. GLM did not save a request for its tests or its summary.
ornith had no reason to stop reading and start writing.

```widget turn-timeline
Both lanes' 40 requests, each as wide as it took, colored by what its calls
did. Hover one to see them.
```

## Telling the model

A model knows only what is in its prompt, so after this run CTB Code's loop
started putting the budget there
([addReminders](../src/main/agent/loop.ts#private%20addReminders)):

- **Five requests before the end**, it adds a line to the latest tool
  results: how many requests are left, and to use them to check the work,
  run the tests and sum up. It names what it knows to be unchecked, such as a
  page that failed or a test that nobody has run ([Checking an agent's
  work](checking-the-work.md#name-what-is-not-checked)).
- **On the last request**, it asks for the summary instead of more tool
  calls: what changed, what works, what is left. An answer without a call ends
  the turn, and the loop remarks on one that only announces the next step. It
  does not here, where it wanted no call
  ([announcesAction](../src/main/agent/loop.ts#export%20function%20announcesAction)).
- **After 20 requests without a `Write` or `Edit`**, it asks the model to
  start on the change, a part at a time, or to answer if the task needs no
  change.

A turn that has written nothing by then needs other words than one that has.
The loop did not know that at first, as the end of this chapter tells. Now it
asks such a turn to say what it has learned, and to take a first step in the
same answer, and it asks again every ten requests
([reminders.ts](../src/main/agent/reminders.ts#export%20const%20startNow)).

It also remarks when a `Read` returns lines the turn has already read twice
([rereadRemark](../src/main/agent/loop.ts#private%20rereadRemark)), since
reading the same lines again was how ornith spent much of its window.

```widget cap-reminders
Where the loop puts its reminders, for any cap, in a turn like ornith's
with no edit, or like GLM's.
```

Each reminder is appended to the newest message, as `[CTB Code: …]`. Adding
at the end leaves the start of the conversation as it was, so the cache
still holds ([One long prompt](one-long-prompt.md)). The lane's transcript
shows each reminder as a notice, and the Trace tab keeps its exact text.

## A turn ends in a report

The end of a turn is the only part most people read. A turn that stops
without a summary leaves you to work out from the diff what happened, and
what was left undone. So the budget is not only a limit on work: part of it
has to go to checking the work and saying what it is. A person with a
deadline plans for that. A model can too, if it can see the deadline.

## What the reminders did

The second run went out on the build from before them, and in the third no
turn got as far as the first one. The fourth had all of them, in one turn of
ornith's, which read for 40 requests and changed nothing:

| Before request | The loop said | What ornith did |
|---|---|---|
| 21 | 20 requests without an edit: start, or answer | *"Actually, I've been told not to keep reading. Let me be strategic."* It read two files it had read before |
| 36 | 5 requests left: check your work, run the tests, sum up | *"I'm limited on model requests. Let me be efficient."* It read two more |
| 40 | the last one: no more tools, a summary | It wrote one: *"I have **not yet created any files**."* |

Only the last one worked. It asks for one thing, and nothing the model wants
to do first stands in its way. The other two leave it a choice. *If you know
enough to begin*, says the first, and ornith did not think that it did
([Context for a long task](context-for-a-long-task.md)). It also came only
once: for the next 14 requests the loop did not ask for a start again. The
second one took it for granted that there was work to check.

So the words had to change, and it was not enough to make them stronger. The
request that came before the 25th answer was sent again with *"Do not read any
more files now"* in it, and ornith read on, four times out of four. What got it
to begin, in about half of the tries, was a request with two parts: say what you
have learned, and take the first step in the same answer
([Context for a long task](context-for-a-long-task.md) has them all).

A budget can say when to stop. To make a model start, ask for a step that it
can take now.

## A stop that holds everywhere

The cap was a rule of CTB Code's own loop. In the fifth run ornith was also at
work in Claude Code's harness, and there it was at its 60th request, after 142
minutes, when the lane was stopped by hand. It had not written a line ([Context
for a long task](context-for-a-long-task.md) tells why). On the loop its turn
had ended at 40, with a summary.

Nobody had told Claude Code of a cap. It has a setting for one, `maxTurns`, and
a lane now hands it the number from Settings. Does it count what it should? We
tried it with the real Claude Code, on a server that only plays a model:

| Tried | What happened |
|---|---|
| A limit of 8, and a window so small that it had to sum up on the way | It stopped after 8 requests. The two summaries were not counted |
| A limit of 4, then *continue* | It stopped after 4, and after 4 more |
| A limit of 4, and a subagent that never finishes | The subagent made 67 requests, and went on |

A **subagent** is a second conversation that Claude Code starts for a part of
the work. The limit does not reach it, though its requests take the same time
and money. So the lane counts its requests itself. At the limit it stops the
subagent alone, and the main conversation goes on with what it has
([onSubagent](../src/main/engines/claude-agent-sdk.ts#private%20onSubagent)).

And a cap on requests does not see everything. A lane can spend most of its time on
summaries, which count for none. That has a stop of its own since the sixth run
([A lane that only sums up](context-for-a-long-task.md#a-lane-that-only-sums-up)).

## A word before the stop

One thing was still different. CTB Code's loop tells the model how many requests
are left. In Claude Code the turn just stopped, and the model had no say in how
it ended. The eighth run shows what that is worth. Muse-Glimmer-1.5-30B built the same
game in both harnesses on one evening, under the same cap of 40:

| | On CTB Code's loop | In Claude Code |
|---|---|---|
| Told when five were left | to open the two pages that it had changed, mend what does not work, and sum up | nothing |
| What it did then | played its game with a script, and looked at its card on the front page | ran its tests for the first time, and mended what they found |
| The end | its summary, with the 39th request | cut off after an `Edit`, with the 40th |
| Pages opened | 6 times | never |
| The game is on the project's lists | on all five | on none |
| Its word on what is left | *"nothing pending"* | none |

It is one turn of each, and in Claude Code Muse also had to read again what a summary had taken
away. But there it was in the middle of mending when the turn was over, and nobody had told it
that there was an end.

Now a Claude Code lane says it, too. Claude Code has **hooks**: points in its loop at which it asks
a program of yours whether there is something to add, or to forbid. One of them, `PostToolBatch`,
comes [when all the calls of an answer are done](https://code.claude.com/docs/en/hooks#posttoolbatch),
before the next request. What the program gives back there, the model reads after the results. So
with five requests left, and before the last one, CTB Code says there what its own loop would say:
how many are left, and what nobody has checked
([nearTheEnd](../src/main/engines/claude-agent-sdk.ts#private%20async%20nearTheEnd)). After the turn,
it tells you what is still open. We put Muse's recorded turn through it. With five requests left,
Muse would have heard that nobody had opened its page or run its tests.

Does it change how a turn ends? We gave Haiku a small task: a page that asks the 7 times table, with
tests. Haiku needs seven or eight requests for that, and got six:

| | Without the word, 3 turns | With it, 3 turns |
|---|---|---|
| The end | cut off after a tool call, all three | a summary, all three |
| What the model says of what is left | nothing | what it had not tried, all three |
| What CTB Code says under the turn | that the requests ran out | which files nobody has opened or run |

It is not for free. The last request goes into the summary, and no longer into the work. One of the
three had not linked its new page yet, and said so.

**The words had to be different.** To a model that has written nothing by then, CTB Code's loop
says: tell me what you have learned, and take the first step. We tried that here first. One Haiku in
three took it at its word. It wrote one file with each answer, and had none left to run its tests or
to open its page. Without a word, all six had written their three files in one answer. So here the
model is asked to make its changes now, *"as many in one answer as you can"*
([ALL_AT_ONCE](../src/main/agent/reminders.ts#export%20const%20ALL_AT_ONCE)). After that, three out
of three did.

**Not every model can hear it.** Claude Code sends the words on as a system message in the middle of
the conversation. The server makes one text of all messages, by the model's template, and ornith's
skips every system message but those at the start ([One long
prompt](one-long-prompt.md)). Muse and Qwen hear it. We gave each of them the task with the 7 times
table, too, and a limit of eight. Both did with their next request what they were told. Qwen ran its
tests. Muse opened its page, found something to mend, and ran its tests after that. Both had a
request left for their summary.

## Try it

- In Settings, *Max model requests per message* sets the cap. Try a low
  one on a big task and read the last answer.
- Give a Claude Code lane the same low number. Notices in its transcript say when
  the model was told. Does the turn end in a summary? *continue* gives it as many
  requests again.
- Search the Trace tab for *Reminder* to see each one as the model read it.
- Compare a lane's last answer with its diff. Does the summary say
  everything the diff does?
