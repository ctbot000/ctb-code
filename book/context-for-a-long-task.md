# Context for a long task

A long task reads more than a window holds. Sooner or later something has to
go, and whatever goes, the model no longer knows. This chapter is about that
choice: what to keep, what to cut, and when to sum up instead.
[The window and the cache](the-window-and-the-cache.md) says what a cut
costs in time. Here it is about what a cut does to the work.

The fourth scored run on the [scorecard](scorecard.md) makes the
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
prompt. Move to any request to see what it still had, and what it thought. The
second turn in it comes further down.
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
a trim got it down to 42%, on average. It left the newest two exchanges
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

Five days later the same thing showed with another model. Muse-Glimmer-1.5-30B got the
same sentence three times in two days, and from the second time on it had four times the window:

| | 29 December | 30 December | 30 December, evening |
|---|---|---|---|
| Window | 32,768 tokens | 131,072 tokens | 131,072 tokens |
| Read with the first files it opened | 15,600 tokens, of four files | 31,200 tokens, of three | 31,400 tokens, of three |
| Files read by the first `Write` | 6 | 12, and there was none | 13 |
| The prompt by then | 25,384 tokens | 73,143 tokens | 78,040 tokens |
| The time by then | 2 min 38 s | 10 min 26 s | 19 min 36 s |

In the small window it had to begin, and in the large one there was always room for one
more file. These are single turns, and with a little less thinking from the second time on, so
this proves nothing. But on a computer of your own, reading takes time: this one reads 100 to
150 tokens a second, and nine of the ten minutes went into that the second time. Then the
[computer fell asleep](a-model-on-your-computer.md#when-the-computer-falls-asleep), and there
was no file yet. The third time it stayed awake. Muse read for eleven minutes, planned for
eight, and then wrote a whole game, with a single trim on the way.

The turn can be replayed under other rules, with the model's answers as they
were. With the rules of the run, the replay makes the run's 15 trims, at the
same requests and of the same sizes. With others:

| Rules | Trims in 40 requests | Tokens left after a trim, on average |
|---|---|---|
| spare the newest two exchanges, as in the run | 15 | 28,400 |
| spare the newest one | 11 | 19,000 |
| spare two, and return half as much for a `Read` | 7 | 20,700 |
| spare one, and return half as much | 7 | 17,500 |
| spare one, and trim one request later, as CTB Code does now | 8 | 17,400 |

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
it begin to write a file, or go back to reading? The figure has 32 tries more,
which come further down.

```widget next-step
Two requests of the turn, sent again 64 times in all. A square is one try, and
its number says how many files ornith read next. Pick one to see what it was
given and what it said.
```

In those 32 it went back to reading every time.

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
then the trim.

## What it knows, and the first step

So the lead was followed: one request that asks for both, sent while
everything is still in the prompt. It was tried at two moments, with the trim
there undone. One is request 25 again. The other is request 7, right after the
turn's first trim.

One word mattered more than the rest. Asked for *notes*, ornith thought of a
file:

| What it was asked, for one answer | At request 7 | At request 25 |
|---|---|---|
| *Write notes for yourself* … *then take the first of these steps* | 4 of 4 made a file or a list of them, none began | 2 made a file or a list, 1 began |
| *Write notes for yourself, right here* … *then make the first file of the change itself* | 4 made a file, none began | none made a file, 1 began |
| *First say, before any tool call* … *then, in the same answer, take the first of these steps* | none made a file, 1 began | none made a file, 3 began |

Asked for notes at request 7, it said nothing in any of the eight tries. It
made a to-do list once, and called `Write` seven times: for a `NOTES.md` in the
project, for a file at the top of the disk, for one in the user's home folder.
That was its first step. *Right here* and *the change itself* were meant to
prevent just that. At request 25 they did, at request 7 they did not.

So the loop does not ask for notes. It asks the model to say what it has
learned ([notesRequest](../src/main/agent/reminders.ts#export%20function%20notesRequest)).
What ornith knew was then in its answer all eight times, and it began the game
in four of them. One time in two is not always. But the loop asks again: at the
next trim, and every ten requests while nothing is written.

The order matters, as the lead said. After the trim, with the five files gone,
the same request got a beginning in one try of four. And being firm did not do
it. *"Do not read any more files now"*, a reminder said for this test, and
*"your next call must be Write or Edit"*. ornith read on, four times out of
four.

Four tries are few. In an earlier round, at request 25 and at the first trim of
another turn, *right here* had won with three beginnings in four at request 25.
Tried again for the figure, it had one. The loop's words began in half of the
tries in both rounds.

These tries have their limits. Before request 25, nine earlier trims had taken
44 results, and those stayed gone. Each line that ornith had read by then,
counted once, makes some 100,000 tokens, and the window holds 65,536. So that
moment cannot be tried without any trim. And these are single steps. They do
not say what ornith would have done five steps later. But the first 32 took
half an hour, and showed that a cure which sounds right falls short before
anyone had built it in.

## The whole turn again

A step is not a turn. So ornith got the whole task once more, alone, on the
loop that asks before it trims: the same words, the same commit, the same
window, and the same 40 requests.

| | The scored run | Once more |
|---|---|---|
| Trims | 15 | 4 |
| Tokens left after a trim, on average | 27,700 | 16,200 |
| Reads | 71, of 20 files | 30, of 14 files |
| A result stayed in the prompt for | 2.9 requests | 5.7 requests |
| Went back to a file whose text was gone | 39 times | 8 times |
| First file written | never | at request 14 |
| Written in the end | nothing | 6 files, 958 lines |

Choose *Once more, after the fixes* in the first figure to walk through it. The
loop asked four times what ornith had learned, right before each trim, and each
time it said so, in some 500 to 850 characters. Twice it went on to read, and
twice it wrote in the same answer. What it had said stayed in its prompt to the
end: how the project names its files, that `speed.html` was taken, seven steps
to do, and later which of them were done. It never planned from the start again.

One turn proves little, since ornith answers differently each time. But this
time it got to work.

## What it copied, and what it made up

The game does not work, though. The page opens, shows a sum and counts down,
and a right answer does nothing. The function that takes the answer,
`submitAnswer`, stops half way.

ornith wrote that file, 547 lines, in one answer. Nine lines of ten in it stood
in its prompt word for word, in three other games of the project. But that
function did not stand there whole. A `Read` ended where its limit fell, after
430 to 450 lines of these files, and in all three that was inside `submitAnswer`:

| File | Lines in the prompt | `submitAnswer` |
|---|---|---|
| `js/speed-game.js` | 1–427 | 426–470 |
| `js/quiz-game.js` | 1–145 and 451–628 | 421–465 |
| `js/beat-game.js` | 452–631 | 439–485 |

The lines that would have closed the gap had gone with the last trim. Was that
the reason? It was tried, like the rest. ornith got the same request again, with
its own answer up to the first line of that function, and wrote on from there:
eight times with the prompt as it was, and eight times with the same reads, had
they ended between two functions. Then each function was run.

```widget whole-function
The function as ornith wrote it, in the turn and 16 times more. Pick a column
to see what goes wrong, and which lines stood nowhere in its prompt.
```

In pieces, it wrote the function to its end all eight times, since its prompt
had the second half. So it was chance that it had stopped half way in the turn.
But the first half it made up, each time in another way. One of the eight took
a right answer as it should, one could deal with *"I don't know"*, and none
could do everything.

Whole, it copied the function nearly line for line. A wrong answer and *"I don't
know"* worked all eight times. A right answer never did. All eight broke at the
same place, where the function meets ornith's own scoring. The project's games
hand their `grade` an object with the answer in it. The `grade` that ornith had
written at request 14 wants the number, so it takes every answer for a wrong
one. That file was in the prompt too, but ornith followed the pattern.

So what a model says it has learned carries facts over a trim, not code. To
write after a pattern, it needs the pattern in front of it, whole. And even then,
only running the game shows whether the parts fit. ornith ran its sums once, at
request 18, and the game never. Its summary says *"Core logic is tested and
verified"* ([Checking an agent's work](checking-the-work.md)).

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

CTB Code's loop now does the first two of these, and its Claude Code lanes on a
local model the third:

- **Keep what was learned, not only what was read.** Before a trim, with
  everything still in the prompt, ask the model to say what it has learned, and
  to take the next step in the same answer
  ([askForNotes](../src/main/agent/loop.ts#private%20askForNotes)). Then trim.
- **Cut to where work fits.** A trim that stops short of its aim comes back
  two requests later. CTB Code spares only the newest exchange now
  ([TRIM_SPARES](../src/shared/loop-limits.ts#export%20const%20TRIM_SPARES)).
- **Fit a read to the window.** In a small one, no tool should return more
  than a fraction of the room between two cuts
  ([readLimit](../src/main/engines/claude-code-lane.ts#export%20function%20readLimit)).
  Choose *Claude Code, shorter reads* in the figure above: four of them fit,
  where not one whole file did.
- **Keep what the user said apart from what the model makes of it.** A summary
  that puts both under one heading hands a guess on as the task.
- **Know what you took away** before you tell a model that it has seen it all.
- **End a read where the code does**, between two functions. One that stops
  inside a function hands over half a pattern, and a small model makes up the
  rest. CTB Code's `Read` did that until this run. The next part tells how it
  stopped.
- **Take out what can be looked up**, the files that the model wrote included.
  In a small window they can be most of the prompt, as a later part shows.
- **Ask for the next step while the model has what it needs for it.** A summary
  says what comes next, and takes away what it takes to do it. The last part
  shows both ways side by side.
- **Try a cure on the moments that need it**, and on more than one. Send the
  recorded request again with the cure in it, and look at the next step.

## Where a read ends

A `Read` returns as many lines as fit its limit, and the limit knows nothing
of the code. How often does it fall inside a function? We let CTB Code's `Read`
go through 1,704 files of JavaScript, TypeScript and Python, from the first line
to the last, and counted the reads that ended inside a function, though it was
short enough to fit whole into one read:

| Window | As it was | As it is now | Reads it takes now |
|---|---|---|---|
| 32K | 54 of 100 | 11 of 100 | 4% more |
| 64K | 60 of 100 | 7 of 100 | 2% more |
| 128K | 61 of 100 | 7 of 100 | 1% more |

In the project of the addition game it had been 52 reads of 53, since its files
are long and each game's functions stand inside one large function.

So a `Read` that has to stop early now looks back over the last fifth of what
fits, and ends before the line that is indented least, after a blank line if
there is a choice
([endOfRead](../src/main/tools/files.ts#export%20function%20endOfRead)). It
knows no language, and needs none: people indent what belongs together. In the
three files above, it now ends right before `submitAnswer`. The next read begins
with that function, and has it whole.

A fifth is a compromise. With a tenth, 16 of 100 still ended inside a function.
Going by blank lines alone it was 30, since people leave them inside functions,
too.

## What the model writes fills the window, too

CTB Code's trims used to take out what tools had returned, and nothing else.
What the model wrote stayed, and in a small window that can be most of the
prompt. Qwen4-35B-A3B got the addition game, too,
[on another computer](a-model-on-your-computer.md) whose memory left the lane a
window of 28,269 tokens. It wrote the game's logic and the tests for it, and then
mended both.

Six of its last eight requests began with a trim. Each took out a result or two,
and left 19,100 to 22,400 tokens, where the loop aims for 8,500. There was
nothing more to take:

| In the conversation, at the last request | Characters |
|---|---|
| The model's calls, with every file and script in them | 43,000 |
| What the tools returned | 5,100 |
| What the model said | 2,500 |
| What it was told | 900 |

The turn's 40 requests ended with 23 of 26 tests passing, and without a page to
play on.

But the two files stood on the disk all the while. So a trim that has taken the
old results, and is still short of its aim, now goes on to the text of old files
([trimFileWrites](../src/main/agent/loop.ts#export%20function%20trimFileWrites)).
The call stays, with a line like this in the place of the file:

```text
[CTB Code: 407 lines were left out here, to save context. Read the file to see
what it holds now.]
```

Two things it leaves alone. The newest file stays whole, since the model is most
likely at work on that one. And every script does: a file can be read again, but
what a script did cannot be looked up.

Here are two recorded turns, replayed with the answers as they were:

| | Only results go | Old files go, too |
|---|---|---|
| Qwen, window of 28,269: trims in the turn | 8 | 2 |
| its prompt after the second trim | 14,700 tokens | 9,100 tokens |
| ornith's second turn, window of 65,536: trims | 4 | 4 |
| its prompt after the last trim | 22,400 tokens | 12,500 tokens |

A model could take such a line for the file, or copy it into the next one. So we
sent Qwen and ornith a recorded request with these lines in it, as it was, and
then with two tasks that they make hard: write that file once more, and write a
second one that uses it. In 17 tries, no model copied the line, and none wrote on
from memory. Fifteen began by looking the file up, and two by looking at another
one. Should a model copy the line all the same, `Write` and `Edit` refuse it.

Then Qwen got the whole task once more, with the new rule and a window of 28,000
tokens. Its 40 requests had 3 trims in place of 8. The second came right after it
had written the page's script. It took out ten results and three old files, and
the prompt went from 22,700 tokens to 9,200. In its next answer Qwen named what
the script uses of the game's logic, *"I need to verify these exist in the logic
module"*, and looked them up.

This time the game got its page, a link to it, and 18 tests that all pass. But
the page does not start. Its script asks for an element named `card`, and the page
has none. That was not the trim's doing: the script was the newest file, so all of
it was in the prompt when Qwen wrote the page. With that one name added, the game
plays. It is one turn against one, so some of the difference may be chance.

## One model, two harnesses

On 28 December ornith got the addition game twice more: on CTB Code's loop as
it is now, and in Claude Code. The task, the commit and the window of 65,536
tokens were the same. One turn came after the other, so each had the model to
itself.

```widget two-harnesses
ornith's two turns on one clock. Pick a stretch to see what it did, or what a
summary said to do next.
```

On the loop it began to write with its fifth request, and changed files 13
times. In Claude Code it made 60 requests and wrote nothing, until the lane was
stopped by hand. The requests took 38 minutes, as long as on the loop. Another
104 went on 13 summaries.

Both harnesses had the same thing to deal with: the window is full, and
something has to go. They ask the model in different ways.

**The loop asks in the middle of the work.** With everything still in the
prompt, it wants two things in one answer: what the model has learned, and its
first step. ornith wrote 599 characters on how a game is built in this project.
In the same answer came the core of its own game, a file of the kind it had
just read. Only then did the old results go.

**Claude Code asks for a summary**, an answer of its own. The summary takes the
place of the whole conversation, except for the newest result. So the next
request has a text that says what to do, and not the files to do it with. In
eleven of the first twelve summaries, what to do was to read on.

The fifth of them says it like this:

> I should finish reading `css/speed.css`, `js/speed.test.js`, the `index.html`
> speed entry, and `js/sumdiff-game.js`'s
> `tipFor`/`renderFeedback`/`submitAnswer` details before writing, to match
> conventions precisely.

So do the sixth, the seventh, the eighth and the ninth, word for word. Each
took the sentence over from the one before. From the fifth summary to the end
of the turn, ornith opened none of these four files. 27 of its last 29 reads
went to `js/speed.js` and `js/speed-game.js` once more, because a summary has
the names of their functions and not their text. The list of what was left to
read never got shorter, so the reading never came to an end.

There was not much room to break out of it. After a summary the next prompt
held 20,000 tokens, on average, and Claude Code sums up at 36,152. Four
requests fit between. The twelfth summary said at last: *"Start writing the new
addition speed game."* ornith looked at three files once more, to write after
their pattern, and the window was full. The thirteenth summary was a single
sentence: *"I'll read the remaining critical utility functions from speed.js …,
then write the summary."*

This is one turn of each, and ornith answers differently each time. But three
days before, its lane in Claude Code had gone the same way for as long as it
lasted: 8 requests, 3 summaries, nothing written.

A list of things to do that comes back unchanged is a sign that the work goes
round in a circle. You can see it when you read two summaries of a lane one after
the other.

## A lane that only sums up

A day later another model went the same way. Muse-Glimmer-1.5-30B is three times
as large as ornith, and got the same task in both harnesses. On CTB Code's loop it
had a window of 32,768 tokens, and wrote its first file 7 minutes after it began.
In Claude Code its window was twice as large. There it wrote its first file after
147 minutes. Five summaries had taken 108 of them, and one of the five was lost,
when the server could not be reached.

This time the summaries were not to blame. From the second on, each named every
file to make: *"implement a standalone addition-speed game following the
`near`/`sumdiff` pattern"*. Each time the model looked at that pattern once more
before it began, because a summary has the names of the files in it and not the
text. Twice the window was full again before it had written a line.

Then it did write, and the window filled even faster. Each summary took the one
before along and added to it, so they grew: 15,500 characters at first, and 71,900
at last. After the last two, a single request was enough to fill the window again.

And what a summary says is taken for true. The model wrote the game's script first.
That script looks for a part of the page named `form`. The page did not exist yet, but
the summary says of the script: *"all ids it produces match the planned `add.html`
shell ids."* Nobody had checked that. In the project's other games the part is named
`answer-form`, and the same summary says so, further up. Two requests later the model
wrote the page, with `answer-form` in it. The page opens, its script stops at that very
place, and no question appears. (The published session shows only the start of each
summary. These words are from Claude Code's own record of the lane.)

Reading, summing up, and reading again can go on for hours, and nothing in it is an
error. So a lane that runs another model than Claude in Claude Code now watches for
it. Whenever the window is full, it compares the files of its folder with the time
before. When that has happened three times in a row and no file has changed, it
stops, before the next summary begins, and says why
([onWindowFull](../src/main/engines/claude-agent-sdk.ts#private%20async%20onWindowFull)).
Send *continue*, and it goes on, with a new count.

Is three the right number? Of our recorded lanes, only three with such a model ever
filled their window in Claude Code, so it is little more than a guess. None of them
had changed a file by the third time, and two never did. This rule would have
stopped the one of the fifth run after 15 of its 142 minutes, and this one after 31.
It was stopped by hand after 207.

In the eighth run the rule was needed for the first time. Qwen4-35B-A3B had the addition game to
build in Claude Code, in a window of 65,536 tokens. That was full after 8 requests, after 12 and
after 14, with not a line written, and the lane stopped after ten minutes. On CTB Code's loop the
same model built its game in the same window. And the rule kept out of the way of Muse, which
filled its larger window once that evening, and had begun to write long before.

In the ninth run Muse filled that window once more, and by then its game was done. Its
last request but one had tried the test page, and only the closing words were missing.
Claude Code does not know that. It summed up 102,125 tokens in 7,714, for 6 minutes and
38 seconds. Then Muse wrote 520 tokens, and since half of what it read for that was new to
its server, they took 1 minute and 41 seconds. So a fifth of the turn went by after the work
was over. On a hosted model that is a matter of seconds.

What would have helped more is room. Claude Code sums up when it has less left than
an answer and 13,000 tokens take
([summarizesAt](../src/main/engines/claude-code-lane.ts#export%20function%20summarizesAt)).
In this lane that was at 36,152 tokens, and after a summary 11,000 to 21,000 of
them were in use again. The server had a window of 131,072, where it would have
been at 101,688. The profile did not ask for it ([A larger window, and another
harness](a-model-on-your-computer.md#a-larger-window-and-another-harness)).

## Try it

- In a local lane's Trace tab, open the request after a *Trimmed* entry and
  look for *Earlier output of* in its messages, and in a long task for *left out
  here*. What would you still know?
- A little above it, search for *nearly full*: there the loop asks the model
  what it has learned. Compare its answer with what the trim took.
- In a Claude Code lane that has compacted its conversation, search the Trace
  tab for *being continued* and read the summary. Is the task in it still
  yours?
- Read ornith's second turn as it ran, in
  [the recorded session](https://ctbot000.github.io/ctb-code/sessions/2026-12-27-addition-speed-game/).
  What it says at request 14 is still in the prompt of request 40.
- Compare ornith's two lanes in
  [the fifth run](https://ctbot000.github.io/ctb-code/sessions/2026-12-28-addition-speed-game/).
  In the second, look for *compacted* and see what it reads after each one. Then do
  the same with Muse's, in
  [the sixth](https://ctbot000.github.io/ctb-code/sessions/2026-12-29-addition-speed-game/).
- Type `/compact` in a lane of CTB Code's own loop between two pieces of
  work, and compare the Context tab before and after.
