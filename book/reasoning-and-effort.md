# Reasoning and effort

A reasoning model writes to itself before it writes to you. It goes over the
question, tries things and corrects itself, and only then answers. That text
is its **thinking**. It can turn a wrong answer into a right one, and it can
eat the whole answer.

The third scored run on the [scorecard](scorecard.md) had both.
The task was to write 200 new words for a spelling game, each with a picture
and a sentence. Claude Sonnet 5.5 did it, and 2,189 of the 8,251 tokens it
wrote were thinking. ornith-1.5:9b spent one answer of 16,384 tokens and 17
minutes on thinking alone. That was all an answer may have, so it was cut
off, and nothing it had thought of reached the disk.

## Thinking is writing

There is no separate engine for thinking. The model writes it one token at a
time, like any other text ([The next token](the-next-token.md)). What marks it
is a pair of tags. ornith's chat template opens every answer with `<think>`,
and the model closes it with `</think>` when it is ready to answer. To turn
thinking off, the template writes both tags itself, with nothing between
them. The model finds its thinking already over, and answers.

So thinking takes what all writing takes:

- **Time.** ornith wrote its 16,384 tokens at 16 a second.
- **Money.** Thinking is billed as output, the dearest kind of token.
- **Room.** It counts against the limit on one answer. What it uses up is
  not left for the answer itself.

And it does not last. CTB Code does not send a local model its earlier
thinking again, so whatever ornith worked out and did not write into a file
or an answer is gone at the next request
([Context for a long task](context-for-a-long-task.md) shows what that did to
one turn).

```widget thinking-share
What each lane of the scored runs wrote, and what came of it. A large share
of thinking is not a fault in itself: GLM's built a feature.
```

## What it buys

Every token goes through the same layers of the model, 32 of them in ornith,
whether the question is easy or hard. A question that needs more steps than
that has two ways out: guess, or write the steps down, where the next token
can read them. That has been
[shown for arithmetic](https://arxiv.org/abs/2201.11903), where models did
better on word problems once they wrote out the steps, and
[proved in general](https://arxiv.org/abs/2402.12875): there are problems a
model of fixed depth can solve only by writing steps.

You can see it on a laptop. We asked ornith 24 short questions, each once
with thinking off and once with it on:

| | Right, thinking off | Right, thinking on | Tokens, off | Tokens, on |
|---|---|---|---|---|
| 8 capital cities | 7 | 8 | 27 | 443 |
| 8 multiplications | 5 | 8 | 49 | 1,332 |
| 8 lists of words to count | 1 | 7 | 24 | 2,019 |

A capital is something the model knows or does not. Thinking about it mostly
costs time. A product is a calculation, and without steps the model guesses
well but not always: 37,696 for 512 × 73, which is 37,376. Counting is the
worst. A model reads a list all at once and has no finger to move along it.
Without thinking, ornith took 17 words for 18 and 52 for 72.

```widget think-or-not
The 24 questions with both answers. Pick one to read what it thought.
```

One of the lists shows something else. ornith numbered its 46 words
correctly, ended its thinking with *"So there are 46 words."*, and then
answered 50. The answer is written after the thinking, not computed from it.
Usually it follows. Nothing makes it.

## Where 16,384 tokens went

Back to the run. ornith read the three files it had been told to read and
began to think about 200 words. After some 2,800 tokens it noticed: *"This is
getting long."* It wrote 13,600 more.

```widget thinking-stretches
The answer that ran out, stretch by stretch. Pick one to read it, and move
the limit to see what a shorter answer would have changed.
```

It wrote the list three times: once in groups, once line by line, and once
more to check the sentences. The finished file is 4,827 tokens long, so
there was room for it, three times over. But a file is only written by a
tool call, and a call comes after the thinking. Twice it said it would write
the file now, and went on thinking.

Almost half of the thinking was checking: is any word there twice, is each
one in its sentence once, are there 200? These are questions for a program.
In its head, the model could only go through the list again, and be wrong
again.

```widget hand-count
ornith's own groups of words. Count one, then see what ornith made of it.
```

Sonnet had the same problem and did not solve it by thinking. It wrote its
words into a file, all in one go, with a script that printed how many there
were. It had meant to write 200. The script said 194. It added six.

## Would less have been better?

We gave ornith the task again, on the same loop, with its thinking off. It
read two files and said: *"Now I'll create the spelling-words.js file with
the 40 original words plus 200 new ones."* It began the call at once, in the
second answer, the one that had gone to thinking before.

That call ran to the same limit, 16,384 tokens, and was cut off too. What was
in it is lost, because Ollama passes a call on only when it is whole. So we
had ornith write the file once more where we could read along. It copied the
40 old words, then picked new ones by the alphabet: from *axe* to *zip*, from
*ace* to *zeal*, from *acid* to *zoo*. After a few rounds it only repeated
itself:

> anchor, butter, cherry, dream, earth, guitar, heart, island, jungle, maple,
> plum, silver, violet, waffle, xylophone, yellow, zebra, anchor, butter,
> cherry, dream, earth, guitar, heart, island, jungle, maple, plum, silver …

Its last new word came on line 186. When we stopped it, at line 271, it had
154 different words, and nothing pointed to an end. The model writes the next
line from the lines before it, and those say: another round.

So less thinking was not simply better. With it, ornith sorted its words into
groups first, came to 199 usable new ones, and then checked them without end.
Without it, ornith began at once, came to 114 new ones, and then repeated
them without end. What it lacked both times was a smaller piece to do first.

The loop asks for that when a call is cut off. It told ornith to write the
file without its long parts, and to add those a piece at a time. The next
answer began: *"I'll write the file in parts. First the 40 original words."*
There our time for the try ran out.

## When the thinking runs out

In the run, the loop took an answer that was all thinking for the end of the
turn. It should have done what it does for a call that is cut off: say what
happened, and ask for something smaller.

Is saying it enough? We sent ornith the request from the run again, with a
few sentences added: your last answer was cut off while you were still
thinking, nothing of it was kept, take the first small step now. With its
thinking on, it thought for another 16,384 tokens and 17 minutes, and was cut
off again. With its thinking off, it answered in 34 seconds, with a plan of the
work. In a second try it went straight to a long call, and our script, not
CTB Code, hung up on it after five minutes. These are three tries and no
measurement, but the first one is too dear to repeat.

So the loop now does both. It leaves the lost answer out, tells the model
what happened, and turns the thinking off for the rest of the turn
([askForOneStep](../src/main/agent/loop.ts#private%20askForOneStep)). To see
that work without waiting 17 minutes, we allowed ornith only 700 tokens an
answer, and asked for a list of 40 animals with five rules. The first answer
was all thinking. The second began: *"I'll write the file in parts, then
verify with a script."* Seven seconds after the first had been cut off, the
beginning of the file was on the disk.

Not every model can be told. GLM-5.4 always thinks, and Claude decides for
itself, so there the words have to do. If three answers in a row are cut off
before they did anything, the loop stops, as it does for calls.

## Setting the effort

How much a model thinks can be set, but the settings differ:

| Model | What you can set |
|---|---|
| Claude Sonnet 5.5 | `effort`, from `low` to `max`. The model decides for each request whether to think and for how long; effort moves that up or down. |
| GLM-5.4 | A reasoning effort. Its thinking cannot be switched off. |
| ornith-1.5:9b, in Ollama | `think`: on or off. |
| Qwen4-35B-A3B, in oMLX | A level: `off`, `low`, `high` or `xhigh`. |
| Muse-Glimmer-1.5-30B, in llama.cpp | A level: `low`, `medium`, `high` or `xhigh`. It thinks at `xhigh` when nobody says otherwise. |

For Claude, effort is a direction and not a budget: at a low setting the
model still thinks about a hard problem, only less
([Anthropic's guide](https://platform.claude.com/docs/en/build-with-claude/effort)).
For coding tasks that are spelled out, Anthropic suggests starting Sonnet 5.5
at `medium`, which is what it ran at here. More is not always better. It
costs more, takes longer, and leaves less room for the answer.

In CTB Code, a profile for Claude, GLM or a model on a server of your own has
an *Effort* setting. A model in Ollama has none: when it can think, CTB Code
turns its thinking on
([ollama.ts](../src/main/providers/ollama.ts#think:%20request.think)), and
off again only when it has used up a whole answer.

Changing the level in the middle of a conversation can be dear. How does a model
know its level? The template writes it into the prompt, and Qwen's writes it at
the very start, before the instructions. Another level is another first line, so
nothing after it can come from the cache
([The window and the cache](the-window-and-the-cache.md)). We sent Qwen a
conversation of 15,500 tokens on another Mac:

| The same conversation | Time |
|---|---|
| For the first time | 44.8 s |
| Again, with one more message | 2.7 s |
| Again, at another level | 51.7 s |
| Again, back at the first level | 1.6 s |

Muse-Glimmer's template writes the level after the instructions and the tools. So
those stay in the cache, and all that was said since has to be read again.

So on a server of your own, a lane keeps the level of its profile from the first
request to the last
([reasoning_effort](../src/main/providers/openai.ts#reasoning_effort:%20this.effort)).
When the server knows the level `high`, a profile that Settings makes asks for it.
[A model on your own computer](a-model-on-your-computer.md#what-a-server-says-of-itself)
has the trial behind that. The level holds in Claude Code's harness, too, which
asks a model that it does not know for `high` when nobody names one.

## Writing a task that needs less of it

Part of what happened to ornith was in the task. It gave four rules for each
of 200 lines, and a careful model checks 800 things. It also explained that
*snowman* does not count as *snow*. ornith wrote *snowman* 22 times, working
out what it was being told, before it picked its first word.

- **Say what to do first.** "Write the file, then run the test" gets
  something onto the disk early. A file with mistakes in it can be fixed. A
  thought that was cut off cannot.
- **Leave the checking to a program,** and say so: "do not check the list
  yourself, the test will".
- **Ask for a part at a time.** Fifty words, then fifty more. No answer has
  to hold it all.
- **Leave out the asides.** Every remark is something to think about.

## Try it

- In a lane, open the *Thinking* above an answer. Find the place where the
  model knew what to do, and see how much comes after it.
- What a Claude lane shows there is a summary. Sonnet's four came to some
  2,300 characters, for 2,189 tokens of thinking.
- In Settings, copy a Claude or GLM profile, change its *Effort*, and give
  both the same task. Compare time, cost and result.
- With Ollama and a model that can think, ask a counting question twice:
  `ollama run <model> --think=false`, and then without the option.
