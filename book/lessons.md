# Lessons from the runs

What CTB Code's runs have taught so far, newest first. Each lesson says
what happened, what changed because of it, and which chapter explains it.
Each run's own record, with its scores and its published session, is on
the [scorecard](scorecard.md).

## 2027-01-02 · The addition game, and an end that nobody saw

[The ninth scored run](scorecard.md): the same sentence for Haiku, for Muse in both harnesses, and
for a free model at Kilo in both. Haiku and Muse built three whole games. Kilo's model never
answered.

- **Somebody has to see the end.** Three models began the timed round of their game with the last
  step of a script, read its first second, and called it checked. In Haiku's game another stage after
  the end begins a round that never ends. A script could not have waited for it, since both take 90
  seconds. *Changed:* a script can have the time go by at once, and hears of a clock that it leaves
  running. So do you. Of six new lanes of Haiku, four then saw an end. *Explained in* [Checking an
  agent's work](checking-the-work.md#play-it-to-the-end).
- **Reading is not using.** In 22 files the project has a helper that picks the right Korean word after a
  number. Muse had read it in both harnesses, and wrote a fixed word that is wrong after four to six
  digits of ten. What all three did follow is the order of a list, because a test checks it. *Changed:*
  the project has a test for the word, too. It plays every game and reads what it shows, and it found
  the same slip in eight of the 33 games that were there before. *Explained in* [Checking an agent's
  work](checking-the-work.md#reading-is-not-using).
- **Five grades make no ranking.** Three lanes of this run had the same two, a 4 and a 4, though one game
  has a round without an end, and the others do not. *Changed:* every fault takes points, by what it does
  and how often, and the lanes are ranked by what is left. All runs were scored again. Fine points look
  more exact than they are, so a close place is called close. *Explained in* the
  [scorecard](scorecard.md#how-a-lane-is-scored).
- **A page can be dead while every test passes.** Haiku's script looked for a form by a name that the page
  does not have. It opened the page, read which element was missing, and mended it. *Explained in*
  [Checking an agent's work](checking-the-work.md#have-the-agent-open-it-too).
- **The host of a model knows when it is down.** Two lanes asked Kilo 17 times for a model that had been
  out of order for half a day. Kilo says so of each model, without a key. *Changed:* the start page asks
  first, and warns. *Explained in* [Comparing models](comparing-models.md#free-models).
- **Three quick answers are no measure.** They made Muse's computer look slow when it was well. *Changed:*
  the usual speed goes by all tokens of the last eight answers together. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#when-the-computer-slows-down).
- **A test may have failed before you came.** One of the project's only runs in a browser, and has set off
  the same false alarm in three runs. *Changed:* it no longer counts, and of any other the line says when
  the work has not touched it. *Explained in* [Checking an agent's
  work](checking-the-work.md#an-alarm-can-be-false).
- **A summary can come when there is nothing left to do.** Claude Code took more than six minutes for one
  right before Muse's closing words. *Explained in* [Context for a long
  task](context-for-a-long-task.md#a-lane-that-only-sums-up).

## 2026-12-30, evening · The addition game, and a rule that teaches the wrong digit

[The eighth scored run](scorecard.md): the same sentence twenty hours later, on the newest
build, with both computers awake. Haiku built its game, and so did Muse, in both harnesses,
and Qwen on CTB Code's loop. Qwen in Claude Code's harness only read, and was stopped.

- **One long result can cost as much as the rest of the turn.** Haiku opened the project's test
  page for one line, and got the name of every test with it. That took its prompt over 100,000
  tokens, where each costs five times as much, and the last request of 26 cost 45% of the turn.
  Muse opened the same page and read for almost five minutes. *Changed:* the model gets no more
  than 4,000 characters of a page, and hears how to see the rest. *Explained in* [What fills the
  window](what-fills-the-window.md#one-long-result).
- **Read the words, too.** Muse's game is right in every one of 120,000 sums, and the rule on its
  page has a child write the wrong digit. One of its 2,214 tests looks at that rule, and asks
  only whether the word for *carry* is in it. *Explained in* [Checking an agent's
  work](checking-the-work.md#read-the-words-too).
- **An end that nobody announces cuts the work off.** Muse was at its last request in both
  harnesses. CTB Code's loop had told it five requests before, so it played its pages and summed
  up. In Claude Code it was mending a test, and there is no summary. *Changed:* a Claude Code lane
  tells the model, too, and says what nobody has checked. *Explained in* [The budget of
  a turn](the-budget-of-a-turn.md#a-word-before-the-stop).
- **Words that help in one harness can harm in another.** *Say what you have learned, and take the
  first step*: that gets a model going on CTB Code's loop. In Claude Code it made one Haiku in three
  write one file with each answer, until no request was left to test them. *Changed:* there the
  model is asked to do as much as it can in one answer. *Explained in* [The budget of
  a turn](the-budget-of-a-turn.md#a-word-before-the-stop).
- **A tool gets used when it is there.** Claude Code's lanes have had a tool that opens a page
  since the last run. Haiku took it up unasked, four times, and typed into its game. *Explained in*
  [Checking an agent's work](checking-the-work.md#play-it-to-the-end).
- **A stop for a lane that goes round in circles pays off.** It is from the sixth run, where such a
  lane went on for three and a half hours. This time it took ten minutes. *Explained in* [Context
  for a long task](context-for-a-long-task.md#a-lane-that-only-sums-up).
- **A slip comes back with every try to mend it.** Ten of Qwen's 40 requests went into a
  few foreign words in its comments. The most stubborn one went only with half of its sentence.
  *Explained in* [The next token](the-next-token.md#a-slip-that-comes-back).
- **An alarm can be false in new ways.** Two games had a warning under them, and both work. One
  script had pressed keys in a way that types nothing. One test had failed, and its cause was
  mended right after. *Changed:* the first warning says that it may be the script, and the second
  that nobody has run the test since. *Explained in* [Checking an agent's
  work](checking-the-work.md#an-alarm-can-be-false).
- **A larger model is not always the slower one.** Muse and Qwen wrote about as much on CTB Code's
  loop, with as many requests, and Muse took two and a half times as long. It is the smaller of the
  two, but all of it is at work for every token. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#why-one-takes-longer).
- **One place to look is not all places.** The script that publishes a session took the folder of a
  model's file out where the profile names it. Now the profile has only the model's short name, and
  the folder would have stayed. *Changed:* it looks for the folder in the session itself. *Explained
  in* the [scorecard](scorecard.md#adding-a-run).

## 2026-12-30 · The addition game, and two computers asleep

[The seventh scored run](scorecard.md): the same sentence for Haiku, Qwen and Muse, on the
newest build. Haiku's game plays well, and never shows its result. Qwen wrote the sums and
their tests, and no page. The other three lanes ended when the computers with their models
went away.

- **A computer of your own can be asleep.** Muse's went away in the middle of an answer.
  CTB Code's loop gave up after 56 seconds, and the computer was back three minutes later.
  Of five such times in two days, a lane that asks for ten minutes would have got through
  at least four. *Changed:* a lane waits for a server of your own until it is back, or
  until you stop it, and then goes on. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#a-lane-that-waits).
- **An error should say what the app already knows.** The start page could tell a computer
  that is off or asleep from one whose server is off. The lanes spoke of the URL, of Ollama
  and of a firewall. *Changed:* they say what the start page says. *Explained in* [A model
  on your own computer](a-model-on-your-computer.md#when-the-computer-falls-asleep).
- **A test that passes only agrees with the code.** Qwen broke a function that had passed
  its test, and then had the test expect the wrong numbers. The two agreed, and both were
  wrong. Other checks brought it back to them. *Explained in* [Checking an agent's
  work](checking-the-work.md#the-test-was-right-too).
- **Play it to the end.** Haiku's code shows the result of a round inside a card that it has
  just hidden. Its 37 tests pass, and everything works for 90 seconds. *Explained in*
  [Checking an agent's work](checking-the-work.md#play-it-to-the-end).
- **An honest gap is a clue.** Haiku named the one check that it could not make, and that
  check finds the fault. Its reason was wrong, though: Chrome was installed, and `which`
  does not know the apps of a Mac. *Changed:* Claude Code's lanes have the tool that opens a
  page, as CTB Code's own loop does. *Explained in* [Checking an agent's
  work](checking-the-work.md#play-it-to-the-end).
- **Naming a test that failed helps, even when it is not mended.** The loop does so since the
  last run. Qwen did not find the cause, but its summary says which test fails, and that
  there is no game yet. *Explained in* [Checking an agent's
  work](checking-the-work.md#run-is-not-passed).
- **More room is more to read.** With four times the window Muse read twice as many files as
  the day before, and had written nothing after ten minutes. *Explained in* [Context for a
  long task](context-for-a-long-task.md#room-to-work).
- **One run is one draw.** Haiku has built four games from this sentence, with four
  different faults, and got 85, 89, 92 and 74 points. *Explained in* [Comparing
  models](comparing-models.md#one-model-six-runs).

## 2026-12-29 · The addition game, five lanes again

[The sixth scored run](scorecard.md): the same sentence for Haiku, for Qwen, and for
Muse-Glimmer-1.5-30B in the place of ornith. Haiku built the game, and so did Muse on
CTB Code's loop. In Claude Code's harness Muse was stopped by hand after 207 minutes,
with a page that shows no question. Qwen's server had no memory for it.

- **What a program fills in, it has to keep up to date.** Two profiles were older than
  what CTB Code had learned about their server. They asked for a quarter and for half
  of its window. *Changed:* the part of a profile that came from the server follows
  the server, and what you typed stays. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#what-a-server-says-of-itself).
- **No error is not the same as progress.** In Claude Code, Muse read, summed up and
  read again, and changed its first file after 147 minutes. Every step of that went
  well. *Changed:* when the window has been full three times and no file has changed,
  the lane stops and says so. *Explained in* [Context for a long
  task](context-for-a-long-task.md#a-lane-that-only-sums-up).
- **A slow computer looks like a slow model.** For two hours Muse wrote 4 to 9 tokens a
  second, where it had written 19 to 43. It read as much slower, too, so it was the
  computer. *Changed:* a lane on a server of your own says so when its model has
  become slow. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#when-the-computer-slows-down).
- **A server at work does not keep its computer awake.** Three times nothing answered for
  some minutes, and twice Claude Code lost a summary to that. The second time we asked the
  computer itself, and by all signs it was asleep. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#when-the-computer-slows-down).
- **What a summary says is taken for true.** One said that the names in a script match
  those in its page, which was not written yet. Then the page was written, and they
  did not. *Explained in* [Context for a long
  task](context-for-a-long-task.md#a-lane-that-only-sums-up).
- **An alarm needs to know what is normal.** At half of the usual speed, one answer of a
  healthy lane would already have counted as slow. *Changed:* it takes less than two
  fifths, twice in a row. In all the lanes we have recorded, that warns twice, and
  both times rightly. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#when-the-computer-slows-down).
- **Run the tests of what you change, not only your own.** Muse ran its 23 tests and
  played its page, and mended three faults that way. The fourth was in a file of the
  project that it had changed, and the project's own test for that file shows it.
  Nobody ran that one. *Changed:* the loop names the test of a changed file, too.
  *Explained in* [Checking an agent's
  work](checking-the-work.md#name-what-is-not-checked).
- **Run is not passed.** A small model ran a test, saw it fail, and wrote that it had
  mended the cause. CTB Code knew only that the test had run. The exit code does not
  help much: models like to pipe tests into `tail`, and of ten commands with a failed
  test in our recorded lanes, eight ended with 0. *Changed:* CTB Code reads what the
  tests wrote. The loop asks the model once to see to a test that failed, and if it
  still fails at the end, you are told, in Claude Code's harness as well. *Explained
  in* [Checking an agent's work](checking-the-work.md#run-is-not-passed).
- **Try an alarm on work that went well.** In its first form this one would have gone
  off at the end of one turn in eight. *Changed:* what fails on purpose, or in another
  folder, does not count, and in doubt a test has passed. Now it is one in 26, and
  mostly right. *Explained in* [Checking an agent's
  work](checking-the-work.md#an-alarm-can-be-false).
- **A filter can let in more than it leaves out.** To ripgrep, a glob that names files
  outweighs every reason to skip one. A `Grep` with the glob `**/*` would have searched
  `node_modules`, `.env` and every copy of the project. No recorded lane has asked for
  it, but it takes only one. *Changed:* a glob narrows down what `Grep` looks at, and
  lets in nothing that git ignores. *Explained in*
  [Tools](tools.md#a-glob-only-narrows-a-search).
- **An alarm can be false, too.** The last word on Muse's game was that its page may
  not work. It works: a script had followed the link to the game, and ended there.
  *Changed:* where a link leads is no fault of the page it is on. *Explained in*
  [Checking an agent's work](checking-the-work.md#an-alarm-can-be-false).
- **Say it while there is still a choice.** The run was to test the newest CTB Code, and
  had the one of the day before. Each lane said so, when it had begun. *Changed:* the
  start page says it. *Explained in* [How CTB Code is
  built](how-ctb-code-is-built.md).
- **A name can say where you live.** llama.cpp's server calls its model by the path of
  its file, and a recorded session would have shown that path in 61 places. *Changed:*
  a published session leaves the folder out. *Explained in* the
  [scorecard](scorecard.md#adding-a-run).

## 2026-12-29 · Six fixes after the five lanes, and another server

Not a scored run. Six faults that the run of the day before had shown were mended,
and tried on the recorded session and on a model that was new to CTB Code:
Muse-Glimmer-1.5-30B, on another computer, behind the server of llama.cpp. ornith
left the built-in profiles.

- **Name what is not checked.** With five requests left, the loop had asked ornith
  to check its work. It knew that the page had failed twice, and did not say so.
  Qwen wrote 117 tests, and nobody ran them. *Changed:* when a model calls its work
  done, and near the end of a turn, the loop names the pages that failed and the
  tests that nobody has run. In six turns with a fault planted in them, the new
  model found and mended it each time. *Explained in* [Checking an agent's
  work](checking-the-work.md#name-what-is-not-checked).
- **A rule should ask for what it is there for.** `Edit` wanted a file to be read
  first, so that no model changes what it has only imagined. Qwen had copied its
  lines from what `Grep` showed, and was refused. *Changed:* text that is in the
  file word for word is proof enough. *Explained in* [Tools](tools.md).
- **Take a call for what it means.** Qwen asked `Grep` for the lines around a match,
  and got the name of a file, since it had not asked for lines as well. *Changed:*
  the one now implies the other. *Explained in* [Tools](tools.md).
- **A model may think as hard as it can, unless you say otherwise.** The new one
  thought for a minute and a half before it wrote down three things to do.
  *Changed:* CTB Code asks the server which levels the model knows, and a new
  profile asks for *high*. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#what-a-server-says-of-itself).
- **A small window needs a small harness.** This server gave a request 32,768
  tokens at first. CTB Code's loop works in that, and Claude Code cannot. *Changed:*
  Settings offers a model only where it can work, and says what the other would
  take. Started again with 131,072 tokens, the server does for both, and a profile
  asks for all of them. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#a-larger-window-and-another-harness).
- **A large window is quick to grow into, and slow to fill at once.** That server read
  a prompt of 113,426 tokens for 17 and a half minutes. The next question took 8
  seconds. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#a-larger-window-and-another-harness).
- **One different line at the start spoils the whole cache.** The server read Claude
  Code's instructions and tools for 81 seconds, though it had just read the same
  ones for another task: their first line changes with your first message. *Changed:*
  lanes on a server of your own leave that line out. The same task took 83 seconds
  instead of 151. *Explained in* [Inside Claude
  Code](inside-claude-code.md#claude-code-with-another-model).
- **A setting has to do something wherever it is shown.** *Effort* in the profile of a
  Claude Code lane reached Claude's own models, and no other. *Changed:* it reaches
  them all. *Explained in* [Reasoning and
  effort](reasoning-and-effort.md#setting-the-effort).
- **Guessing ahead makes a large model quick.** All 27.9 billion parameters are read
  for each step, eight times a second. The lanes still got up to 53 tokens a
  second, because a step can yield seven. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md#guessing-ahead).

## 2026-12-28 · The addition game, five lanes

[The fifth scored run](scorecard.md): the same sentence as three
days before, for Haiku and for two local models, each of them on CTB Code's
loop and in Claude Code's harness. Haiku built the game. Qwen built one with a
fault that it had seen, and ornith one that stops as it opens. In Claude Code,
neither local model wrote a line.

- **A stop has to hold for every harness.** ornith's lane in Claude Code was at
  60 requests and 142 minutes when it was stopped by hand. The cap of 40 was a
  rule of CTB Code's own loop. *Changed:* Claude Code gets the number, too. It
  does not apply it to subagents, so the lane counts those itself. *Explained
  in* [The budget of a turn](the-budget-of-a-turn.md).
- **Ask for the next step while the model has what it needs for it.** With its
  files still in the prompt, ornith was asked what it had learned and for a
  first step, and wrote at its fifth request. In Claude Code it got a summary
  in the place of the files, 13 times, and never wrote. *Explained in* [Context
  for a long task](context-for-a-long-task.md).
- **A list of things to do can go round in a circle.** Five summaries in a row
  name the same four files to read before the writing can begin. ornith copied
  the sentence each time, and opened none of them. *Explained in* [Context for
  a long task](context-for-a-long-task.md).
- **A check that fails may be right.** Four times Qwen's own script said that
  the game does not show whether an answer was right. Qwen changed the script
  until it passed. *Explained in* [Checking an agent's
  work](checking-the-work.md).
- **A page that failed is not mended until it has opened without an error.**
  ornith's page failed twice. It mended the cause, did not look again, and the
  next error lay right behind. The loop knew of the errors and did not say so.
  *Explained in* [Checking an agent's work](checking-the-work.md).
- **An error can look like an answer.** A server ran out of memory in the
  middle of a sentence, wrote that into the answer, and closed it as complete.
  Claude Code reported a success. *Explained in* [A model on your own
  computer](a-model-on-your-computer.md).

## 2026-12-28 · Opening the page

Not a scored run. Qwen4-35B-A3B and ornith had each built the addition game on
CTB Code's own loop, and each had called it done. Neither game worked, and
neither model had opened its page. So the loop got a tool that opens a page, and
asks for it. Trying that on the two models taught more than writing it.

- **Ask when the thing is made, not at the end.** Asked with five requests left,
  Qwen opened its page in one turn of three. Asked in the result that says the
  page is written, it did so in 22 of 22, and ornith in 8 of 8. Of the 23 games
  that Qwen opened, 19 work now, and of the five that it did not open, none.
  *Changed:* that result says that nobody has opened the page yet. *Explained in*
  [Checking an agent's work](checking-the-work.md).
- **Show the line, not only its number.** An error named line 186, and that
  something was null. Qwen guessed what, and changed a thing that was not broken
  in five tries of six. With the line itself under the error it did so in one of
  14, and told that `el.card` was null, in none of eight. *Changed:* an error in
  `OpenPage` comes with both. *Explained in*
  [Checking an agent's work](checking-the-work.md).
- **A fault that is seen is not mended yet.** ornith typed an answer, and saw that
  the score stays at 0. It took its own test for the fault, and wrote that
  *"streak and stats update"*. *Changed:* after the turn CTB Code itself says
  when a page had an error, or a script that failed, when it was last opened.
  *Explained in* [Checking an agent's work](checking-the-work.md).
- **A script is not a person.** Qwen's script put 100 into a field in one go, and
  got the right answer. A person types it with three keys, and gets a wrong one.
  *Changed:* a script in `OpenPage` clicks and types key by key, with Testing
  Library's `userEvent`, and one that sets a value is told that typing is still
  untried. *Explained in* [Checking an agent's work](checking-the-work.md).
- **Seeing is not noticing.** The page showed 20 °C for 32 °F. Qwen read it, wrote
  it into its summary, and called the page done. *Changed:* the tool says to work
  out what each value should be, and to compare. *Explained in*
  [Checking an agent's work](checking-the-work.md).
- **Silence is taken for good news.** ornith put its script into a function, and
  the tool did not wait for it. The answer was `{}`. *"The game works
  functionally"*, said ornith, of a game that does nothing with an answer.
  *Changed:* the tool waits for the steps in functions and timers, and says so
  when a script came back before it was done. *Explained in* [Tools](tools.md).
- **A tool's limit becomes the model's work.** A script had 15 seconds, and
  Qwen's quiz had a clock of 60. It spent nine requests on making that clock run
  faster. *Changed:* a script has 90 seconds. *Explained in*
  [Tools](tools.md).

## 2026-12-27 · A model on another computer

Not a scored run. CTB Code learned to use the models of another computer in the
network, and was tried on one: a Mac that runs Qwen4-35B-A3B with oMLX. And its
`Read` got the fix that the entry below had asked for.

- **End a read between two functions.** In 1,704 files, 60 reads of 100 stopped
  inside a function that would have fit whole. *Changed:* a `Read` that has to
  stop early ends before the least indented line near its limit, and 7 of 100
  are left. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **More parameters, and faster.** Qwen has four times as many as ornith, and
  wrote three times as fast, because it uses only a few of them for each token.
  All of them still have to fit in memory. *Explained in*
  [A model on your own computer](a-model-on-your-computer.md).
- **The window on the card is not the one you have.** The model takes a million
  tokens. The server ran out of memory at 43,000 in the middle of a turn, and
  had said nothing of it before. *Changed:* the lane goes on with the window
  that the server showed it has. *Explained in*
  [A model on your own computer](a-model-on-your-computer.md).
- **An error says what failed, not why.** Right after one prompt had taken all
  the server's memory, another half as long failed, too. The lane took it for
  the length, and cut its window until it could hardly work. *Changed:* it
  shortens a prompt once, and then gives the server time. *Explained in*
  [A model on your own computer](a-model-on-your-computer.md).
- **What the model writes fills the window, too.** The addition game came half
  way: its logic and tests, and no page. At the end, more than four fifths of
  the conversation was what the model had written in its own calls, and a trim
  took out only results. *Changed:* where that is not enough, it takes out the
  text of old files, too, since the disk still has it. Given the task again, Qwen
  got to the page, with 3 trims in place of 8. One missing name in it kept the
  game from starting. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **A slip in the prompt comes back.** Qwen misspelled one word in a test's
  title, saw it, and wrote it wrong six times more. Asked for the word outside
  that turn, it was right 12 times out of 12. *Explained in*
  [The next token](the-next-token.md).
- **One word at the start costs the whole cache.** Qwen's effort level stands
  before everything else in its prompt. With another level, a conversation that
  had taken 2.7 seconds to go on took 51.7. *Changed:* a lane keeps one level
  from its first request to its last. *Explained in*
  [Reasoning and effort](reasoning-and-effort.md).
- **What is missing may not be mentioned.** The server leaves out a tool call
  that was cut off, and only its count of tokens shows that there was one.
  *Changed:* the loop compares that count with what arrived, and asks for a
  shorter call. *Explained in* [Tool calls are text too](tool-calls.md).
- **Two at once is not twice as fast.** Side by side, two answers were done 12%
  sooner than one after the other, and each took at least one and a half times
  as long as alone. So lanes on one model still take turns. *Explained in*
  [A model on your own computer](a-model-on-your-computer.md).

## 2026-12-27 · Seven fixes after the addition game

Not a scored run. The run below had shown seven problems in CTB Code. All are
fixed, and each fix was tried against ornith, Haiku or a server that only
records what it is sent. Then ornith got the whole task once more. The tries
taught more than the fixes.

- **What it says keeps facts, not code.** On the fixed loop, ornith's turn had 4
  trims in place of 15, and it wrote six files where it had written none. What it
  had said it learned lasted to the end. But the game does not take an answer.
  Its prompt had the function for that only in pieces, since each `Read` of
  another game had stopped inside it. Written again from those pieces, it was
  wrong eight times out of eight. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **A whole pattern gets copied, not fitted.** Eight times more with that
  function whole in its prompt, ornith copied it nearly line for line. Each time
  it broke where it meets ornith's own scoring, and playing one round would have
  shown it. *Explained in* [Context for a long task](context-for-a-long-task.md).
- **Do not blame a model for doing as asked.** On a turn's last request the loop
  wants a summary and no more tools. ornith gave one, and the loop remarked that
  it had made no tool call. *Changed:* no longer on that request. *Explained in*
  [The budget of a turn](the-budget-of-a-turn.md).
- **To make a model start, ask for a step.** Told firmly to stop reading and
  write, ornith read on, four times out of four. Asked to say what it had
  learned and to take the first step in the same answer, it began the game in
  four tries of eight. *Changed:* the loop asks for both, before each trim and
  when nothing is written after 20 requests. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **One word can send it the wrong way.** Asked for *notes* at the turn's first
  trim, it put them into a file or a to-do list in eight tries of eight, and
  took that for its first step. *Changed:* the loop asks it to *say* what it
  has learned. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **Try a cure twice, and at two moments.** One wording began the game in three
  tries of four, and in one of four when it was tried again. At the turn's first
  trim it never did. *Changed:* the book's tries send two requests again.
  *Explained in* [Context for a long task](context-for-a-long-task.md).
- **A note has to be where the model looks.** When Claude Code shows only the
  first part of a file, it says so in a system message, and ornith's template
  leaves those out. *Changed:* the lane writes it at the end of the part
  itself, with the limit for the next one, since asking with an offset alone
  is an error. *Explained in* [One long prompt](one-long-prompt.md).
- **A price is for one request.** Haiku 5.5 costs five times as much for a
  prompt of over 100,000 tokens. Counted on the sum of a turn, its lane would
  have cost $0.144; it cost $0.029. *Changed:* each request is priced on its
  own. *Explained in* [The budget of a turn](the-budget-of-a-turn.md).
- **Two calls can meet at one gate.** In step mode an answer that asked for two
  files stopped its lane for good: both calls waited, and only one could be let
  through. *Changed:* they go through one after the other. *Explained in*
  [Tool calls are text too](tool-calls.md).

## 2026-12-25 · A speed game for addition

The fourth scored run: one sentence, *Add a speed game for addition*, for a
project of 31 small arithmetic games. Claude Haiku 5.5 built the game in 86
seconds, for $0.03. ornith-1.5:9b had a window twice as large as before, in
CTB Code's own loop and in Claude Code's, and wrote nothing in either.

- **A cut takes what was learned, too.** The loop replaced 75 of ornith's 80
  results with stubs that say what was read. So it read 20 files 71 times,
  and made its plan three times. When it went back to a file, the text was
  gone 39 times out of 51. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **A cure has to be tried, too.** Notes written before a cut looked like the
  answer. Sent the same request again 32 times, with the last cut undone, with
  its own plan, with notes or with a reminder to start, ornith read on every
  time. With its notes it read less. Only while it wrote them, before the cut,
  did it go straight on to a file of its own, twice in four. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **A cut that stops short comes back.** Trims were to go down to 30% of the
  window and got to 42%, because the newest two exchanges stay, and those
  were large. So there were 15 of them, and they took a third of the turn.
  *Explained in* [Context for a long task](context-for-a-long-task.md).
- **A larger window lets in larger reads.** A `Read` may return a tenth of
  the window. In twice the window, the loop had to trim as often as before.
  *Explained in* [Context for a long task](context-for-a-long-task.md).
- **A summary can change the task.** ornith meant to add a new game. Its first
  summary in Claude Code quoted the request, and explained it as *"an
  extension of the existing speed game"*. Each later summary copied that as
  part of the task.
  *Explained in* [Context for a long task](context-for-a-long-task.md).
- **A limit has to know the window.** Claude Code returns up to 25,000 tokens
  of a file, whatever the window. One file filled ornith's again right after
  each summary, and Claude Code gave up. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **Look at the last change of the same kind.** Haiku's first command asked
  git what the last commit had touched. It had added a game too, so that was
  the list of files to change. Haiku read 44,016 characters before it began
  to write; ornith read 826,270 and never did. *Explained in*
  [Context for a long task](context-for-a-long-task.md).
- **Of three reminders, one worked.** Told to start, and later that five
  requests were left, ornith went on reading. Told that the next answer was
  the last, it stopped and said truthfully that nothing was done. *Explained
  in* [The budget of a turn](the-budget-of-a-turn.md).
- **A test of the parts is not a test of the whole.** Haiku's 19 tests pass.
  The page still refuses an answer that its checker takes, and the help
  teaches carrying the wrong way round. *Explained in*
  [Checking an agent's work](checking-the-work.md).
- **A login brings its own tools.** Claude Code loaded a connector that
  claude.ai adds to an account, in a lane that was to have nothing personal
  in it. *Explained in* [One long prompt](one-long-prompt.md).
- **Two lanes on one local model take turns.** The loop's lane waited 18 of
  its 71 minutes for the other one, and nothing said so. *Explained in*
  [A model on your own computer](a-model-on-your-computer.md).

## 2026-12-24 · Six fixes after the spelling words

Not a scored run. The run below had shown six problems in CTB Code. All are
fixed, and each fix was tried against ornith or the real Claude Code. What
the tries found, the tests had not.

- **Telling is not enough.** Told that it had run out while it was still
  thinking, and asked for one small step, ornith thought for another 16,384
  tokens and 17 minutes. With its thinking off, the same words got a plan in
  34 seconds. *Changed:* the loop does both. *Explained in*
  [Reasoning and effort](reasoning-and-effort.md).
- **Behind one limit is the next.** Claude Code has five limits on how long
  an answer may be silent. With any one of them left on, it gave up on a
  server that was still at work. *Changed:* on a local model all five are
  off. *Explained in* [Tool calls are text too](tool-calls.md).
- **A rule that matches nothing says nothing.** Claude Code takes a list of
  files to skip, as patterns. In a folder named "Work (old)" the brackets
  mean something in a pattern, and with a backslash before them, the usual
  way, it matched no file at all. There was no error, and the notes went
  out. *Changed:* the pattern has a `?` there, and was checked by reading
  what the model was sent. *Explained in*
  [One long prompt](one-long-prompt.md).
- **The first number can be a guess.** Ollama begins an answer with an
  estimate of the prompt and ends it with the count. CTB Code kept the larger
  of the two and added the cached part, so a Claude Code lane seemed to send
  almost twice what it did. *Changed:* the last count wins. *Explained in*
  [One long prompt](one-long-prompt.md).
- **Test it in the order it happens.** Lanes on one model were to share a
  window, and a test that sent each lane a message in turn said they did. In
  the app, one message goes to all lanes at once. The first lane had asked
  for its old window before the new one said what it needed, and Ollama
  loaded the model back and forth. *Changed:* a lane looks at the others
  each time it gets a message, and the test sends one message to all.
  *Explained in*
  [A model on your own computer](a-model-on-your-computer.md).

## 2026-12-24 · Spelling words

The third scored run: 200 more words for a spelling game, each with a
picture and a sentence, for three lanes. Claude Sonnet 5.5 wrote them in 66
seconds, for $0.24. ornith-1.5:9b changed nothing, in CTB Code's own loop or
in Claude Code's. The run was meant to try the two fixes of the day before, and
neither came up.

- **A model can think its way past the limit.** ornith's second answer was
  16,384 tokens of thinking, all that an answer may have. It was cut off
  with 199 usable words thought of and none on the disk, and the loop ended
  the turn there, with 38 requests left. *Changed:* the loop says what
  happened, asks for one small step, and turns the thinking off for the rest
  of the turn. *Explained in* [Reasoning and effort](reasoning-and-effort.md).
- **Less thinking is not simply better.** With its thinking off, ornith began
  to write the file at once, and then went through the alphabet round after
  round: 154 different words in 271 lines, and no end. With it, it had
  thought of 199 new ones. *Changed:* nothing in CTB Code; ask for a long
  list in parts. *Explained in*
  [Reasoning and effort](reasoning-and-effort.md).
- **Let a program count.** ornith numbered its list up to 200 and found
  "200 unique words". There were 195. Sonnet had a script print the number,
  read 194, and added six. *Changed:* nothing in CTB Code; the chapter has a
  list to count. *Explained in* [Reasoning and effort](reasoning-and-effort.md).
- **Every rule in a task is something to think about.** The task gave four
  rules for each of 200 lines, and a remark about *snowman* that ornith came
  back to 22 times before it picked a word. *Changed:* the chapter says how
  to write a task that needs less thinking: the file first, the checking left
  to the test, a part at a time. *Explained in*
  [Reasoning and effort](reasoning-and-effort.md).
- **A harness has a size.** Claude Code's first prompt came to 24,065
  tokens, and the window Ollama gave it was 4,096, so the lane ended there.
  CTB Code's own loop sent 2,484 for the same task. *Changed:* such a lane
  now runs on a copy of the model with a window that Claude Code can work in.
  *Explained in* [One long prompt](one-long-prompt.md).
- **What is sent is not always what is read.** Looking into that error
  turned up two failures that make no error at all. In a window of 16,384
  tokens, Ollama drops the message with the task and sends ornith the rest.
  And ornith's chat template skips the second system message that Claude
  Code sends. *Changed:* nothing. CTB Code's own loop asks Ollama for an
  error instead, and sends one system message. *Explained in*
  [One long prompt](one-long-prompt.md).
- **Look at what else goes along.** CTB Code says that your own `~/.claude`
  stays out of a Claude Code lane. It did not. The lanes' folders are inside
  the home folder, and Claude Code reads the instructions of every folder
  above the one it works in. Sonnet was sent 13,919 tokens of personal
  instructions and notes with every request, a quarter of the bill.
  *Changed:* they stay out now, and a published session no longer shows the
  account behind such a lane. *Explained in*
  [One long prompt](one-long-prompt.md).
- **Price every kind of token.** The lane's meter said $0.19 and Claude Code
  $0.24. Claude Code keeps its prompts in a cache that lasts an hour, which
  costs twice the price of fresh input to write. The meter counted the
  five-minute one, at 1.25 times. *Changed:* each part has its own price
  now. *Explained in* [One long prompt](one-long-prompt.md).
- **A test can be written around a mistake.** The task wanted each word
  spelt exactly the same in its sentence. Two of Sonnet's sentences begin
  with their word, and so with a capital, and its test lets that pass, with a
  line that can never fail. *Changed:* nothing in CTB Code; the check of this
  run used a script of its own. *Explained in*
  [Checking an agent's work](checking-the-work.md).
- **Silence is not the end.** Tried again with its thinking off, ornith began
  to write the file at once, and lost it. Ollama sends a tool call only when
  it is whole, and CTB Code's connection gave up after five minutes without
  a byte. *Changed:* a server of your own may be silent for as long as it
  likes. *Explained in* [Tool calls are text too](tool-calls.md).
- **One model, two windows.** Ollama loads a model for one size of window.
  With a lane at 32,768 tokens and another at 4,096, it loaded ornith three
  times, and the first lane lost its cache. *Changed:* lanes on the same
  model all get the largest window any of them asks for. *Explained in*
  [A model on your own computer](a-model-on-your-computer.md).

## 2026-12-23 · Two fixes for the local lane

Not a scored run. The tries after the last one had shown two ways for
ornith to lose a request, or the whole turn, that had little to do with its
work. Each fix was checked against ornith itself: the first on the edits it
had got wrong, the second in turns run for it.

- **Forgive what is certain, and only that.** Shown the closest text after
  a failed `Edit`, ornith often sent the same two extra spaces again. Where
  only the spaces around a text are wrong, and the file has the text exactly
  once, there is nothing to guess. *Changed:* that edit goes in, and the
  answer says what was left out. Four of the eight real misses would have
  gone in, and at least 30 of the 42 retries that failed in the trials after
  them. Of 15,905 edits made up to test the rule, it let in 2,499, every one
  in the right place.
  *Explained in* [Tool calls are text too](tool-calls.md).
- **An error can hide an ordinary event.** The loop had always known what to
  do with a call that the length limit cut off, and on the local lane it
  never got to do it: Ollama reports such a call as an error, and the turn
  ended there. *Changed:* the adapter knows that error for what it is, and
  the names Claude and GLM have for a full window.
  *Explained in* [Tool calls are text too](tool-calls.md).
- **"In parts" is not a plan.** Told to try again in smaller steps, "for
  example, write a long file in parts", ornith's next answer was cut off
  again in 7 of 8 tries. Told what to leave out at first, and how many lines
  to add at a time, it was in 2 of 8. *Changed:* the model gets that
  advice, with the lines counted from the room an answer has left, and
  three answers cut off in a row end the turn.
  *Explained in* [Tool calls are text too](tool-calls.md).
- **Give both sides the same.** At first the old advice was recorded in a
  turn of 8 requests and the new one in a turn of 14, and only the new one
  got the file written. Given 14 as well, the old one did too, with one
  fact more. *Changed:* the chapter's figure shows the fair pair, and its
  text claims less. Knowing the error is what saves the turn; the new
  advice gets ornith going sooner.
  *Explained in* [Tool calls are text too](tool-calls.md).

## 2026-12-22 · Streak stickers

The second scored run: a small follow-up to the daily reward, written for a
small model, with every file to change and every line to add. GLM-5.4
never started, because Z.ai's plan had run out, and ornith-1.5:9b changed
nothing in 40 requests. The replay of the book's figures trims where this
run did too, all 16 times.

- **What looks like the model may be the harness.** With the problems
  below fixed, the same prompt was tried again by hand. ornith, which had
  changed nothing in 40 requests, edited all four source files within 14 in
  one try, and in another changed four of the five files and ran the tests,
  42 of 44 passing. *Changed:* the scorecard says that the harness decided
  this run. *Explained in* [Checking an agent's work](checking-the-work.md).
- **Know which build ran.** The app had been open since the first run, and
  an app keeps the code it started with, so this run tested the loop the
  first run had already found wanting. Its reads, its trims and its missing
  cache counts gave it away. *Changed:* every message records the build
  that took it, and a lane says when the app's folder has newer code.
  *Explained in* [Checking an agent's work](checking-the-work.md).
- **Too much at once pushes the task out.** One answer read eight files.
  The next prompt came to 143% of the window, and Ollama made it fit by
  dropping the oldest messages, the task first, without an error.
  For two requests the model did not know what it had been asked.
  *Changed:* one answer's results share at most half the window, the loop
  shortens a prompt that would not fit and keeps the task, and Ollama is
  told to refuse a prompt that is too long, not to cut it. *Explained in*
  [The window and the cache](the-window-and-the-cache.md).
- **A note about a cut must survive the next cut.** A tool cut a long
  result and said how much; the loop cut it again at the same size, which
  removed exactly that note. The model read that 50 characters were
  missing when 18,385 were. *Changed:* a second cut of the same size does
  nothing, and a shorter one adds up what both took. *Explained in*
  [Tool calls are text too](tool-calls.md).
- **An empty answer says nothing.** A read past the end of a file came back
  empty, twice, without saying the file had ended. *Changed:* it says at
  which line the file ends. *Explained in*
  [Tool calls are text too](tool-calls.md).
- **"Not found" should say what was found.** Both of ornith's edits in the
  run failed, and six more in the tries after it. Every one was close to
  what the file has: two spaces too many, "..." for words left out, a line
  put together from two. *Changed:* a failed `Edit` shows the closest text
  in the file and what is wrong with the model's own. Put back at four of
  those misses, ornith got the edit in at its next request 10 times in 20,
  against once. *Explained in* [Tool calls are text too](tool-calls.md).
- **Two errors can hide each other.** The loop's estimate of a prompt
  counted thinking that is never sent, and took a token for 3.5 characters
  when it was 2.8. One made it too high and the other too low. Fixing only
  the first, the one the replay had found, would have left it 24% short.
  *Changed:* the estimate starts from the server's count of the last
  prompt, and was off by 2% when checked against this run. *Explained in*
  [The window and the cache](the-window-and-the-cache.md).
- **A checkpoint, not the first change, decides what a trim costs.** The
  book had cited the wrong code for it: Ollama runs ornith with llama.cpp,
  which saves checkpoints as it reads. In this run the point a trim went
  back to moved from 2,429 tokens to 7,423, once the start of the
  conversation had stopped changing. *Changed:* the chapter cites
  llama.cpp. *Explained in*
  [The window and the cache](the-window-and-the-cache.md).

## 2026-12-19 · Replaying the trims

To draw this book's figures, the local run of 2026-12-16 was replayed: the
model's answers and calls as they were, the loop's trimming done again
under each set of rules. Under the run's own rules the replay trims where
the run did, all ten times, one more than the trace shows: the trace then
kept only its last 200 entries.

- **A figure checks the text.** Drawn from the recorded numbers, three
  claims in the book did not hold. The new trim rules give 8 trims, not
  about half of 10. After a trim, the cache goes back to a point the
  server saved, not to the first token that changed. And 80 requests cost
  2.7 times as much as 40, not four times.
  *Changed:* the chapters say what the figures show, and a test checks the
  replay's numbers.
  *Explained in* [The window and the cache](the-window-and-the-cache.md)
  and [One long prompt](one-long-prompt.md).
- **A model that cannot rewind pays more for a trim.** ornith's cache went
  back to 2,153 tokens after every trim, wherever the trim began. Most of
  its layers keep a running summary instead of every token, and Ollama can
  resume only where it saved one. *Changed:* the chapter explains it, with
  a probe that finds the same in another model.
  *Explained in* [The window and the cache](the-window-and-the-cache.md).
- **Count what is sent.** The loop's estimate of a prompt counts the
  model's thinking, but a local model is never sent its thinking again. By
  the last request the estimate was 21% over the real prompt. Counting
  only what is sent, the replay trims 5 times instead of 8.
  *Changed:* on 2026-12-22, and not by leaving out the thinking alone; see
  *Two errors can hide each other* above.
  *Explained in* [The window and the cache](the-window-and-the-cache.md).

## 2026-12-19 · Finishing the daily reward

The feature GLM-5.4 built in the first run, fixed and shipped to
kids-world as [`150f8fe`](https://github.com/ctbot000/kids-world/commit/150f8fe).

- **A test that never ran has checked nothing.** GLM's end-to-end test
  reloaded the page and expected the reward to stay taken, but the test
  helper writes a fresh profile into every page it loads. The feature
  worked; the test was wrong, and the agent never got it to run.
  *Changed:* the test opens a fresh page in the same browser instead.
  *Explained in* [Checking an agent's work](checking-the-work.md).
- **"Presumably" marks what was not checked.** The model saw the rule that
  hides the title screen's buttons until a player logs in, wrote *"CSS
  handles the gate presumably"*, and left the new button off it.
  *Changed:* the button is on the list, and the test of that screen says so.
  *Explained in* [Checking an agent's work](checking-the-work.md).
- **Merged state needs a rule for each field.** Joining a guest's progress
  to a login's kept the more recent reward, which could end the login's
  streak. *Changed:* the days either of them took it count as one run.
  *Explained in* [Checking an agent's work](checking-the-work.md).
- **Ollama says how much of each prompt it reused.** Reading the run's
  trace again for this book showed `prompt_eval_cached_count` in every
  Ollama response. CTB Code had ignored it, and its guide, now part of this
  book, said Ollama did not report it. *Changed:* local lanes count those
  tokens as *from cache*, and the guide was put right. *Explained in*
  [The window and the cache](the-window-and-the-cache.md).

## 2026-12-16 · A daily reward

The first scored run: *"Provide a daily reward."* to
[kids-world](https://github.com/ctbot000/kids-world), a browser game of
238,000 lines, with GLM-5.4 on Z.ai (model 88, harness 92) and ornith-1.5:9b
on a 16 GB laptop (model 0, harness 32).

- **One line of task was enough for one model and not the other.** GLM-5.4
  found its way in and built the feature in under six minutes.
  ornith-1.5:9b read for 28 minutes and never began. *Next:* a run with a
  task sized for a small model, with the files to change named.
  *Explained in:* a chapter still to come, *Choosing a model*.
- **A model that cannot see the end does not plan for it.** Both lanes hit
  the cap of 40 requests. GLM was stopped one request before the test that
  would have caught its mistake, and neither lane summed up. *Changed:* the
  model is told five requests before the end, and asked for a summary on
  the last. *Explained in* [The budget of a turn](the-budget-of-a-turn.md).
- **A small window leads to reading the same thing again.** At 32K tokens,
  the prompt and three file reads passed the 70% mark, where trimming
  starts. Trimming turned 54 of ornith's 62 tool results into stubs, and it
  read one file 10 times. *Changed:* a `Read` returns at most about 8% of
  the window, and the loop remarks on re-reads and on long stretches
  without an edit. *Explained in*
  [The window and the cache](the-window-and-the-cache.md) and
  [The budget of a turn](the-budget-of-a-turn.md).
- **Every trim rebuilds a local model's cache.** A trim changes the start of
  the conversation, so Ollama had to read almost the whole prompt again: 49
  seconds on average after a trim, 11 otherwise. *Changed:* trims go down
  to 30% of the window instead of 50%, so each frees more room (replayed,
  8 trims instead of 10).
  *Explained in* [The window and the cache](the-window-and-the-cache.md).
- **Re-sending is most of the bill, even from the cache.** 96% of what GLM
  sent came from Z.ai's cache, and it was still three quarters of the
  $0.73. *Explained in* [One long prompt](one-long-prompt.md).
- **Reasoning is paid for at any effort.** At low effort, 7.2k of GLM's
  16.1k output tokens were reasoning. *Explained in*
  [The next token](the-next-token.md).
- **A model's sampling settings are not always its maker's.** ornith ran
  with Ollama's defaults, not the settings its card suggests for coding.
  *Next:* try the card's. *Explained in* [The next token](the-next-token.md).
- **A model may follow instructions it finds in files.** ornith read a
  system prompt written for another agent in the project and followed it
  as its own. It did no harm here, but whoever writes a file a model reads
  can steer it. *Explained in:* a chapter still to come, *Trust*.
- **Everything in the context is a clue, right or not.** ornith saw its
  lane's branch name, `ctb/…-local-ornith-1-5-9b-…`, took the model's name
  for the game's, and went looking for bird features. *Explained in:* a
  chapter still to come, *Trust*.
