# Checking an agent's work

An agent's last answer says what it did. That answer is written by the same
model that did the work, so it is the one account you cannot check the work
against. The [scorecard](../docs/10-scorecard.md) takes nothing from it.
After each run, each lane's diff is read and the tests are run, the
project's and the lane's own, and only then is anything scored.

This chapter follows one piece of work from start to finish: the daily
reward GLM-5.4 built for [kids-world](https://github.com/ctbot000/kids-world)
in the first scored run, and what it took to ship it.

## What the agent built

GLM-5.4 had one line to go on, *"Provide a daily reward."* In under six
minutes it found where the game keeps a player's coins, wrote a plan, and
built the feature the way the game builds others. It added a shared module
for the reward's rules, kept the reward with the player's profile so that
it travels between devices, put a 🎁 button on the title screen, and added a
*What's new* entry, seven unit tests and an end-to-end test. It added 341
lines across ten files.

All 1,434 unit tests passed, its own among them, and so did the game's
other 150 end-to-end tests. It looked done.

## What checking found

**Its end-to-end test failed as written.** After reloading the page, the
test expected the reward to stay taken. But the test helper writes a fresh
profile into every page it loads, reloads included, so after the reload
the reward was waiting again. The agent never ran this test: the turn hit
its cap first ([The budget of a turn](the-budget-of-a-turn.md)). The
feature was fine and the test was wrong. A test encodes what its writer
believes, here about how the test helper behaves, and a test that has never
run has checked nothing.

**A guest could still see the button.** On a server where nobody plays
without logging in, the title screen hides its buttons until you do. It
does this with a list of button ids in the stylesheet, and the new button
was not on it. The model had looked at that rule. Its reasoning said *"CSS
handles the gate presumably"*, and it moved on. Adding the button to the
end-to-end test of the gated title screen made that test fail. Words like
*presumably*, *should* or *I assume* in an agent's reasoning mark the
places it decided not to check. They are the first places to look.

```widget hedge-finder
Every hedge in a lane's reasoning over the run, each in its place. The
one about the gate is at request 28.
```

## What finishing found

Finishing the work on 2026-12-19 turned up one more problem, which no test
had covered. A player who plays as a guest and then logs in has their
guest progress joined to their login's. For the reward, the agent's rule
kept whichever of the two had taken it most recently; its plan at request
13 already said *"the later day of the two"*. So a login on a
six-day streak whose player took today's reward as a guest lost the
streak: the guest's day 1 was the more recent. The fix counts the days
either of them took the reward, as one run.

```widget streak-merge
Pick the days a login and a guest took the reward, and compare the two
rules. The preset is the case that was found.
```

This is a common shape of bug, in agents' code and people's: state kept in
two places and merged later needs a rule for every field, and each rule
has to be thought through on its own. When a guest's progress joins a
login's, the coins are added together. The streak needed a rule of its
own, and *keep the more recent one* was the wrong rule.

## What it took

| | |
|---|---|
| The agent's work | 5 min 39 s, $0.73, +341 lines |
| The fixes | the test's reload replaced with a fresh page in the same browser; the button added to the gated title's list, and to its test; the streak counted across a guest and a login, with a test; the *What's new* entry dated for the day it shipped |
| The check before shipping | all 1,587 tests of the game, run by its pre-push hook |
| Shipped | kids-world [`150f8fe`](https://github.com/ctbot000/kids-world/commit/150f8fe) |

Most of the feature was right the first time. The parts that were wrong
were the parts the agent had not checked: a test it never ran, a rule it
presumed, and a case no one had written down.

## Check what ran

A run tests a model and a harness together, so it matters which harness.
The second scored run was meant to show what the first run's four changes
to CTB Code were worth, and it could not: the app had been open since the
first run, and an app keeps the code it started with. The run gave it away.
A `Read` came back at 17,250 characters, where the changed loop stops near
9,000; the session had no trace file; and the meters counted none of
Ollama's cache.

It should not take detective work. Now every message records the commit
CTB Code was built from, and when the app's folder has newer code than the
app runs, the lane says so before the turn begins
([build.ts](../src/main/build.ts)).

How much of a poor result is the model, and how much the harness? The same
model on another harness can tell. After that run's problems were fixed, its
prompt was tried again by hand, twice, with ornith on the changed loop. In
the run it had changed nothing in 40 requests. Now it had edited all four
source files within 14 requests the first time; the second time it changed
four of the five files, wrote the test and ran it, with two of 44 tests
failing at the end. It still forgot a file and still thought in circles, so
not everything was the harness. But a score for a model is always a score
for the pair ([the scorecard](../docs/10-scorecard.md) has both tries).

A task can be checked too, by doing it. Following that run's prompt by hand
took 34 lines in its five files, and found one trap the prompt did not
mention: the game keeps a sticker only if its key is letters and hyphens,
so a key like `daily-3` vanishes when a profile is saved. Only a test the
prompt did not list catches it.

## Read the test it wrote

An agent often writes the test for its own work, so the test holds what the
agent believes, mistakes and all. In the third scored run, the task was to
write 200 words for a spelling game. Each had to be in its sentence once,
*"spelt exactly the same"*, and a test had to check it. Claude Sonnet 5.5
wrote both. In two of its sentences the word comes first, as in *"Electricity
makes the lights glow."*, so it has a capital letter, which the word does
not.

The test passed, because it was written to let that through. It looks for
the word in either kind of letters, and then has a line for the spelling:

```js
assert.ok(found[0] === word || found[0].toLowerCase() === word);
```

What was found is the word, in some mix of large and small letters. Made
small, it is always the word, so this line can never fail. The game does not
mind the capital, so nothing broke. But the rule that the task gave was not
the rule that was checked, and all nine tests were green.

So check the task's rules yourself, with a few lines of your own that have
not seen the agent's. For that run they found the two capitals in seconds.
And to see whether a test can fail, break the thing it is about and run it.

## The whole, not the parts

In the fourth scored run Claude Haiku 5.5 built a game for adding against the
clock, with 19 tests. They all pass. Three things were wrong all the same,
and no test of its kind could have told:

- **Two halves that do not meet.** The function that reads an answer leaves
  out spaces, so `1 044` counts as 1044, and a test says so. The field on the
  page takes digits and commas only, so the browser turns the same answer
  away before the function sees it. Each half is fine by itself.
- **A sentence that teaches the wrong thing.** The help works through 47 + 36
  and says, in Korean, *"7 + 6 = 13: carry the 3 to the tens, and write the 1
  in the ones."* It is the other way round. To a test, that is a piece of
  text like any other.
- **A moment nobody looked at.** Each round begins by showing 0 seconds left,
  for a quarter of a second, until the clock first ticks.

Tests of the parts are quick to write, and an agent writes many of them. What
they leave out is the way from one part to the next, and everything a person
reads. Haiku had said so itself: it had not opened the page. So open it, and
do what its user will do. Type what a child would type, and read every line
that a child will read.

## How to check

1. **Read the whole diff**, not the summary. CTB Code's **Compare
   changes** shows every lane's.
2. **Run the project's tests**, all of them, then the agent's own. Its own
   tests tell you what it believed; a failing one may be the test's fault,
   and a passing one may be too kind.
3. **Search the reasoning** for *presumably*, *should*, *probably* and
   *I assume*. Check each one.
4. **Try the feature where it is used**, under each way the program can be
   set up: logged in and not, on a touch screen, in another language. Read
   what it says, too.
5. **Look for state that is merged** or copied, and check the rule for each
   field.
6. **Check what ran**: which build of the harness, and whether the task can
   be done as it was asked.

## Try it

- Open a finished lane's **Changes** tab and read the diff before its last
  answer. Then read the answer. What does it leave out?
- In the transcript, open the model's reasoning before the calls that
  touched the files in its diff, and look for *presumably* and its kin.
- Rest the pointer on a message you sent, to see when it went out and
  which build of CTB Code took it.
