# Lessons from the runs

What CTB Code's runs have taught so far, newest first. Each lesson says
what happened, what changed because of it, and which chapter explains it.
Each run's own record, with its scores and its published session, is on
the [scorecard](../docs/10-scorecard.md).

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
  *Changed:* not yet; the estimate still counts thinking.
  *Explained in* [The window and the cache](the-window-and-the-cache.md).

## 2026-12-19 · Finishing the daily reward

The feature GLM-5.4 built in the first run, fixed and shipped to
kids-world as [`150f8fe`](https://github.com/ctbot000/kids-world/commit/150f8fe).

- **A test that never ran has checked nothing.** GLM's end-to-end test
  reloaded the page and expected the reward to stay taken, but the test
  helper writes a fresh profile into every page it loads. The feature
  worked; the test was wrong, and the agent never ran it.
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
  Ollama response. CTB Code had ignored it, and the guide said Ollama did
  not report it. *Changed:* local lanes count those tokens as *from cache*,
  and the guide says so. *Explained in*
  [The window and the cache](the-window-and-the-cache.md).

## 2026-12-16 · A daily reward

The first scored run: *"Provide a daily reward."* to
[kids-world](https://github.com/ctbot000/kids-world), a browser game of
238,000 lines, with GLM-5.4 on Z.ai (model 4, harness 4) and ornith-1.5:9b
on a 16 GB laptop (model 1, harness 2).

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
  to 30% of the window instead of 50%, so there are about half as many.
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
