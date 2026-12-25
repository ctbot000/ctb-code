# Context for a long task

A long task reads more than a window holds. Sooner or later something has to
go, and whatever goes, the model no longer knows. This chapter is about that
choice: what to keep, what to cut, and when to sum up instead.
[The window and the cache](the-window-and-the-cache.md) says what a cut
costs in time. Here it is about what a cut does to the work.

The fourth scored run on the [scorecard](../docs/10-scorecard.md) makes the
case. The task was one sentence, *Add a speed game for addition*, for a
project of 31 small arithmetic games. Two lanes ran ornith-1.5:9b in a window
of 65,536 tokens, twice that of the runs before. CTB Code's own loop cut old
results out of the conversation. Claude Code summed the conversation up.
Neither lane wrote a line of code.

## Forty requests of reading

On CTB Code's loop, ornith read 20 files 71 times, `index.html` and
`js/game.js` ten times each. All that text would have filled its window five
times over.

So the loop cut. When a prompt passes 70% of the window, it puts a short stub
in the place of the oldest results
([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).
It did that 15 times, and at the end 75 of the 80 results were stubs. Until
then, a result had been in the prompt for three requests, on average.

```widget reread-map
What ornith read, request by request, and how long each text stayed in its
prompt. Move to any request to see what it still had, and what it thought.
```

It looks like a model that cannot make up its mind. But of the 51 times that
ornith went back to a file, the file's text was gone from its prompt 39
times. It read again because it had to. That is not the whole answer, as a
test further down shows.

## What a cut leaves

After a trim, the prompt still has the task, the newest results, and every
call the model made. In the place of an older result it has a line like this:

```text
[Earlier output of Read js/speed.js, lines 1-346, removed to save context
(18,413 characters). Read those lines again only if you still need them.]
```

That says what was read, and nothing of what was learned from it. What ornith
had learned was in its thinking. At request 11 it wrote a page of notes there:
which files make up a game, how a game's code reaches the page and the tests,
what the bar at the top counts, that a challenge lasts 90 seconds, and that
the `speed.html` it had found is about another kind of speed. The next
request had none of it. CTB Code does not send a local model its earlier
thinking ([Reasoning and effort](reasoning-and-effort.md)).

So ornith began again. At request 10 it had made a plan of five steps, from
the new page to the README. At 22 it made one again, and at 25 once more. The
first step of that one was *"Understand the project conventions"*.

The loop saw it go round, and told it so, 26 times: *"You have now read these
lines of index.html 6 times in this turn. If you already know enough, go on
with the task instead of reading them again."* But it did not know enough any
more. The loop itself had taken that away.

## Room to work

A cut is worth its price only if a good stretch of work fits before the next
one. The loop means to trim from 70% of the window down to 30%. In this turn
a trim got it down to 42%, on average. It leaves the newest two exchanges
alone, since the model is most likely at work on those. Here these two took
21,000 tokens, more than the 30% has room for. That left 18,000 tokens until
the next trim, and each request brought in 9,000.

```widget room-to-work
What fits between one cut and the next: the grey part stays, each block is a
file, and the dashed line is where the next cut comes.
```

The larger window did not help, because the reads grew with it. A `Read` may
return a tenth of the window, whatever its size, so twice the window is full
after about as many of them.

The turn can be replayed under other rules, with the model's answers as they
were. With the rules of the run, the replay makes the run's 15 trims, at the
same requests and of the same sizes. With others:

| Rules | Trims in 40 requests | Tokens left after a trim, on average |
|---|---|---|
| spare the newest two exchanges, as in the run | 15 | 28,400 |
| spare the newest one | 11 | 19,000 |
| spare two, and return half as much for a `Read` | 7 | 20,700 |
| spare one, and return half as much | 7 | 17,500 |

What the replay cannot say is what ornith would have done with another text
in front of it.

## Summing up instead

Claude Code does it another way. When the conversation nears the end of the
window, it asks the model for a summary, and goes on from that. CTB Code's
loop does the same, but only between turns
([compact](../src/main/agent/loop.ts#async%20compact)). In this lane the mark
was at 36,152 tokens, and ornith passed it three times in eight requests.

A summary keeps what a trim loses. ornith's had the functions of
`js/speed.js` with their line numbers, and what to change in each. But it
has weak points of its own, and the run showed three:

- **It costs a long answer.** The model has to read the whole conversation
  and write an account of it. The three took 3, 5 and 8 minutes, some of it
  waiting for the other lane, and came to half of the turn.
- **It can change the task.** In its first answer ornith had meant to *"add a
  new one for addition"*. Its first summary quotes the request word for word,
  and then explains it: *"This is an extension of the existing speed game
  rather than a standalone new game."* Nobody had said so. But it stood under
  *Primary Request and Intent*, and both later summaries copied it along with
  the request.
- **It has no file in it.** To change a file, a model needs its text. After
  the third summary ornith read `js/speed.js` again, all 1,126 lines, and
  that alone was more than the room there was. Claude Code saw the window
  fill up right after a summary for the third time, and gave up:
  *"Autocompact is thrashing."*

The last one is a matter of size, as above. Claude Code returns up to 25,000
tokens of a file by its own count, whatever the window. In the lane's window
of 65,536, one such file is all the work that fits between two summaries.
Choose *Claude Code* in the figure above to see it.

| | Cutting old results | Summing up |
|---|---|---|
| Who does it | the harness, in no time | the model, in a long answer |
| What it cost here | a minute and a half each, to read the new prompt | 3 to 8 minutes each |
| What stays | the newest results, word for word | what the model makes of everything |
| What goes | what was learned from the rest | the text of every file, and any mistake is kept |
| What ornith did next | looked at the project again | read the file again |

## Would notes have helped?

So let the model write down what it needs before the results go. That was to
be this chapter's advice. It sounds right, so it was tried first. Request 25
came right after a trim, and ornith began over there. The same request was
sent to it again, 32 times in eight ways, and only its next step counts: does
it begin to write a file, or go back to reading?

```widget next-step
The same request, sent again 32 times. A square is one try, and its number
says how many files ornith read next. Pick one to see what it was given and
what it said.
```

It went back to reading every time.

- **With that trim undone** it read on all the same. The five files that the
  trim had taken were back, 52,000 tokens in place of 32,000. *"Now I have a
  clear understanding of the project,"* it said in one try, and asked for two
  more files.
- **Its own plan**, the one it had thought out at request 10, changed nothing.
- **Its notes** made it read less. Asked for them just before the trim, it
  wrote down which files make up a game, what they share, and the steps to
  take. With them it read 11 files in eight tries, against 18 in the eight
  without. *"Let me confirm the game.js framework helpers before building,"*
  it said in one.
- **The reminder to start** did not make it start, with notes or without.

So it is not enough to undo one trim, nor to give the model notes of what it
lost. ornith wanted one more look, whatever it had in front of it. In ten
tries it asked for a file from its first line, and those lines were still in
its prompt.

There was one sign of a start, and not where it was looked for. ornith wrote
its notes with the five files still in front of it, and it did not always
stop there. In two of the four tries it went straight on to write a file,
`js/addition.js` in one and `js/sumadd.js` in the other. It did that in none
of the 32. So the order may matter: first the notes, then the work, and only
then the trim. Four tries are few, though, and no tools were on offer in
them, so that is a lead to follow and not yet an answer.

The test has its limits. Nine trims before that one had taken 44 results, and
those stayed gone. Each line that ornith had read by then, counted once, makes
some 100,000 tokens, and the window holds 65,536. So the turn cannot be tried
without any trim. And these are single steps from one moment of it. They do
not say what ornith would have done five steps later. But they took half an
hour, and showed that a cure which sounds right falls short before anyone had
built it in.

## Needing less

The third lane never had to cut anything. Claude Haiku 5.5 began by asking
git what the last commit had changed. That commit had added a game too, so
its list of files was a list of every place a new game has to go. Haiku read
those places, 44,016 characters in three answers, and began to write at its
fourth request.

By ornith's count that is some 19,000 tokens. It would have fitted into
ornith's window without a single trim. ornith read almost twenty times as
much, and never asked git. The best way to handle a full window is to fill it
with less, and a model that knows where to look needs less. If yours does
not, tell it: *"do it like the last commit, which added a game"* costs one
line.

## What this means for a harness

None of this is changed in CTB Code yet. The run asks for it:

- **Keep what was learned, not only what was read.** Notes written before a
  trim made ornith read less, though not begin. Ask for them without offering
  tools: with tools, it called one instead. And see whether it can go on from
  them before anything is cut.
- **Cut to where work fits.** A trim that stops short of its aim comes back
  two requests later. In the replay, shorter reads did the most for that.
- **Fit a read to the window.** In a small one, no tool should return more
  than a fraction of the room between two cuts.
- **Keep what the user said apart from what the model makes of it.** A summary
  that puts both under one heading hands a guess on as the task.
- **Know what you took away** before you tell a model that it has seen it all.
- **Try a cure on the moment that needs it.** Send the recorded request again
  with the cure in it, and look at the next step.

## Try it

- In a local lane's Trace tab, open the request after a *Trimmed* entry and
  look for *Earlier output of* in its messages. What would you still know?
- In a Claude Code lane that has compacted its conversation, search the Trace
  tab for *being continued* and read the summary. Is the task in it still
  yours?
- Type `/compact` in a lane of CTB Code's own loop between two pieces of
  work, and compare the Context tab before and after.
