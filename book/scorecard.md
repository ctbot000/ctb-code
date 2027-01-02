# Scorecard

[Comparing models](comparing-models.md) says what to look at in a race;
this chapter keeps the results. In each run below, every lane got the same
task from the same commit. A lane is a **model** in a **harness**, and a poor
run can be the fault of either. So each of the two gets points of its own.
Together they make the lane's **score**, and the scores make the ranking.
Newest run first; each run links to its session, published read-only, as CTB
Code showed it.

## Who is ahead

```widget ranking
The lanes by their score, out of 100. Choose a run, or several together. Then open a lane
to see what it lost points for.
```

One task came back in six runs, word for word: *Add a speed game for addition.* So there a
model in its harness can be followed over several races. All numbers but the races are averages.

| Place | Model | Harness | Races | Left something to use | Model's points | Harness's points | Score |
|---|---|---|---|---|---|---|---|
| 1 | Haiku 5.5 | Claude Code | 7 | 6 times | 73.7 | 81.1 | 76.2 |
| 2 | Muse-Glimmer-1.5-30B | CTB Code's loop | 4 | 3 times | 58.3 | 78.5 | 65.0 |
| 3 | Muse-Glimmer-1.5-30B | Claude Code | 3 | twice | 59.7 | 60.0 | 59.8 |
| 4 | Qwen4-35B-A3B | CTB Code's loop | 3 | twice | 38.0 | 86.7 | 54.2 |
| 5 | ornith-1.5:9b | CTB Code's loop | 2 | never | 4.0 | 76.0 | 28.0 |
| 6 | Qwen4-35B-A3B | Claude Code | 3 | never | 0.0 | 17.3 | 5.8 |
| 7 | ornith-1.5:9b | Claude Code | 2 | never | 0.0 | 10.0 | 3.3 |

- **Claude Haiku 5.5 won five of the six runs.** On 2 January 2027 both lanes of
  Muse-Glimmer-1.5-30B came in ahead of it.
- **CTB Code's loop is ahead of Claude Code's harness, on a model of your own.** Nine times the
  same model ran in both, in the same run. All nine times the loop got more points, and its lane
  the better score. Claude's own models have run in Claude Code's harness alone.
- **An average of a few races is easily moved.** On 30 December Muse's computer was asleep, and its
  lane on CTB Code's loop scored 10.7. Without that day its average would be 83.1 in place of 65.0.
- Sonnet 5.5 and GLM-5.4 had one race each, with other tasks, and scored 92.0 and 89.3. One race is
  too few for a place. The figure has them last, under *All 9 runs*.

### How sure is a place?

Points look exact. These are not, for two reasons.

**Somebody else would judge some of the faults differently.** So CTB Code works out what happens
if half of them stay as they are, and the others are judged one step milder or one step harsher
([staysAhead](../src/renderer/src/book/logic/ranking.ts#export%20function%20staysAhead)). In the
run of 2 January 2027, Muse on CTB Code's loop then stays ahead of Muse in Claude Code's harness
in 60 of 100 cases. That is almost a draw. The second stays ahead of Haiku in 93. Where a place is
close, the figure says so.

**The same lane does not do the same twice** ([The next
token](the-next-token.md#why-the-same-task-gives-different-runs)). Haiku's six games scored from
80.0 to 94.7. So a place in one run says who did better that day. To say who is better takes
several.

How much the work weighs matters less. It counts twice here. If it counted once, or three times,
the order would be the same in all nine runs.

## How a lane is scored

Nothing is taken from a lane's own account of its work. After the run, its
diff is read and the tests are run, the project's and the lane's own. Then
what it built is used, from start to end.

**Model and harness begin at 100 points each, and every fault takes some.** How
many follows from two questions: what does it do, and how often? One step
worse is twice the points, and so is one step more often.

| In the model's work | seldom | often | mostly |
|---|---|---|---|
| Something **looks wrong**, or reads wrong | 1 | 2 | 4 |
| It **misleads**, or gets in the way | 2 | 4 | 8 |
| **A part fails**, or is missing | 4 | 8 | 16 |
| **A main part fails**, or is missing | 8 | 16 | 32 |
| There is **nothing to use** | | | 64 |
| There is **nothing written** | | | 100 |

*Seldom* is less than one time in ten, *often* is up to half of the time, and
*mostly* is more. What counts are all the sums, hints, rounds or readers that
could meet the fault. One game has a wrong word in 55 of 100 solutions. That
*looks wrong, mostly*, and takes 4. For what is missing, count those who would
miss it. And behind a page that does not open, nobody meets what else is wrong.
There only what lies outside still counts: the lists, the tests, the summary.

| By the harness's doing | | | | |
|---|---|---|---|---|
| It cost **time or money**, as a share of the turn's | up to a tenth: 2 | up to a quarter: 4 | up to a half: 8 | more: 16 |
| It said **an untrue word**, or nothing where it should have | beside the work: 2 | about the work: 4 | hiding a failure: 8 | |
| It kept **the result** from being better | something small: 4 | something that counts: 8 | a part of it: 16 | perhaps all of it: 32 |
| It most likely **decided the outcome** | | | | 64 |
| It **broke the run** | | | | 100 |

**The score** is out of 100, too. The model's points count twice in it, and the
harness's once, since the work is what you keep. Where a model never got to
show anything, it has a "–" in place of points, and that counts as none. A
lane has no place when its harness could do nothing about how it ended, such
as when a host is down.

**Ties** go to the better work, then to the shorter time, then to the lower cost
([ranked](../src/renderer/src/book/logic/ranking.ts#export%20function%20ranked)).
Apart from that, time and cost do not count. They stand in the table of each
run, since it is for you to say what two minutes are worth, or four cents.

Every fault is in [scores.ts](../src/renderer/src/book/logic/scores.ts), with
its kind and its words. Each lane's section has the points, too.

Until 2 January 2027 the two scores were grades from 1 to 5, and too coarse for
a ranking. Of the 24 lanes that had both, eight had a 4 and a 4, three of them in
one run. So all lanes were scored again, from what their sections say. The
order of the grades still holds: for a model, a 1 has become 0, a 2 is 8 to 16,
a 3 is 39 to 76, and a 4 is 77 to 94.

## Results

| Date (KST) | Task | Place | Lane | Model | Harness | Score |
|---|---|---|---|---|---|---|
| 2027-01-02 | Speed game for addition | 1 | Own server · Muse-Glimmer-1.5-30B | 90 | 96 | 92.0 |
| 2027-01-02 | Speed game for addition | 2 | Claude Code harness · Muse-Glimmer-1.5-30B | 91 | 92 | 91.3 |
| 2027-01-02 | Speed game for addition | 3 | Claude Code / Haiku 5.5 | 83 | 92 | 86.0 |
| 2027-01-02 | Speed game for addition | – | Nemotron 3.5 Super VL · Kilo | – | – | – |
| 2027-01-02 | Speed game for addition | – | Claude Code harness · Nemotron 3.5 Super VL · Kilo | – | – | – |
| 2026-12-30, evening | Speed game for addition | 1 | Claude Code / Haiku 5.5 | 93 | 92 | 92.7 |
| 2026-12-30, evening | Speed game for addition | 2 | Own server · Muse-Glimmer-1.5-30B | 77 | 98 | 84.0 |
| 2026-12-30, evening | Speed game for addition | 3 | Claude Code harness · Muse-Glimmer-1.5-30B | 76 | 76 | 76.0 |
| 2026-12-30, evening | Speed game for addition | 4 | Own server · Qwen4-35B-A3B | 59 | 92 | 70.0 |
| 2026-12-30, evening | Speed game for addition | 5 | Claude Code harness · Qwen4-35B-A3B | – | 28 | 9.3 |
| 2026-12-30 | Speed game for addition | 1 | Claude Code / Haiku 5.5 | 74 | 92 | 80.0 |
| 2026-12-30 | Speed game for addition | 2 | Own server · Qwen4-35B-A3B | 16 | 96 | 42.7 |
| 2026-12-30 | Speed game for addition | 3 | Own server · Muse-Glimmer-1.5-30B | – | 32 | 10.7 |
| 2026-12-30 | Speed game for addition | 4 | Claude Code harness · Qwen4-35B-A3B | – | 24 | 8.0 |
| 2026-12-30 | Speed game for addition | – | Claude Code harness · Muse-Glimmer-1.5-30B | – | – | – |
| 2026-12-29 | Speed game for addition | 1 | Claude Code / Haiku 5.5 | 92 | 100 | 94.7 |
| 2026-12-29 | Speed game for addition | 2 | Own server · Muse-Glimmer-1.5-30B | 66 | 88 | 73.3 |
| 2026-12-29 | Speed game for addition | 3 | Claude Code harness · Muse-Glimmer-1.5-30B | 12 | 12 | 12.0 |
| 2026-12-29 | Speed game for addition | – | Own server · Qwen4-35B-A3B | – | – | – |
| 2026-12-29 | Speed game for addition | – | Claude Code harness · Qwen4-35B-A3B | – | – | – |
| 2026-12-28 | Speed game for addition | 1 | Claude Code / Haiku 5.5 | 89 | 100 | 92.7 |
| 2026-12-28 | Speed game for addition | 2 | Own server · Qwen4-35B-A3B | 39 | 72 | 50.0 |
| 2026-12-28 | Speed game for addition | 3 | Local · ornith-1.5:9b | 8 | 92 | 36.0 |
| 2026-12-28 | Speed game for addition | 4 | Claude Code harness · local ornith-1.5 | 0 | 20 | 6.7 |
| 2026-12-28 | Speed game for addition | 5 | Claude Code harness · Qwen4-35B-A3B | – | 0 | 0.0 |
| 2026-12-25 | Speed game for addition | 1 | Claude Code / Haiku 5.5 | 85 | 92 | 87.3 |
| 2026-12-25 | Speed game for addition | 2 | Local · ornith-1.5:9b | 0 | 60 | 20.0 |
| 2026-12-25 | Speed game for addition | 3 | Claude Code / Haiku 5.5, first try | – | 0 | 0.0 |
| 2026-12-25 | Speed game for addition | 4 | Claude Code harness · local ornith-1.5 | 0 | 0 | 0.0 |
| 2026-12-24 | Spelling words | 1 | Claude Code · Sonnet 5.5 | 94 | 88 | 92.0 |
| 2026-12-24 | Spelling words | 2 | Local · ornith-1.5:9b | 0 | 36 | 12.0 |
| 2026-12-24 | Spelling words | 3 | Claude Code harness · local ornith-1.5 | – | 0 | 0.0 |
| 2026-12-22 | Streak stickers | 1 | Local · ornith-1.5:9b | 0 | 22 | 7.3 |
| 2026-12-22 | Streak stickers | – | GLM-5.4 · Z.ai | – | – | – |
| 2026-12-16 | A daily reward | 1 | GLM-5.4 · Z.ai | 88 | 92 | 89.3 |
| 2026-12-16 | A daily reward | 2 | Local · ornith-1.5:9b | 0 | 32 | 10.7 |

## The models

What each model is, by its maker's account, and how the runs here used it.
Sizes, windows and benchmark scores are the makers' own figures.

| | Claude Haiku 5.5 | Claude Sonnet 5.5 | GLM-5.4 | ornith-1.5:9b | Qwen4-35B-A3B | Muse-Glimmer-1.5-30B |
|---|---|---|---|---|---|---|
| Maker | Anthropic | Anthropic | Zhipu AI (Z.ai) | Ornith Team | Qwen Team (Alibaba) | Meta |
| Released | 2026-10-07 | 2026-09-28 | not stated | 2026-08-19 | 2026-12-03 | December 2026 |
| Parameters | not published | not published | not published | 8.95B, dense | 35B, of which 3B work on any one token; and 22B more, for tables of word groups and for drafting | 29.6B, dense, 1.8B of them for looking at images |
| Where it runs | Anthropic's API, Amazon Bedrock, Google Cloud, Microsoft Foundry | the same | Z.ai's API | anywhere: open weights, MIT license | anywhere: open weights, Apache 2.0 license; Qwen Cloud | anywhere: open weights, Apache 2.0 license |
| Context window | 1M tokens | 1M tokens | 1M tokens | 256K tokens | 1M tokens | over 1M tokens |
| Output limit | 128K tokens | 128K tokens | 128K tokens | not stated | not stated | not stated |
| Input | text, images | text, images | text, images, video, files | text, images | text, images, video | text, images, video |
| Thinking | on by default, as much as the model sees fit | the same | always on | on by default | on by default, at four levels | at four levels, the highest by default |
| Price per 1M tokens | $0.10 in, $0.01 cached, $0.50 out; writing to the cache $0.125 (kept 5 minutes) or $0.20 (an hour); all of it five times as much when the prompt is over 100,000 tokens | $2 in, $0.10 cached, $10 out; writing to the cache $2.50 (kept 5 minutes) or $4 (an hour) | $1.40 in, $0.26 cached, $4.40 out | none | none for the weights | none for the weights |

How the runs here served them:

| | Claude Haiku 5.5 | Claude Sonnet 5.5 | GLM-5.4 | ornith-1.5:9b | Qwen4-35B-A3B | Muse-Glimmer-1.5-30B |
|---|---|---|---|---|---|---|
| Served by | Claude Code 2.1.358, on a Claude login | Claude Code 2.1.337, on a Claude login | Z.ai, OpenAI-compatible API | Ollama 0.40.22, with llama.cpp (b13085); since 2026-12-25, 0.40.25 (b13494) | oMLX 0.8.9 | llama.cpp's server (b13368) |
| On | Anthropic's servers | Anthropic's servers | Z.ai's servers | a MacBook Air: M5, 16 GB | another Mac in the network | one more Mac in the network |
| Quantization | not stated | not stated | not stated | 4-bit (Q4_K_M), 6.6 GB | about 4.8 bits (oQ4e), 35.2 GB | 4-bit (INT4 Q4_K), 15.7 GB |
| Context window | 400K tokens, by Claude Code's count | 400K tokens, by Claude Code's count | 1M tokens | 32K tokens (`num_ctx`); since 2026-12-25, 64K | 65K tokens; on 2026-12-28 the server's memory left 23K of them | 131K tokens; on 2026-12-29 the profiles asked for 33K (CTB Code's loop) and 66K (Claude Code) |
| Output per request | Claude Code's own limit | Claude Code's own limit | up to 32K tokens | up to 16K tokens | up to 16K tokens | up to 16K tokens; on 2026-12-29 up to 8K on CTB Code's loop |
| Reasoning effort | low | medium | low | no setting | none set | high; on 2026-12-29 none set, which means xhigh |
| Sampling | fixed: the API takes no settings for it | the same | Z.ai's defaults | Ollama's defaults | the server's own | the server's own |

**Claude Haiku 5.5.** Anthropic's smallest and cheapest, made for
"high-volume, latency-sensitive tasks such as classification, extraction, and
routing". It thinks as Sonnet 5.5 does, and its default `effort` is `medium`,
which is also where Anthropic suggests to start for coding with an agent. At
`low`, Anthropic says, it is more likely to stop early or to leave out a
check. The profile here asks for `low`. In six runs a quarter to a third of its
output tokens were thinking, and it ran its tests every time.

**Claude Sonnet 5.5.** Anthropic's middle size, and since Sonnet 5.6 came out
a "legacy" one. It decides for each request whether to think and for how
long, and `effort` moves that up or down. The API's default is `high`. For
well-specified coding tasks Anthropic suggests starting at `medium`, which is
what CTB Code's profile asks for. In the run of 2026-12-24, 2.2k of its 8.3k
output tokens were thinking.

**GLM-5.4.** Z.ai calls it the first model built on a Loop Transformer: 28
layers of the GLM-5 base model, at the 750B scale, run twice over, which Z.ai
says brings it level with models of 2 to 3 trillion parameters. It gives no
total or active parameter count. Its thinking cannot be switched off. Z.ai
suggests reasoning effort `max`; CTB Code's profile asks for `low`, to keep a
lane quick and cheap, and still 7.2k of its 16.1k output tokens in the run of
2026-12-16 were reasoning.

**ornith-1.5:9b.** The smallest Ornith-1.5 (Ollama also has 35B, 122B and
397B ones). Its card says Ornith-1.5 extends Ornith-1.0, which was built on
Qwen3.5 and Gemma 4 with further pre-training, mid-training and
post-training, and that it improves itself by reinforcement learning on tasks
it sets itself. Its GGUF metadata gives the Qwen3.5 layout: 32 layers, full
attention in every fourth and linear attention in the rest, with a 456M
vision encoder beside the 9B. The card reports 70.6 on SWE-bench Verified and
46.2 on Terminal-Bench 2.1, from the maker's own runs. Here it ran 4-bit, in
an eighth of its window (a quarter since 2026-12-25), on a 16 GB laptop, and
with Ollama's default sampling rather than the settings the card suggests for
coding (temperature 0.6, top_p 0.95, top_k 20).

**Qwen4-35B-A3B.** It has 40 layers. Of each four, three use linear attention
(Gated DeltaNet) and one sparse attention. A layer has 256 experts, and 9 of
them work on any one token. All of them have to be in memory, though: 23.5 GB,
as it was served here. It thinks by default, and its card suggests room for
262,144 tokens of thinking; a lane here had 16K for the whole answer. The card
gives it 61.8 on DeepSWE v1.1 and 21.2 on Terminal Bench 4.1.

**Muse-Glimmer-1.5-30B.** It has 52 layers. Of each four, three see only the last
2,048 tokens, and one sees the whole conversation. That makes a large window cheap
([A larger window, and another
harness](a-model-on-your-computer.md#a-larger-window-and-another-harness)). A second,
small model guesses ahead for it. Its card suggests *high* or *xhigh* for coding. It
gives the model 74.1 on DeepSWE v1.1 and 34.9 on Terminal-Bench 4.1, at *xhigh*. In
4 bits, as here, it expects some 2% less.

Sources, read on 2026-12-29: the [Muse-Glimmer-1.5-30B model
card](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B). Read on 2026-12-28:
the [Qwen4-35B-A3B model
card](https://huggingface.co/Qwen/Qwen4-35B-A3B). Read on 2026-12-25:
Anthropic's [Haiku 5.5
page](https://platform.claude.com/docs/en/models/haiku-5-5/overview) and its
guide to [prompting Haiku
5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-haiku-5-5).
Read on 2026-12-24: Anthropic's [Sonnet 5.5
page](https://platform.claude.com/docs/en/models/sonnet-5-5/overview) and its
pages on [effort](https://platform.claude.com/docs/en/build-with-claude/effort)
and [adaptive
thinking](https://platform.claude.com/docs/en/build-with-claude/thinking/adaptive).
Read on 2026-12-18: Z.ai's [GLM-5.4
overview](https://docs.z.ai/guides/llm/glm-5.4) and
[pricing](https://docs.z.ai/guides/overview/pricing); the [Ornith-1.5-9B model
card](https://huggingface.co/ornith-ai/Ornith-1.5-9B) and [Ollama's ornith-1.5
page](https://ollama.com/library/ornith-1.5); `ollama show ornith-1.5:9b` for
the layout.

## 2027-01-02 · A speed game for addition, and a host that was down

**In short:** The same sentence once more. Three of the five lanes built a whole game, and for the
first time a model on a computer of our own finished one in Claude Code's harness. That game is
even the most complete of the three. All three play well, and none of 360,000 sums is wrong. But in
all three a Korean word after a number is often the wrong one, though the project has a helper for
that in 22 of its files. And the round of Claude Haiku 5.5 has no end any more once you choose
another stage after it. The other two lanes were new, with a free model at Kilo. They never got an
answer: Kilo had been refusing that model since noon of the day before.

**See it** as CTB Code showed it: [the
session](https://ctbot000.github.io/ctb-code/sessions/2027-01-02-addition-speed-game/),
read-only.

**The task**, sent at 01:12 KST to five lanes, each a git worktree of
[math-game](https://github.com/ctbot000/math-game) at
[`d7ca67c`](https://github.com/ctbot000/math-game/commit/d7ca67c). Word for
word:

```text
Add a speed game for addition.
```

All lanes ran in *Bypass permissions*, on the build of commit
[`5bc9682`](https://github.com/ctbot000/ctb-code/commit/5bc9682), the newest at the
time. Lanes on the same model took turns, and their time counts from when they began.

| | Claude Code / Haiku 5.5 | Own server · Muse-Glimmer-1.5-30B | Claude Code harness · Muse-Glimmer-1.5-30B | Nemotron 3.5 Super VL · Kilo | Claude Code harness · Nemotron 3.5 Super VL · Kilo |
|---|---|---|---|---|---|
| Ended | finished | finished | finished | no answer in 6 tries | no answer in 11 tries |
| Requests | 20 | 31 | 25 | 0 | 0 |
| Tool calls | 31: 13 Bash, 12 Edit, 4 Write, 2 OpenPage | 50: 19 Read, 12 Edit, 6 Grep, 5 Write, 4 OpenPage, 3 Bash, 1 Glob | 39: 13 Bash, 11 Edit, 8 Read, 5 Write, 2 OpenPage | 0 | 0 |
| Changed | 5 files added, 5 edited, +748 lines | 5 files added, 5 edited, +962 lines | 5 files added, 5 edited, +1,206 lines | nothing | nothing |
| Tokens in | 1.15M, 93% of them from the cache | 1.91M, 91% from the cache | 1.73M, 95% from the cache, and its summary | – | – |
| Tokens out | 29.2k, 7.7k of them thinking | 28.1k | 26.7k, and its summary | – | – |
| Cost | $0.04 | free (runs on a computer of one's own) | free | – | – |
| Time | 1 min 58 s | 44 min 52 s | 37 min 55 s | 1 min 16 s | 3 min |
| Context at the end | 82k of 400k | 82k of 131k, after 1 trim | 21k of 131k, after 1 summary | – | – |

### Claude Code · Haiku 5.5: model 83, harness 92

It read *speed game* as *"a timed drill"*, since the project's `speed.html` is about how fast
somebody goes. Its own has six stages and a challenge of 90 seconds, and is in every place that
lists the others.

**It opened its page, and the page was dead.** All of its tests passed by then. But its script
looked for a form named `form`, and the page calls it `answer-form`. `OpenPage` named the line and
said *"Here el.form is null"*. Haiku mended that, and opened the page again.

**Checked afterwards:**

- Its 12 tests pass, and so do the project's: `js/progress.test.js`, and the test page in Chrome
  with 1061 of 1061. None of 100,000 sums that we had it make was wrong.
- Played in Chrome, at the size of a desktop and of a phone: right, wrong and empty answers,
  letters, the hint, skipping, every stage, a whole challenge with its result, another round, and
  what is left of it after a reload.
- **After the end, another stage begins a round that never ends.** A question comes, 0 seconds are
  left, and the points go on. There is no result any more ([Checking an agent's
  work](checking-the-work.md#play-it-to-the-end)).
- **The word after a number is often wrong**: *1를*, *8를*. That goes for 85 of 100 solutions with
  a carry, and for 82 of 100 with three numbers. Haiku had 을 everywhere at first, saw that *2을* is
  wrong, and put 를 everywhere ([Checking an agent's
  work](checking-the-work.md#reading-is-not-using)).
- **Small things.** For a sum that makes 10 the solution says *add the 0 that is left*, and
  *10 + 0 = 10*. The hint is the same for every sum of a stage. The challenge keeps no record.

**Model 83.** A whole game, tried out, in every place where one belongs, in two minutes and for four
cents. What is wrong is the round without an end (−8), the record that is not kept (−4), the words
after a number (−2), a hint that is always the same (−2) and the 0 that is left (−1). One line mends
the round, and a few mend the words.

**Harness 92.** With its last step Haiku's script began the challenge, read *90 seconds left*, and came
back. It could not have waited for the end, since a script may take 90 seconds at most. That end is
where the fault lies (−8).

### Own server · Muse-Glimmer-1.5-30B: model 90, harness 96

Six stages and a mixed one, a challenge of 60 seconds with a record, and a check that knows seven
kinds of mistakes. Four of its 31 tests failed at first, and each time it was the test that expected
something wrong. The project's `progress.test.js` found the game in the wrong place in its list, and
Muse put it right. It opened its page twice, then the home page and the test page, and ended by
itself.

**Checked afterwards:**

- Its 31 tests pass, and so do the project's, with 1080 of 1080 on the test page. None of 120,000
  sums was wrong.
- Played in Chrome, like the others, from start to end. Another stage after the end begins a new
  round.
- **The hint for a carry gives the answer away**, with a slip in it: *"8 + 7 = 10 + 5 이예요"*. There
  is no such word as 이예요.
- **The rule beside it is not quite right.** *"When it goes over 10, there is a carry"* stands beside
  5 + 5, too, which only makes 10.
- **Small things.** The stage for carries takes no number under 5, so 9 + 2 never comes. In the
  README the game is in the table, and not in the list of files.

**Model 90.** A whole game that plays to the end. What has to be mended are sentences: the hint that
gives the answer away (−4), its 이예요 (−2), and the rule beside it (−2). That the stage for carries
leaves sums out (−1), and the README's list the game (−1), is small.

**Harness 96.** Of its 45 minutes Muse spent 23 on reading. Four of them came after a trim: from where
old results are taken out, the server has to read the rest anew (−2, [The window and the
cache](the-window-and-the-cache.md#what-a-trim-costs)). And in the transcript stood that the computer had
become slow. It had not (−2, [A model on your own
computer](a-model-on-your-computer.md#when-the-computer-slows-down)).

### Claude Code harness · Muse-Glimmer-1.5-30B: model 91, harness 92

Seven stages and a mixed one, a challenge of 90 seconds with a record, and a tip for each of six
mistakes. It draws the sum in columns, with a small 1 where something is carried. The README has a
section on it. Eleven of its 43 tests failed at first, and again the tests were at fault.

**Checked afterwards:**

- Its 44 tests pass, and so do the project's, with 1093 of 1093 on the test page. None of 140,000 sums
  was wrong.
- Played in Chrome, like the others, from start to end. Another stage after the end begins a new round.
- **The word after a number is often wrong**, the other way round than in Haiku's: *"7 + 5 = 12 →
  2을 쓰고"*. That goes for 36 to 78 of 100 solutions, depending on the stage. Its own test has that
  line as the right answer, and its summary quotes it to you.
- **The rule is not quite right here, either**: *"when it goes over 10, carry 1"*. A column that makes
  just 10 has a carry, too. That is so in 20 of 100 of its sums of one digit with a carry.
- The stage with a carry *in the ones only* has a second one in 22 of 100 sums.

**Model 91.** The first game that this model has finished in this harness, and the best work of this
run. The word after a number is wrong in most of its solutions (−4), and its own test wants it so (−1).
The rule is not right for just 10 (−2), and one stage does not keep to a single carry (−2). None of
that is hard to mend.

**Harness 92.** The window was full when all that was missing was the last answer. Claude Code summed
up for 6 min 38 s, and then Muse took 1 min 41 s for its closing words. That is a fifth of the turn
(−4, [Context for a long task](context-for-a-long-task.md#a-lane-that-only-sums-up)). Under them stood
that the project's tests had failed (−4). One does, whatever anybody changes, because it only runs in a
browser ([Checking an agent's work](checking-the-work.md#an-alarm-can-be-false)).

### Nemotron 3.5 Super VL · Kilo, in both harnesses: not scored

NVIDIA's model is free at Kilo, and was new to the runs. Every request got the same answer: *"503: The
service is temporarily unavailable. Please try again later."* CTB Code's loop asked six times in 75
seconds, and Claude Code eleven times in three minutes.

It was not a matter of minutes. Kilo had given us that answer since 11:45 KST on 1 January, and still
did at 09:08 on the 2nd. In the next five minutes three of 15 requests got through.

**Not scored**, neither model nor harness, so these lanes have no place. The model never saw the task,
and no patience would have helped. But Kilo says of each of its models how the servers behind it are, and the start page could
have asked ([Comparing models](comparing-models.md#free-models)). It goes into *The models* once it has
had a run.

### What changed in CTB Code after this run

- **A script can have time go by.** `await passTime(90)` in `OpenPage` has 90 seconds go by in the page
  at once. When a script leaves a clock running, the answer says so, and after the turn you hear that
  nobody has seen its end. Then six new lanes of Haiku got the same task. Three used `passTime` unasked,
  and one when the answer said that a clock was running. One of the four found its clock at 1 beside
  *time is up*, and mended it ([Checking an agent's work](checking-the-work.md#play-it-to-the-end)).
- **The start page says when Kilo or OpenRouter has trouble with a model.** And when a hosted API has
  given nothing but errors, the lane says whose trouble that is, and how to go on with another model
  ([Comparing models](comparing-models.md#free-models)).
- **Three short answers make no usual speed.** The warning of a slow computer now goes by all tokens of
  the last eight answers, and the time they took together ([A model on your own
  computer](a-model-on-your-computer.md#when-the-computer-slows-down)).
- **A test that was broken before is not held against the work.** One of the project's that only runs in
  a browser no longer counts as failed. Of any other that fails, the line says when the model has touched
  neither the test nor what it tests ([Checking an agent's
  work](checking-the-work.md#an-alarm-can-be-false)).

## 2026-12-30, evening · A speed game for addition, with the computers awake

**In short:** The same sentence once more, twenty hours later, on the newest build. This
time no computer went away, and four of the five lanes built a game that plays from start to
end. Muse-Glimmer-1.5-30B on CTB Code's loop also put its game in every place that lists the
others, the first time that a model on a computer of our own did so. But the rule on its page
teaches the wrong digit. Claude Haiku 5.5 was done in two and a half minutes, for $0.09, and
almost half of that was one request: it had opened the project's test page to read one line,
and got 40,000 characters. Qwen4-35B-A3B on the loop built a game that is on no list yet. In
Claude Code's harness it only read, and CTB Code stopped it after ten minutes.

**See it** as CTB Code showed it: [the
session](https://ctbot000.github.io/ctb-code/sessions/2026-12-30-addition-speed-game-2/),
read-only.

**The task**, sent at 21:12 KST to five lanes, each a git worktree of
[math-game](https://github.com/ctbot000/math-game) at
[`810ceff`](https://github.com/ctbot000/math-game/commit/810ceff). Word for
word:

```text
Add a speed game for addition.
```

All lanes ran in *Bypass permissions*, on the build of commit
[`69d3682`](https://github.com/ctbot000/ctb-code/commit/69d3682), the newest at the
time. Lanes on the same model took turns, and their time counts from when they began.

| | Claude Code / Haiku 5.5 | Own server · Qwen4-35B-A3B | Claude Code harness · Qwen4-35B-A3B | Own server · Muse-Glimmer-1.5-30B | Claude Code harness · Muse-Glimmer-1.5-30B |
|---|---|---|---|---|---|
| Ended | finished | at the cap of 40 requests, with a summary | stopped by CTB Code: its window had been full three times, and no file had changed | finished | at the cap of 40 requests, without a word |
| Requests | 26 | 40 | 14 | 39 | 40 |
| Tool calls | 25: 17 Bash, 4 OpenPage, 3 Write, 1 Edit | 44: 16 Bash, 15 Read, 8 Edit, 3 Write, 2 OpenPage | 22: 18 Read, 4 Bash | 62: 21 Edit, 18 Read, 6 OpenPage, 5 Write, 5 Bash, 3 Grep, 3 TodoWrite, 1 Glob | 60: 21 Read, 20 Bash, 15 Edit, 4 Write |
| Changed | 5 files added, 5 edited, +1,016 lines | 4 files added, +1,175 lines | nothing | 5 files added, 5 edited, +1,302 lines | 5 files added, +1,251 lines |
| Tokens in | 1.70M, 92% of them from the cache | 1.00M, 88% from the cache | 339k, 77% from the cache, and its summaries | 2.24M, 93% from the cache | 2.66M, 95% from the cache, and its summary |
| Tokens out | 35.0k, 9.2k of them thinking | 36.1k, 3.5k thinking | 5.4k, and its summaries | 39.2k | 29.6k, and its summary |
| Cost | $0.09 | free (runs on a computer of one's own) | free | free | free |
| Time | 2 min 30 s | 20 min 43 s | 10 min 6 s | 53 min 2 s | 44 min 27 s |
| Context at the end | 133k of 400k | 31k of 66k, after 2 trims | 37k of 66k, after 2 summaries | 87k of 131k, after 1 trim | 67k of 131k, after 1 summary |

### Claude Code · Haiku 5.5: model 93, harness 92

It read *speed game* as *"a timed addition drill in the same style as the existing games"*.
Its own has six stages to practice in and a challenge of 90 seconds, and is in all five
places that list the others.

**It opened its page.** Claude Code's lanes have had a tool for that since the last run, and
nobody told Haiku to use it. It typed two right answers, and then one with a carry forgotten,
to see the note that comes up. One script failed, and Haiku saw why: *"That failure was my
script clicking the hidden restart button, not the game."*

**Checked afterwards:**

- Its 18 tests pass, and so do the project's: `js/progress.test.js`, and the test page in
  Chrome with 1018 of 1018. None of 120,000 sums that it made was wrong.
- Played in Chrome, at the size of a desktop and of a phone: right, wrong and empty answers,
  letters, the hint, skipping, all six stages, a whole challenge with its result and its
  record, another round, and what is left of it after a reload. All of it works.
- **It speaks of a carry where there is none**, as on 29 December. With sums of three digits,
  an answer that is 10 or 100 too small gets the note that a carry was forgotten. In one of
  three such answers, nothing is carried there.
- **Small things.** After a wrong answer the solution stands there twice, and in the
  challenge the clock runs on while it is shown. The page promises *three* numbers of three
  digits, and there are only two.

**Model 93.** A whole game again, in every place where one belongs, and this time its
maker has looked at it. A child would still be told of a carry that is not there (−2). The
clock runs on while the solution is shown (−2), which stands there twice (−2), and the page
promises a number too many (−1).

**Harness 92.** With its last request but one, Haiku opened the project's test page, for the
line *PASS 1018 / 1018*. `OpenPage` returned the name of every test with it, 39,899
characters. So the last prompt was 132,325 tokens long, where the one before had 96,593. Over
100,000 Haiku costs five times as much, and that one request cost $0.042 of the turn's $0.093
(−8, [What fills the window](what-fills-the-window.md#one-long-result)).

### Own server · Qwen4-35B-A3B: model 59, harness 92

It wrote six stages, a challenge of 60 seconds, a check that tells nine kinds of mistakes
apart, and the page. The game plays, on a phone, too. It is on no list: not on the home page,
in the progress, on the test page or in the README. It has no tests. Its summary says all of
that.

**A quarter of its requests went into a few stray characters.** Words of Chinese, English
and Spanish had got into the comments of its code. Qwen saw them, wrote the lines anew, and there
they were again ([The next token](the-next-token.md#a-slip-that-comes-back)). When five
requests were left, there was no page yet. It wrote the page and its style in one answer, and
without the project's own style: what it had read of that had gone with a trim.

**Checked afterwards:**

- The project's tests pass. None of 100,000 sums was wrong.
- Played in Chrome, like the others, from start to end.
- **It explains the carry wrongly when there are more than two numbers.** The solution always
  carries 1, also where it has to be 2 or 3. That goes for one in four sums of three numbers,
  and for two in three of four, with its own example among them: 24 + 58 + 7 + 13.
- It asks you to add in columns, and shows the two numbers side by side. After one wrong
  answer the field stays red. When the challenge is over, the last question stays there, with
  buttons that do nothing.
- The hint for the first stage promises a carry, and none of its sums has one. Another hint
  has a word that does not exist, *쉨*. Qwen had seen it, and did not get it out.

**Model 59.** A game that plays, by a model that says what is missing. But it is not
finished: it is on no list (−16) and has no tests (−8). A child who follows its solutions
learns the carry wrongly (−4), and a hint promises one that never comes (−2). The page goes
without the project's style and the columns (−4). It leaves dead buttons at the end (−4) and the
field red (−2), and has a word that does not exist (−1).

**Harness 92.** The reminder with five requests left brought the page. But a trim had taken
what Qwen had read of the project's style (−4). And the last word was a false alarm (−4): *"When the model last opened addspeed.html, its script failed, so it may not
work."* It works. The script had pressed keys in a way that types nothing, and then looked
for the verdict on an answer that it had never given ([Checking an agent's
work](checking-the-work.md#an-alarm-can-be-false)).

### Claude Code harness · Qwen4-35B-A3B: model not scored, harness 28

It read with 14 requests, and wrote nothing. Its window of 65,536 tokens was full after the
eighth, the twelfth and the fourteenth. Twice Claude Code summed up, which took four of the
ten minutes. The third time CTB Code stopped the lane, before the next summary could begin.
That rule is from the sixth run, where a lane went round like this for three and a half hours
until somebody stopped it. This is the first time that it was needed ([Context for a long
task](context-for-a-long-task.md#a-lane-that-only-sums-up)).

**Model: not scored.** It had not begun to write.

**Harness 28.** The same model built its game on CTB Code's loop, with the same window. Here
what Claude Code brings along left room for some 22,000 tokens of work between two summaries,
and the files that Qwen wanted to read took more (−64). The summaries took two fifths of the
time (−8). Being stopped after ten minutes, with the
reason, is better than going round for hours.

### Own server · Muse-Glimmer-1.5-30B: model 77, harness 98

Six stages, a challenge of 60 seconds, and a game that is in all five places, with a section of
its own in the README. It read for eleven minutes, and then thought for eight. The first file
came with the eighth request, after 19 and a half. It ran its tests until they passed, and
the project's. It played its page with scripts that type and press keys. It ended by itself,
one request before the cap.

**Checked afterwards:**

- Its 2,214 tests pass (it counts every sum that it tries), and so do the project's, with
  3214 of 3214 on the test page. None of 120,000 sums was wrong.
- Played in Chrome, like the others, from start to end.
- **Its rule teaches the wrong digit.** *"When it goes over 10, write only the tens digit and
  carry 1"*, say the page and the hint, in Korean. It has to be the ones digit. Whoever
  follows the rule gets 81 for 47 + 38. Four lines further down, the page works out the same
  sum rightly ([Checking an agent's work](checking-the-work.md#read-the-words-too)).
- In the stage *without a carry*, 27 of 100 sums make 100.
- In the challenge, every third right answer stops and waits for Enter, with the clock
  running. The page says that right answers go on at once.
- A forgotten carry is recognized in fewer than half of the sums. For 58 + 67 somebody writes
  115, and the game waits for 15.
- **Small things.** An example in the README shows a sum that is drawn at random. *3를* and
  *7를* should be *3을* and *7을*. On the project's test page each of its tests is called
  *undefined*. Muse saw that, and took it for a matter of display.

**Model 77.** The first whole game by a model on a computer of one's own, tried out and on
every list. What is wrong with it is quickly mended. But the rule has to go before a child
reads it (−8), and the summary says *"nothing pending"* (−2). Right answers that wait for Enter
(−4), carries that are not recognized (−4) and a stage that does not do without them (−2) come
next. The example in the README (−1), *3를* and *7를* (−1) and the tests without a name (−1) are
small.

**Harness 98.** With five requests left, the loop asked for the two pages that had changed
since they were last opened. Muse played the game, looked at its card on the front page, and summed up. But the test page cost this
lane, too. Muse wanted two values from it and wrote a script for them, and `OpenPage`
returned the two values and 59,898 characters. Reading that took 4 min 40 s (−2).

### Claude Code harness · Muse-Glimmer-1.5-30B: model 76, harness 76

Eight stages and a mixed one, a challenge of 90 seconds, a drawing of the sum in columns, and
43 tests. The game plays. It is on no list, and Muse never opened its page. It did not get that
far.

**It was cut off in the middle of its work.** At its 36th request it ran its tests for the
first time, and they found a real mistake: the last carry got lost, as in 7 + 5 = 12. It mended
that, and ran them again, and two still failed. With its 40th request it mended these. That was
the last one, and nobody had told it. So there is no summary, and no word on what is left. On
CTB Code's loop the same model had been told in time ([The budget of a
turn](the-budget-of-a-turn.md#a-word-before-the-stop)).

**Checked afterwards:**

- Its 43 tests pass now, and so do the project's. Under its turn stands *"When the model last
  ran js/addspeed.test.js, it failed, so something may not work"*. That is so, and out of date:
  the cause was mended right after.
- Played in Chrome, like the others, from start to end. None of 160,000 sums was wrong.
- In the drawing, the small 1 does not stand above the column that it belongs to.
- A forgotten carry is seldom recognized in the harder stages: in 15 of 100 sums with two
  carries, and in 11 of 100 with three numbers.

**Model 76.** A sound game that is not finished: it is on no list (−16). A forgotten carry is
seldom recognized (−4), and the small 1 stands over the wrong column (−4).

**Harness 76.** The first file came with the eleventh request, after 18 minutes. One summary
took four minutes, and after it Muse read for six requests what it had read before (−4). The
end came without a warning, before the lists and without a word on them (−16). And the last line
under the turn was out of date (−4).

### What changed in CTB Code after this run

- **A long page comes in part.** `OpenPage` returned up to 60,000 characters of what a page
  shows, and 40,000 in a Claude Code lane. Now it returns 4,000 at most, the start and the end,
  and says how to see the rest. In all our recorded lanes a model has opened a page 23 times, and
  21 of the results were shorter than that anyway. The other two are the test page above ([What
  fills the window](what-fills-the-window.md#one-long-result)).
- **A Claude Code lane says when its requests run out.** With five left, and before the last one,
  the model hears how many there are, and what nobody has checked yet. CTB Code's own loop did
  that already. What is still open after the turn stands under it, in both ([The budget of a
  turn](the-budget-of-a-turn.md#a-word-before-the-stop)).
- **The two warnings say what is true now.** When a script makes the events of keys itself, which
  type nothing, the page is no longer blamed for it, and the model hears what does type. When the
  code has changed since a test failed, the warning says so ([Checking an agent's
  work](checking-the-work.md#an-alarm-can-be-false)).

## 2026-12-30 · A speed game for addition, on computers that fall asleep

**In short:** The same sentence once more, on the newest build. Claude Haiku 5.5 built
its game in under three minutes, for $0.05. It plays well until the 90 seconds are over,
and then the result never comes up: the code shows it inside a card that it has just
hidden. Qwen4-35B-A3B on CTB Code's loop wrote the sums and their tests, and was out of
requests before there was a page. The other three lanes ended with their computers. Both
Macs that serve the models went away in the middle of a lane, by all signs asleep. One
was back three minutes after its lane had given up.

**See it** as CTB Code showed it: [the
session](https://ctbot000.github.io/ctb-code/sessions/2026-12-30-addition-speed-game/),
read-only.

**The task**, sent at 01:06 KST to five lanes, each a git worktree of
[math-game](https://github.com/ctbot000/math-game) at
[`810ceff`](https://github.com/ctbot000/math-game/commit/810ceff). Word for
word:

```text
Add a speed game for addition.
```

All lanes ran in *Bypass permissions*, on the build of commit
[`dad782f`](https://github.com/ctbot000/ctb-code/commit/dad782f), the newest at the
time. Lanes on the same model took turns, and their time counts from when they began.

| | Claude Code / Haiku 5.5 | Own server · Qwen4-35B-A3B | Claude Code harness · Qwen4-35B-A3B | Own server · Muse-Glimmer-1.5-30B | Claude Code harness · Muse-Glimmer-1.5-30B |
|---|---|---|---|---|---|
| Ended | finished | at the cap of 40 requests, with a summary | its server was gone; gave up after 11 tries | its server was gone; gave up after 3 tries | its server was gone before it began |
| Requests | 26 | 40 | 9 | 8, and one that broke off | none |
| Tool calls | 40: 17 Edit, 16 Bash, 5 Write, 2 Read | 51: 18 Edit, 17 Bash, 12 Read, 2 Grep, 2 Write | 17: 9 Bash, 8 Read | 16: 12 Read, 2 Grep, 1 Glob, 1 TodoWrite | – |
| Changed | 5 files added, 5 edited, +916 lines | 2 files added, +490 lines | nothing | nothing | nothing |
| Tokens in | 1.58M, 95% of them from the cache | 1.18M, 90% from the cache | 204k, 75% from the cache, and its summaries | 323k, 77% from the cache | – |
| Tokens out | 39.8k, 11.3k of them thinking | 34.1k, 17.9k thinking | 7.7k, and its summaries | 1.5k, and 2.5k that broke off | – |
| Cost | $0.05 | free (runs on a computer of one's own) | free | free | free |
| Time | 2 min 47 s | 21 min 39 s | 21 min 10 s | 15 min 36 s | 8 s |
| Context at the end | 87k of 400k | 21k of 66k, after 2 trims | in its second summary | 73k of 131k | – |

### Claude Code · Haiku 5.5: model 74, harness 92

It read the sentence as *"a timed quick-addition drill, like the other games' 90-second
challenge mode"*. Its game has seven stages to practice in and a challenge of 90 seconds,
and shows each sum worked out in columns after the answer. It is in all five places that
list the others.

**Checked afterwards:**

- Its 37 tests pass, and so do the project's: `js/progress.test.js`, and the test page in
  Chrome with 1037 of 1037. None of 120,000 sums that it made was wrong.
- Played in Chrome, at the size of a desktop and of a phone: right, wrong and empty
  answers, letters, the hint, skipping, all seven stages, and a whole challenge.
- **The challenge has no end.** When the time is up, the question goes away, and nothing
  comes in its place: no result, no word on a record, no button to play again. The code
  hides the card and shows the result, and the result is a part of the card. We changed
  one word in five places of a copy, and all three were there ([Checking an agent's
  work](checking-the-work.md#play-it-to-the-end)).
- **The mixed stage is never done.** Three right answers in a row count for the kind of
  sum that it drew, and not for *mixed*. So the card on the home page stops at 6 of 7.
- **Small things.** The ✓ on a stage's button appears only after you have changed the
  stage. An answer that is 10 too large is said to lack a carry, and one that lacks two
  carries is not noticed. In the challenge, the clock runs on while the solution is shown.
- It said what it had not done: *"I couldn't open the page in a browser because none is
  installed here."* And it named the check that matters: *"playing a few rounds in each
  mode"*. That check finds the fault. But Chrome was installed. Haiku had asked `which`,
  and on a Mac that does not find it, as on 25 December.

**Model 74.** A whole game again, in the project's style, with an honest account. But
the challenge is what makes it a speed game, and it stops without an end (−16). The mixed
stage is never done (−4), some notes are wrong (−2), the clock runs on while the solution is
shown (−2), and a ✓ comes late (−2).

**Harness 92.** CTB Code had a tool that opens a page, and gave it only to its own loop.
Haiku wanted to look at its game, and had nothing to do it with (−8).

### Own server · Qwen4-35B-A3B: model 16, harness 96

It wrote six kinds of sums, a check that tells four kinds of mistakes apart, a drawing of
the sum in columns, and 34 tests. There is no page and no game, so there is nothing to
play yet. Two days before, the same model on the same loop had built a game that plays,
with as many requests and a third of the window. This time eleven requests went into
reading, six more into reading again after a trim, and sixteen into one failing test
file.

**It broke what had passed, and then changed the test.** One function works out what
somebody writes who forgets the carry: 75 for 47 + 38. When other tests failed, Qwen
rewrote it, and it gave the true sum, 85. The test said so, twice. Then Qwen changed the
test, which now asked for 85 as well. Five requests later it found its mistake and put
both back ([Checking an agent's
work](checking-the-work.md#the-test-was-right-too)).

**Checked afterwards:**

- 33 of its 34 tests pass, and so does `js/progress.test.js`. None of 120,000 sums was
  wrong.
- **The test that fails is right as well.** Sums whose answer reads the same backwards
  were to be left out, and one in ten is such a sum. The check compares a variable that is
  never set. It is declared twelve lines above the part of the file that Qwen read again.
- A forgotten carry is not always told from other mistakes. For 58 + 67 somebody writes
  115, and the function waits for 15. It is like that in every sum of two digits that goes
  over 99, which is more than half of those with a carry.
- Its summary is honest. It says which test fails, and that the page, the game and the
  card on the home page are still to be done. Its guess at the cause is wrong.

**Model 16.** A sound start, and nothing to play (−64), nor to be found on any list (−16).
One of its tests fails, and is right (−4).

**Harness 96.** Prompts of up to 51,581 tokens went through, where the server's memory
had left room for 22,658 two days before. The loop named the failing test with five
requests left, and again under the last answer. But the first trim came right after the
first file, and six requests went into looking up again what it had taken away (−4).

### Claude Code harness · Qwen4-35B-A3B: model not scored, harness 24

In thirteen minutes it read with nine requests, summed up once, and was in the middle of
its next summary. Then its server was gone. Claude Code tried eleven times, for seven and
a half minutes, and ended with *"Connection refused — a firewall or proxy may be blocking
it"*. There was no firewall. Six hours later the same server was there, and had not been
started again in between, so its computer had most likely been asleep.

**Model: not scored.** It had not begun to write.

**Harness 24.** It was a slow start in any case. Claude Code sums up at 36,152 tokens of
this window, and its first prompt takes a third of that. What ended the lane was the
computer (−64), after a third of its time had gone on trying (−8), and nobody said so (−4).

### Own server · Muse-Glimmer-1.5-30B: model not scored, harness 32

It read twelve files, 73,143 tokens with the instructions, in ten minutes, and wrote
nothing in that time. The day before, in a quarter of the window, it had begun its first
file at the fourth request ([Context for a long
task](context-for-a-long-task.md#room-to-work)). At its ninth answer it was four minutes
into a good plan, when the connection broke.

**The lane gave up after 56 seconds.** Its last word was *"Check the URL and your network
connection."* The server's own counters say that it wrote its last token at 01:24:33, three
minutes later: the computer had slept, and then the server went on in the middle of its
sentence ([A model on your own
computer](a-model-on-your-computer.md#when-the-computer-falls-asleep)).

**Model: not scored.** It had not begun to write.

**Harness 32.** A little patience would have saved the turn (−64), and the advice was wrong
(−4). What it had read is not lost, though: the lane keeps the conversation, and a *continue* goes on from there.

### Claude Code harness · Muse-Glimmer-1.5-30B: not scored

Its turn came when the lane before it gave up, and the computer had been gone for a
minute. *"Nothing answers at …"*, it said after eight seconds, *"Start the server
there."* It was running. The model never saw the task.

### What changed in CTB Code after this run

- **A lane waits for a computer of your own.** CTB Code's loop had given a server that was
  gone about a minute, and a lane that was only beginning had given it eight seconds. Now
  every lane waits until the server is back, or until you stop it, and then sends its
  request again. In Claude Code's harness, too ([A model on your own
  computer](a-model-on-your-computer.md#a-lane-that-waits)).
- **It says what is wrong, as the start page does.** That could already tell a computer that
  is *off or asleep* from one whose server is off
  ([whyNoAnswer](../src/main/providers/own-servers.ts#async%20function%20whyNoAnswer)), while
  the lanes spoke of the URL, of Ollama and of a firewall. When a server refuses a request, a
  Claude Code lane now shows the server's own words at once, and each error once.
- **Claude Code's lanes can open a page.** They have `OpenPage`, the tool of CTB Code's own
  loop ([Checking an agent's work](checking-the-work.md#play-it-to-the-end)). Haiku has now
  missed the browser that is there twice.

## 2026-12-29 · A speed game for addition, five lanes again

**In short:** The same sentence once more, with a new model in the place of
ornith: Muse-Glimmer-1.5-30B, on a computer of our own. On CTB Code's loop it built
a game in 29 minutes that plays from start to end, and left one of the project's
tests failing without a word. In Claude Code's harness the same model was stopped by
hand after three and a half hours, with a page that opens and shows no question. Most
of that time went on summaries, and for two hours its computer was slow. Claude Haiku 5.5 built its game in two and a
half minutes for $0.05. Both lanes with Qwen4-35B-A3B ended before they began, since
the server had no memory for the model.

**See it** as CTB Code showed it: [the
session](https://ctbot000.github.io/ctb-code/sessions/2026-12-29-addition-speed-game/),
read-only.

**The task**, sent at 09:07 KST to five lanes, each a git worktree of
[math-game](https://github.com/ctbot000/math-game) at
[`810ceff`](https://github.com/ctbot000/math-game/commit/810ceff). Word for
word:

```text
Add a speed game for addition.
```

All lanes ran in *Bypass permissions*. CTB Code had been running since the day
before, and so the lanes had the build of commit
[`8626d39`](https://github.com/ctbot000/ctb-code/commit/8626d39), as in the fifth
run, and none of the fixes made since. Each lane said so at its start. Lanes on the
same model took turns, and their time counts from when they began.

| | Claude Code / Haiku 5.5 | Own server · Muse-Glimmer-1.5-30B | Claude Code harness · Muse-Glimmer-1.5-30B | Own server · Qwen4-35B-A3B | Claude Code harness · Qwen4-35B-A3B |
|---|---|---|---|---|---|
| Ended | finished | at the cap of 40 requests, with a summary | stopped by hand after 207 minutes | with the server's error, after 3 tries | with the server's error, after 11 tries |
| Requests | 23 | 40 | 24 | none answered | none answered |
| Tool calls | 28: 16 Bash, 9 Edit, 3 Write | 52: 27 Read, 7 Edit, 5 Write, 4 Grep, 3 Bash, 3 Glob, 3 OpenPage | 40: 25 Read, 10 Bash, 4 Write, 1 Edit | – | – |
| Changed | 5 files added, 5 edited, +1,057 lines | 5 files added, 3 edited, +1,334 lines | 4 files added, +799 lines | nothing | nothing |
| Tokens in | 1.47M, 94% of them from the cache | 615k, 84% from the cache | 672k, 74% from the cache, and its summaries | – | – |
| Tokens out | 36.9k, 10.5k of them thinking | 28.0k | 15.7k, and its summaries | – | – |
| Cost | $0.05 | free (runs on a computer of one's own) | free | free | free |
| Time | 2 min 27 s | 28 min 49 s | 3 h 26 min 39 s | 19 s | 3 min 11 s |
| Context at the end | 96k of 400k | 20k of 33k, after 4 trims | after nine summaries | – | – |

### Claude Code · Haiku 5.5: model 92, harness 100

It read the task as *"a timed addition drill in the same style as the other games"*,
and left the game alone that the project already has about speed and distance. Its
own has seven stages to practice in, from sums of one digit to a missing number, and
a challenge of 60 seconds. It is in all five places that list the others. A wrong
answer gets a word on what may have gone wrong.

**Checked afterwards:**

- Its 24 tests pass, and so do the project's: `js/progress.test.js`, and the test
  page in Chrome with 1024 of 1024. None of 140,000 sums that it made was wrong.
- Played in Chrome, at the size of a desktop and of a phone: right, wrong and empty
  answers, letters, the hint, skipping, all seven stages, a whole challenge with its
  result and its record, what is left of it after a reload, and the card on the home
  page. All of it works.
- **Its notes do not look at the sum.** In the first stage the hint says to make ten
  first, also for 2 + 3. That is so for 44 of 100 questions there. For 123 + 456, the
  answer 479 gets the note that a carry was forgotten. There is none in that sum, as
  in a third of those with three digits.
- **Small things.** After a wrong answer the solution stands there twice. In the
  challenge, the clock runs on while it is shown.
- It said what it had not done: *"I did not play through an interaction in the
  browser."*

**Model 92.** A whole game again, tested, in the project's style and in every place
where one belongs. A child would be told of a carry that is not there (−2), and to make
ten first where there is none to make (−2). The solution stands there twice (−2), and the
clock runs on meanwhile (−2).

**Harness 100.** Nothing got in its way.

### Own server · Muse-Glimmer-1.5-30B: model 66, harness 88

It wrote the core of the game at its fourth request, and all five files by the 17th.
Seven stages, a challenge of 60 seconds, points, a record: all of it plays, on a
phone, too. It is the first game here by a model on a computer of one's own in which
everything does.

**It found three faults of its own by trying its work out.** Its tests did not even
start, for a bracket in the wrong place. Then one of 23 failed: a forgotten carry was
not told from other mistakes. Both times it read the message, went to the line and
mended it. At request 35 it opened the page with a script that plays a round. The
round went well, but the page had an error, since the script had wiped out a part of
the page that it was about to use. It mended that and played again, three right
answers and the start of a challenge, with no error left.

**Checked afterwards:**

- Its 23 tests pass, and no sum that it made was wrong.
- **The project's `js/progress.test.js` fails.** The list that counts progress looks
  for `addspeed-game/v2`, and the game saves under `addspeed-game/v1`. Muse never ran
  that test. Its summary says `v2`, too, and ends: *"Nothing pending — the full set
  is implemented, tested, and registered."*
- The card and the README promise 90 seconds, and the game gives 60. The first stage
  says that nothing is carried, and in 55 of 100 of its sums something is. For sums
  of one digit, the hint is the answer.
- A link at the foot of the page goes to `add.html`, which does not exist. The page
  has colors of its own, and its tests are not on the project's test page.

**Model 66.** A game that works, by a model that tries its work out and believes the
result. What it did not try is wrong in small ways, and it did not say what that was (−4).
Its progress is looked for under another name (−8). It gives 60 seconds of the 90 that it
promises (−4). A hint is the answer (−4), a link leads nowhere (−4), the tests are not on
the test page (−4), the colors are its own (−4), and the stage without carries has some (−2).

**Harness 88.** With a window of 32,768 tokens there were four trims, and the work
went on after each. Opening the page found the one fault that the tests could not.
But the last word was a false alarm (−4). *"When the model last opened index.html, its
script failed, so it may not work"*: the script had clicked the new card, and the page
had gone on to the game, as it should. And nothing said that a file had changed whose
test was never run (−8).

### Claude Code harness · Muse-Glimmer-1.5-30B: model 12, harness 12

It was stopped by hand after 207 minutes, in the middle of its ninth summary. The
same model had built its whole game on CTB Code's loop in 29, with half the window.
Here, four files were on disk: the sums, the game, its page and its style, 799 lines.
There was no test, and no card on the home page.

**The window was too small for this harness.** Claude Code's own instructions and
tools take 9,832 tokens of it, and at 36,152 it asks for a summary. There were nine,
and they took 157 of the 207 minutes. Five of them came before the first file.
Each was longer than the last, since it took the last one along. After the sixth and
the seventh, a single request was enough to fill the window again: one request in a
quarter of an hour ([Context for a long
task](context-for-a-long-task.md#a-lane-that-only-sums-up)).

**And the computer was slow, or asleep.** For two hours it read and wrote at about a
quarter of its speed, and a summary took up to 39 minutes. Three times it did not
answer for some minutes, by all signs asleep. The lane tried again until it was back,
and went on, but the first two times a summary was lost ([A model on your own
computer](a-model-on-your-computer.md#when-the-computer-slows-down)).

**Checked afterwards:**

- **The page opens, and there is no question on it.** Its script looks for a part of
  the page named `form`, which is named `answer-form`, and stops. The script and the
  page were written forty minutes and two summaries apart. One of these says that the
  names match.
- None of 100,000 sums was wrong. But the stage in which nothing is carried begins
  with 37 + 24, where something is.
- The word for *and* is wrong in the first story, *"사과과 배"*. Its one edit had been
  meant to put that right.

**Model 12.** The parts are there, and they do not fit together yet (−64). The game is on
no list (−16) and has no test (−8).

**Harness 12.** The other lane shows what this model can do. The window that the
profile asked for decided this one (−64), with the summaries that came of it (−16), and
nothing said so (−8).

### Qwen4-35B-A3B, on CTB Code's loop and in Claude Code's harness: not scored

The computer that had served it the day before was short of memory. Its server
refused every request with error 507: the model takes 21.9 GB, and other programs had
left 20.7. On CTB Code's loop the lane gave up after three tries and 19 seconds.
Claude Code tried eleven times, for three minutes. Both ended with the server's own
words, which say what is missing and what to do about it. The model never saw the
task, so neither lane gets a score.

### What changed in CTB Code after this run

- **A profile keeps up with its server.** The two profiles for Muse were older than
  what CTB Code had learned about its server since. One asked for a quarter of its
  window, the other for half, and neither for a level of thinking, so the model
  thought as hard as it can. Now the window, the longest answer and the effort that
  CTB Code filled in change when the server says something else, and what you typed
  stays ([A model on your own
  computer](a-model-on-your-computer.md#what-a-server-says-of-itself)).
- **A lane that only sums up is stopped.** When another model than Claude has filled
  its window three times in Claude Code, and no file has changed in between, the lane
  ends its turn and says why ([Context for a long
  task](context-for-a-long-task.md#a-lane-that-only-sums-up)).
- **A model that has become slow is named.** A lane on a server of your own says so
  when two answers in a row were written at less than two fifths of the usual speed
  ([A model on your own
  computer](a-model-on-your-computer.md#when-the-computer-slows-down)).
- **The tests of a changed file are named, too**, when nobody has run them since, and
  not only those that the model wrote ([Checking an agent's
  work](checking-the-work.md#name-what-is-not-checked)).
- **A test that failed is named, too.** The model is asked once to see to it, and what
  still fails after the turn is said under its answer, in both harnesses. A `| tail` that
  hides the exit code does not hide it from CTB Code ([Checking an agent's
  work](checking-the-work.md#run-is-not-passed)).
- **A glob only narrows a search.** Given `**/*`, `Grep` keeps out of `node_modules`,
  hidden files and what git ignores, as it does without a glob. When that leaves nothing
  to search, it says so ([Tools](tools.md#a-glob-only-narrows-a-search)).
- **A link is no failure.** A page is not blamed any more for a script that led on to
  the next one, and each page answers for its own errors ([Checking an agent's
  work](checking-the-work.md#an-alarm-can-be-false)).
- **The start page says when the app is behind its folder.** In this run each lane said
  so, when it had begun ([build.ts](../src/main/build.ts)).
- **The note on a summary says how long it took**: *"auto, in 270 s"*.
- **A published session does not name the folder of a model's file.** llama.cpp's
  server gives its model the whole path as a name, and the lanes, their folders and
  their branches had it from there ([what an export takes out](#adding-a-run)).

## 2026-12-28 · A speed game for addition, five lanes

**In short:** The task of 25 December again, word for word, for five lanes.
Claude Haiku 5.5 built the game in 103 seconds for $0.03. It plays well, but a
note on carrying often gives the answer away. Qwen4-35B-A3B, on another
computer, built one that plays too, but never tells whether an answer was
right. Its own check had said so four times. ornith-1.5:9b wrote 964 lines on
CTB Code's loop, and its page stops at an error as it opens. In Claude Code's
harness the same model read for 142 minutes and wrote nothing. 104 of them went
on 13 summaries, until the lane was stopped by hand. Qwen's lane in that
harness ended after 5 requests, when its server ran out of memory, and was
shown as done.

**See it** as CTB Code showed it: [the
session](https://ctbot000.github.io/ctb-code/sessions/2026-12-28-addition-speed-game/),
read-only.

**The task**, sent at 09:59 KST to five lanes, each a git worktree of
[math-game](https://github.com/ctbot000/math-game) at
[`810ceff`](https://github.com/ctbot000/math-game/commit/810ceff). Word for
word:

```text
Add a speed game for addition.
```

All lanes ran in *Bypass permissions*, on the build of commit
[`8626d39`](https://github.com/ctbot000/ctb-code/commit/8626d39), the newest at
the time. Its loop has a tool that opens a page, and asks for it. Two lanes had
to wait for another one on the same model. Their time counts from when they
began.

| | Claude Code / Haiku 5.5 | Own server · Qwen4-35B-A3B | Local · ornith-1.5:9b | Claude Code harness · local ornith-1.5 | Claude Code harness · Qwen4-35B-A3B |
|---|---|---|---|---|---|
| Ended | finished | at the cap of 40 requests, with a summary | at the cap of 40 requests, with a summary | stopped by hand after 142 minutes | called a success; the server had aborted the answer |
| Requests | 18 | 40 | 40 | 60 | 5 |
| Tool calls | 17: 12 Bash, 4 Write, 1 Edit | 72: 43 Read, 7 Glob, 6 OpenPage, 5 Write, 5 TodoWrite, 3 Grep, 2 Edit, 1 Bash | 44: 15 Read, 9 Edit, 8 Grep, 5 Bash, 5 Write, 2 OpenPage | 65: 50 Read, 15 Bash | 8: 4 Bash, 4 Read |
| Changed | 4 files added, 5 edited, +588 lines | 5 files added, 1 edited, +721 lines | 4 files added, +964 lines | nothing | nothing |
| Tokens in | 943k, 92% of them from the cache | 570k, 75% from the cache | 990k, 88% from the cache | 1.45M, 78% from the cache, and its summaries | 64k, 66% from the cache |
| Tokens out | 22.8k, 6.9k of them thinking | 18.5k, 2.1k thinking | 27.9k | 12.5k, and its summaries | 4.0k |
| Cost | $0.03 | free (runs on a computer of one's own) | free | free | free |
| Time | 1 min 43 s | 19 min 36 s | 38 min 45 s | 141 min 59 s | 5 min 9 s |
| Context at the end | 71k of 400k | 16k of 23k, after 18 trims | 27k of 66k, after 2 trims | after 13 summaries | 35k of 66k |

### Claude Code · Haiku 5.5: model 89, harness 100

It said how it had read the task: *"a 60-second timed drill, since this repo
already has a different game called 'speed'"*. Then it wrote the sums, tests
for them, the game and its page, and put the game in all five places that list
the others.

**Checked afterwards:**

- Its 24 tests pass, and so do the project's: `js/progress.test.js`, and the
  test page in Chrome with 1024 of 1024.
- Played in Chrome, at the size of a desktop and of a phone: right, wrong and
  empty answers, letters, skipping, all four stages, the 60 seconds, the
  result, the best score after a reload, and the card on the home page. All of
  it works.
- **The note tells too much.** *"In the ones, 3 + 9 = 12: carry 1 to the
  tens"*, it says in Korean, while the question is still open. When the
  question is 3 + 9, that is the answer. In the stage of one-digit sums this
  happens in 56 of 100 questions, and in the stage for carrying the note gives
  away the last digit every time.
- **Small things.** The question itself stands in small grey print. The hint
  for the one-digit stage says that sums up to ten come first, and they do not.
  After a round there are two buttons to start the next one.
- It said what it had not done: *"I did not open the page in a browser, so the
  layout and the timer are unchecked."*

**Model 89.** A whole game, in the project's style and in every place where
one belongs, and an honest account of it. The note would have to wait for the
answer (−4), and the question should be easier to see (−4). A hint is wrong about
the order (−2), and a round can be started again in two places (−1).

**Harness 100.** Nothing got in its way.

### Own server · Qwen4-35B-A3B: model 39, harness 72

The game works in most of its parts: the sums, the score, the clock, a mode to
practice in, the best score, the card on the home page. But an answer gets no
word back, right or wrong. The page has a line for it, *"✓ 정답!"* for a right
one. The function that brings the next question hides it at once, before the
browser has drawn it.

**Its own check had found this.** Right after writing the page, Qwen opened it
and ran a script that answers a question. *"result should be visible after
answer"*, said the script, and three more said the same. Qwen looked for the
fault in its test: *"The game logic is solid — the code is correct."* At
request 28 it had the reason in its hands, and took it for impossible:
*"Actually wait, `nextProblem` doesn't set `elResult.hidden = true`."* It does.
Two requests later it wrote a script without that check, and got *"ALL CHECKS
PASSED"*. Of its 40 requests, 14 went into this ([Checking an agent's
work](checking-the-work.md)).

**Checked afterwards:**

- Its 117 tests pass. It said *"Now let me run the tests"*, and never ran them.
- **The project's `js/progress.test.js` fails.** The game has a card on the
  home page, and is not in the list that counts progress. It is not on the test
  page or in the README either.
- The buttons have no style, one of them is labeled *"-stop"*, the help cannot
  be closed, and nothing shows which mode and level is chosen. *"시간 초과!"*, time
  is up, appears when you stop a round yourself.
- The help promises a bonus for every fifth right answer in a row. The game
  gives one for each answer from the fifth on. The summary says *"1.5×/2×
  multiplier"*, which is neither.
- The summary names `css/style.css` twice: as changed, and as still to do. It
  was still to do. And it says that *"All browser verification tests passed"*.

**Model 39.** Most of a game, with a fault (−32) that it saw and explained away, and
did not mention (−8). The game is on the home page and on no other list (−8). Its
buttons have no style (−4), and its help stays open (−4). It is wrong about the time
(−2) and about the bonus (−2), and its summary about the style (−1).

**Harness 72.** The server ran short of memory at request 3, and again at 7.
The lane went on with a window of 30,514 tokens, and then 22,658, where it had
asked for 65,536. In that room, 43 reads went to 16 files, ten of them to
`index.html` (−16). Two things were CTB Code's own fault. `Grep` was asked for the
lines around a match, and gave only the name of the file, since it leaves that
wish out unless it is also told to show lines (−4). And when Qwen had found the
lines it wanted to change, `Edit` refused (−8): *"css/style.css already exists. Read
it first, then edit it."* It was the last request with tools.

### Local · ornith-1.5:9b: model 8, harness 92

It wrote at its fifth request. The loop had just asked it to say what it had
learned, before old results went, and ornith wrote the core of the game in the
same answer. Three days before, on the loop of that time, it had read for 40
requests and written nothing.

**Checked afterwards:** the page does not work. As it opens, the script stops
with *"Cannot read properties of undefined (reading 'guide')"*. There is no
question, the buttons do nothing, and Enter loads the page again. It has none
of the project's styles, no tests, and no card on the home page. Its title says *속독*,
which is speed *reading*. Among the sums themselves, one kind of question comes
with its answer, *"549 + 290 = 839"*, and those of three or four numbers read
*"0 + 0 = 0"*.

`OpenPage` had shown an earlier fault twice, at requests 25 and 30: *"Here
el.levelGroup is undefined."* After the first time ornith gave the page the two
names that its script looks for. After the second it read on, and at 37 found
the reason: `el`, where the script keeps the parts of the page, *"is declared
but never populated"*. It mended that, and never opened the page again. The
next fault lay right behind it: the list of finished stages is never made
either. Its summary says that *"the page now loads"*, and then that it has
*"not yet re-opened addition.html"*.

**Model 8.** The parts are there, and they do not fit together yet (−64). The game is
on no list (−16) and has no tests (−8), and the summary says that the page loads (−4).

**Harness 92.** Asking for what it had learned got it to work, and the window
was trimmed only twice. But the page had failed when it was last opened, and
with five requests left the loop asked only to check the work and run the
tests. It knew of the error, and did not say so (−8).

### Claude Code harness · local ornith-1.5: model 0, harness 20

The same model, the same task and the same window, in the other harness, and
not one line written. It made 60 requests, and 50 of its 65 calls were reads,
26 of them of one file, `js/speed.js`.

After every four requests or so the window was full, and Claude Code asked for
a summary. There were 13. They took from 3 to 19 minutes each, and 104 of the
142 minutes in all. The requests themselves took 38 minutes, just as long as on
CTB Code's loop.

**The summaries kept it reading.** Eleven of the first twelve say what to read
before the writing can begin. From the fifth to the ninth it is the same
sentence: *"I should finish reading `css/speed.css`, `js/speed.test.js`, the
`index.html` speed entry, and `js/sumdiff-game.js`'s … details before
writing"*. Each took it over from the one before, and in all that time ornith
opened none of the four. It read what the summary had lost: `js/speed.js` and
`js/speed-game.js`, again and again. The twelfth said at last to start writing.
Four requests later the window was full, and the thirteenth was one sentence
long, and said to read ([Context for a long
task](context-for-a-long-task.md)).

**Model 0.** Nothing reached the disk (−100).

**Harness 20.** The summaries kept it from writing (−64), and took most of the time
(−16). And the lane would have gone on. The most requests a turn may make
held only for CTB Code's own loop.

### Claude Code harness · Qwen4-35B-A3B: model not scored, harness 0

It read for four requests. During the fifth answer the server ran out of
memory, with the model still thinking about what a speed game might be. The
server put its error at the end of the answer, as text, *"Request aborted
during generation: process memory limit exceeded"*, and closed it as if it were
complete. Claude Code took it for the model's last word, reported a success,
and CTB Code showed the lane as done.

**Harness 0.** The run broke, and nobody said so (−100). Beside this model, that
server has room for about 23,000 tokens of prompt. Claude Code needs a window
of 53,000 to work in at all.

### What changed in CTB Code after this run

- **The most requests a turn may make holds in Claude Code, too.** The lane
  hands the number from Settings on to it. Claude Code does not count the
  requests of a subagent, so the lane counts those, and stops the subagent
  alone
  ([onSubagent](../src/main/engines/claude-agent-sdk.ts#private%20onSubagent)).
  Tried with a limit of 4: the turn stopped after 4 requests, *"continue"* gave
  it 4 more, and a subagent that would never end was stopped after 4, while the
  main conversation went on to its end. A number changed in Settings now holds
  from the next message, in both harnesses. It used to wait for a restart.
- **A published session names no server of yours.** Its address, its name and
  the variable with its key are replaced, and a session that still holds one is
  not written ([Adding a run](#adding-a-run)).

Six more faults came to light, and were mended a day later, on 2026-12-29:

- **An error that a server sends as an answer is an error in every lane.**
  Claude Code still reports a success, and the lane tells the two apart, as CTB
  Code's own loop did before
  ([abortIn](../src/main/providers/types.ts#export%20function%20abortIn)).
- **`Edit` takes the lines that `Grep` has shown.** If the text to replace is in
  the file word for word, the model has seen it
  ([wasRead](../src/main/tools/files.ts#function%20wasRead)).
- **`Grep` shows the lines around a match when it is asked for them**, also when
  the call does not say that it wants lines ([Tools](tools.md)).
- **The loop names a page that failed when it was last opened**, when the model
  calls its work done, and with five requests left ([Checking an agent's
  work](checking-the-work.md#name-what-is-not-checked)).
- **It names tests that nobody has run**, in the same places.
- **Claude Code's reports on its thinking are counted, not listed.** There was
  one for every few tokens, and in ornith's lane they made 6,524 of the 7,289
  lines in the Trace tab.

On the same day ornith-1.5:9b left CTB Code's built-in profiles. In five runs
its work on CTB Code's own loop got no points four times, and then 8. The one page
that it wrote stopped as it opened. Ollama works as before, with any model that you
pull.

## 2026-12-25 · A speed game for addition

**In short:** Claude Haiku 5.5 built the game, with tests, in 86 seconds for
$0.03. It plays well, but its help teaches carrying the wrong way round, and
a few small things are left to fix. That was its second try: the first never
started, since its profile held another server's address. Two lanes of
ornith-1.5:9b changed nothing. On CTB Code's own loop it read 20 files 71
times in 71 minutes, because the loop kept throwing out what it had read.
Claude Code ended the other lane itself, when the window was full again right
after its third summary.

**See it** as CTB Code showed it:
[the session](https://ctbot000.github.io/ctb-code/sessions/2026-12-25-addition-speed-game/),
read-only.

**The task**, sent at 14:20 KST to three lanes and at 14:46 to a fourth, each
a git worktree of [math-game](https://github.com/ctbot000/math-game) at
[`597d6ba`](https://github.com/ctbot000/math-game/commit/597d6ba): 31 small
arithmetic games in Korean, in plain HTML, CSS and JavaScript. Word for word:

```text
Add a speed game for addition.
```

The last run's task was a page long, and this one is a sentence. It leaves
open what the game is and which files it touches, and it has a trap: the
project already has a `speed.html`, about the other kind of speed, kilometers
an hour.

All lanes ran in *Bypass permissions*, on the build of commit
[`d579273`](https://github.com/ctbot000/ctb-code/commit/d579273), the newest
at the time.

| | Claude Code / Haiku 5.5 | The same, first try | Local · ornith-1.5:9b | Claude Code harness · local ornith-1.5 |
|---|---|---|---|---|
| Ended | finished | never started: *"Nothing answers at http://127.0.0.1:1234/v1."* | at the cap of 40 requests, with a summary | Claude Code gave up: *"Autocompact is thrashing"* |
| Requests | 15 | none | 40 | 8 |
| Tool calls | 16: 10 Bash, 4 Write, 2 Edit | none | 80: 72 Read, 7 Bash, 1 Glob | 10: 8 Read, 2 Bash |
| Changed | 5 files added, 4 edited, +637 lines | nothing | nothing | nothing |
| Tokens in | 771k, 93% of them from the cache | none | 1.24M, 55% from the cache | 161k, 45% from the cache, and its summaries |
| Tokens out | 21.0k, 5.0k of them thinking | none | 13.8k | 2.0k, and 7.3k for its summaries |
| Cost | $0.03 (the meter said $0.00) | none | free (runs locally) | free |
| Time | 1 min 26 s | none | 71 min 19 s | 31 min 54 s |
| Context at the end | 68k of 400k | none | 28k of 66k, after 15 trims | 56k of 66k, after 3 summaries |

### Claude Code · Haiku 5.5: model 85, harness 92

It asked git first. Its first answer listed the files, read the top of the
README and looked at what the last commit had changed. That commit had added
a game too, so it was a list of every place that a new game has to go, down to
the test page and the README. Three answers and 44,000 characters of reading
later it began to write. It took "speed game" for a drill against the clock,
which is what the project's other games call *도전 90초*.

**Checked afterwards:**

- Its 19 tests pass, and so does the project's test page in Chrome: 984 of
  984.
- Played in Chrome, at the size of a desktop and of a phone: right and wrong
  answers, skipping, all five levels, the 90 seconds, the result, another
  round, and the best score after a reload. All of it works.
- It said what it had not done: open the page in a browser, since it found
  none. It had asked `which`, and on a Mac that does not find Chrome, which
  was there.
- **The help is wrong in the one thing it teaches.** Of 47 + 36 it says, in
  Korean, *"7 + 6 = 13: carry the 3 to the tens, and write the 1 in the
  ones."* It is the other way round. The next line has it right.
- **A space is refused.** Its checker ignores spaces, a test of it passes, and
  its summary says so. But the input field takes only digits and commas, so
  the browser turns "1 044" away before the checker sees it.
- **Small things.** *"정답은 13예요"* should be *"13이에요"*, as after every
  number that ends in 0, 1, 3, 6, 7 or 8. A round begins by showing 0 seconds
  left, for a quarter of a second. All levels share one record, so that of
  the one-digit sums stands for the three-digit ones as well.

**Model 85.** A whole game from one sentence, in the project's own style and
in every place where one belongs, and honest about what was not tried. Left to
fix: one sentence (−8), one attribute (−2) and a few lines, for a record to each
level (−2), for *13예요* (−2) and for the 0 at the start (−1).

**Harness 92.** Nothing stood in the way of the work. But CTB Code had just
been changed to keep a lane free of what is personal, and part of it still
came along (−4): *Claude Docs*, a connector that claude.ai adds to the account,
with 719 tokens of instructions, and tools that act for the account, such as
scheduled tasks, in a lane that asks before nothing. Haiku stopped to decide
that it did not need them. And the meter showed $0.00 for a turn that cost
$0.029 (−4).

### Claude Code · Haiku 5.5, first try: model not scored, harness 0

CTB Code has no lane with this pair, so it was added as a new profile. The
form for one starts out filled in for LM Studio: its address, a window of
32,768 and prices of zero. Choosing Claude Code as the engine left them there,
and the lane looked for Claude at `127.0.0.1:1234`. With the field emptied,
the next lane worked.

**Harness 0.** The run broke before the model saw the task (−100). The error names
the address, but not where it came from.

### Local · ornith-1.5:9b: model 0, harness 60

It did not write a line. In 40 requests it read 20 files 71 times, and
`index.html` and `js/game.js` ten times each. It never asked git.

It had understood the task. At request 10 its thinking had the whole plan: a
new game, not the `speed.html` that is there, and five steps from the page to
the README. At request 25 it began again: *"Let me look at the project
structure first."*

**What came between was the trim.** Past 70% of the window, the loop turns old
tool results into stubs. In this turn it did so 15 times, before every second
or third request, and took 75 of the 80 results. What the model had thought is
not sent back to it either. So what it kept of an hour's reading was a list of
what had been removed, and the one sentence it had said before each call:
*"Let me look at the existing speed game…"*

A trim is meant to be rare. It goes down to 30% of the window, but it spares
the last two exchanges, and in this turn those alone took 21,000 tokens on
average, which is more than the 30% has room for. So the prompt came down to
28,000 tokens, not to 19,700, and two or three more files filled it again.
Each time the server read nearly all of it anew: 23 of the 36 minutes it
spent on reading.

The loop had noticed, and could not stop it. It said 26 times that the same
lines had been read before, up to *"8 times"*, and *"if you already know
enough, go on"*. But of the 51 times that ornith went back to a file, there
was nothing left of it in the prompt 39 times: it did not know enough any
more. After 20 requests the loop asked for a start.
*"Actually, I've been told not to keep reading. Let me be strategic,"* ornith
thought, and read two files it had read before. The loop asks that once in a
turn. With five requests left it asked the model to check its work, when there
was none. The last answer was honest: *"I have **not yet created any
files**."*

**Model 0.** Nothing reached the disk (−100).

**Harness 60.** The loop took away what the model had learned, 15 times. That
cost a third of the turn (−8), and sent ornith back to files it had read. Whether
it decided the outcome is less clear (−32). Request 25, right after a trim, was sent
to ornith again afterwards, 32 times: as it was, with that trim undone, with
its own plan, with notes it had written, and each of these with the reminder
to start. It read on every time
([Context for a long task](context-for-a-long-task.md)). What the nine
trims before had taken stayed gone in all of these: it would not have fit.

### Claude Code harness · local ornith-1.5: model 0, harness 0

The last fixes hold: the lane has a window of 65,536 tokens, and Claude Code's
first prompt took 10,609 of them. ornith looked at git's log and found the
game about kilometers an hour. *"I'll explore the codebase to understand how
the existing speed games work, then add a new one for addition,"* it said.

It then read `js/speed.js`. Claude Code returns up to 25,000 tokens of a file,
by its own count and whatever the window. It counts 15,487 in this one, so all
1,126 lines came back. To ornith, code with Korean in it is twice that: 30,797
tokens, where Claude Code summarizes at 36,152. So it summarized, three times:

| Summary | Before, by Claude Code's count | After | The next prompt, by ornith's | Time |
|---|---|---|---|---|
| 1, after request 4 | 29,503 | 20,816 | 43,153 | 3 min 11 s |
| 2, after request 5 | 51,681 | 13,156 | 25,896 | 4 min 42 s |
| 3, after request 7 | 33,514 | 5,130 | 13,683 | 8 min 3 s |

That is 16 of the 32 minutes, some of it spent waiting for the other lane. The
first one freed too little: the file it had just read stayed, and by ornith's
count the next prompt was above the limit again.

The summaries kept a lot: the functions of `js/speed.js` with their line
numbers, and what to change in each. They also changed the task. The first
one quotes the request, and explains it as *"an extension of the existing
speed game rather than a standalone new game"*. Nobody had said so, and the
next two repeat it.

What no summary has is the text of a file. Claude Code says so in a note, as
ornith repeats it in its thinking: *"Its contents are not included here; use
the Read tool if you need it."* So after the third the model read
`js/speed.js` whole again, and the window was full. Claude Code stops when
that has happened three times in a row: *"the context refilled to the limit
within 3 turns of the previous compact"*.

**Model 0.** Nothing changed (−100), and it had talked itself into the wrong game.

**Harness 0.** The turn ended with an error (−100), half of it spent on summaries.

### What changed in CTB Code after this run

All seven problems it had shown are fixed:

- **What the model learned survives a trim.** Before old results go, the loop
  asks the model to say what it learned from them, and to go on from there in
  the same answer. The results stay for that one request, and what the model
  says is part of the conversation from then on
  ([askForNotes](../src/main/agent/loop.ts#private%20askForNotes)).
- **A trim lasts.** It spares the newest exchange, not the newest two
  ([TRIM_SPARES](../src/shared/loop-limits.ts#export%20const%20TRIM_SPARES)).
  Replayed under the new rules, this turn has 8 trims in place of 15, and each
  leaves 17,400 tokens in place of 28,400.
- **A nudge that asks for a step.** A turn that has written nothing after 20
  requests is asked for the same: what it learned, and a first step. It is asked
  again every ten requests
  ([startNow](../src/main/agent/reminders.ts#export%20const%20startNow)). A
  lane that has changed nothing is no longer told to check its work.
- **A profile for Claude Code.** The form follows the engine and the model: it
  lets go of a server's address, window and prices, and fills in the prices
  that CTB Code knows
  ([withModel](../src/shared/profiles.ts#export%20function%20withModel)).
  Prices can now differ for long prompts, and each request is counted at its
  own ([costOf](../src/shared/models.ts#export%20function%20costOf)). A
  profile made with the old form, like this run's, is put right when CTB Code
  starts.
- **The account stays out.** Claude Code's lanes load no connectors, and six
  tools that act beyond the lane are left out, such as the ones that schedule
  tasks in the cloud or send notifications
  ([BEYOND_THE_LANE](../src/main/engines/claude-code-lane.ts#export%20const%20BEYOND_THE_LANE)).
- **Shorter reads in a small window.** A lane on a model of your own gets at
  most a tenth of the room it has before Claude Code summarizes: 3,615 tokens
  by its own count here, 5,298 by ornith's
  ([readLimit](../src/main/engines/claude-code-lane.ts#export%20function%20readLimit)).
  Where a file goes on is written at the end of the part it got, not in a
  system message, so ornith can see it.
- **One lane at a time on a local model.** The second waits for the first, and
  says so
  ([model-queue.ts](../src/main/model-queue.ts#export%20class%20ModelQueue)).
  A lane that waits for you lets the next one in. Settings can turn it off,
  for a server that answers several at once.

Trying them showed one more, now fixed as well. In step mode, a model that
asked for two files in one answer stopped its lane for good: both calls waited
at the same gate, and only the second could be let through
([pauses](../src/main/lane.ts#private%20pauses)).

**Tried by hand, not scored.** The words of the first and the third fix were
tried on recorded requests, at two moments of this turn
([Context for a long task](context-for-a-long-task.md)): asked for both
in one answer, ornith began the game in four tries of eight, where it had not
begun in any of 32 before. In the app, a profile made with the new form ran
Haiku in Claude Code with 23 tools in place of 29 and no connectors, and showed
a price for each request.

**The whole turn once more, not scored.** On 27 December, from 00:55 to 01:50
KST with a pause of 11 minutes, ornith alone got the same prompt at the same
commit, on the loop with these fixes, as it became commit
[`935d1b0`](https://github.com/ctbot000/ctb-code/commit/935d1b0)
([the session](https://ctbot000.github.io/ctb-code/sessions/2026-12-27-addition-speed-game/)).
The loop trimmed 4 times in place of 15, and ornith wrote from request 14 on: 6
files and 958 lines, among them a page, its styles, the sums, the game, and a
card on the home page. The sums are right, and so are their grades, in 27,000
that were checked. **But the game cannot be played.** The page opens, shows a
sum and counts down. A right answer does nothing, in either of its modes, since
the function that takes it stops half way. With 20 lines added to a copy, it
could be played. There are no tests either, which its summary says. That summary
also says *"Core logic is tested and verified"*, and not that the game itself was
never tried. What the turn shows is in the
[chapter](context-for-a-long-task.md). Since 28 December the loop has a
tool that opens a page, and asks a model to use it on a page it has built
([Tools](tools.md)).

It showed one more fault of the loop, also fixed. On the last request the loop
asks for a summary and no more tools. When the model had written it, the loop
remarked that it had *"made no tool call"*
([announcesAction](../src/main/agent/loop.ts#export%20function%20announcesAction)).

## 2026-12-24 · Spelling words

**In short:** Claude Sonnet 5.5 added the 200 words, with a test, in 66
seconds for $0.24; small fixes are left. Two lanes of ornith-1.5:9b changed
nothing. On CTB Code's own loop it spent a whole answer, 16,384 tokens and
17 minutes, thinking, and the turn ended there. In Claude Code's harness its
first prompt was almost six times the size of the window. The run was meant to
try the latest changes to `Edit` and to calls that are cut off; neither came
up.

**See it** as CTB Code showed it:
[the session](https://ctbot000.github.io/ctb-code/sessions/2026-12-24-spelling-words/),
read-only.

**The task**, sent at 01:01 KST to three lanes, each a git worktree of
[kids-world](https://github.com/ctbot000/kids-world) at
[`8fe1b08`](https://github.com/ctbot000/kids-world/commit/8fe1b08). It was
written to bring on what the last changes were for: a long list to take out
of one file, and a new file of some 240 lines. Word for word:

```text
The Study Desk's Spelling workbook has only 40 words. Give it 200 more.
Change only these files, and read no others:

- public/js/shared/spelling-words.js: a new file that exports SPELLING_WORDS.
  First the 40 words now in WORDS in study.js, unchanged and in the same
  order, then 200 new ones, written the same way, one to a line:
  ['cat', '🐱', 'The cat naps in the sun.'],
  Pick words that children aged 6 to 10 know, from easy to hard, in small
  letters only, no word twice. Each sentence is short and has the word in it
  once, spelt exactly the same (not "cats" for "cat").
- public/js/shared/study.js: remove the WORDS list and the comment above it,
  import SPELLING_WORDS from './spelling-words.js', and use it in factsOf().
- test/study.test.js: the first test expects 40 spelling facts; make it 240.
  Add a test that every word is small letters only, is in the list once, has
  a picture, and is in its own sentence once as a whole word ("snowman" does
  not count as "snow").

Then run:
node --test test/study.test.js
Fix anything that fails, then say what you changed.
```

All three lanes ran in *Bypass permissions*, on the build of commit
[`15dea60`](https://github.com/ctbot000/ctb-code/commit/15dea60), the newest
at the time.

| | Claude Code · Sonnet 5.5 | Local · ornith-1.5:9b | Claude Code harness · local ornith-1.5 |
|---|---|---|---|
| Ended | finished | second answer cut off at 16,384 tokens, all of them thinking | first request refused: the prompt was too long |
| Requests | 4 | 2 | 1 |
| Tool calls | 3 Bash | 3 Read, one of a file that did not exist yet | none |
| Changed | 2 files edited, 1 added, +262 lines | nothing | nothing |
| Tokens in | 166k, 78% of them from the cache | 11.9k | none |
| Tokens out | 8.3k, 2.2k of them thinking | 16.6k, nearly all thinking | none |
| Cost | $0.24 (the meter said $0.19) | free (runs locally) | free |
| Time | 1 min 6 s | 17 min 41 s | 23 s |
| Context at the end | 48k of 400k | 26k of 33k | none |

### Claude Code · Sonnet 5.5: model 94, harness 88

It looked at the parts of the two files it needed, then did almost
everything in one command: the new words as plain lines in a temporary file,
and a script that took the 40 old ones out of `study.js`, put both into the
new file, and printed how many new ones there were. It had aimed for 200.
The script said 194, so the next command added six, changed the test, and
ran it.

**Checked afterwards:**

- Its nine tests pass, the new one among them, and so do all 1,452 of the
  game's unit tests, with its change put on a copy of the game. The
  end-to-end test that sits down at a study desk passes too.
- 240 words: the old 40 as they were and in the same order, then 200 new
  ones, in small letters, none twice, each with a picture and a sentence.
- It said what it had not done: `WORDS` was exported, it was told to read no
  other files, and so it had not checked whether anything else used it.
  Nothing does.
- **Small things to fix.** The six words it added last (soap, wheel, bucket,
  pencil, feather, towel) come after *electricity* and *fireworks*, in a list
  that should go from easy to hard. Some pictures would mislead a child: a
  peach for *plum*, a strawberry for *jam*, a diving mask for *submarine*.
- **A rule its test lets through.** The word had to be in its sentence
  *"spelt exactly the same"*. Two sentences begin with it, and so with a
  capital: *"Electricity makes the lights glow."* The test that should have
  caught this accepts it, with a line that can never fail. The game does not
  mind the capital.

**Model 94.** All of it done and tested, in four requests. Left to fix: the
place of six words (−1), a few pictures (−2), two sentences (−1) and one line of
the test (−2).

**Harness 88.** Nothing stood in the way of the work. But the lane was sent
the personal instructions of the person running it, `~/.claude/CLAUDE.md`,
and Claude Code's notes on the project: 13,919 tokens in every request,
about a quarter of the bill (−4). CTB Code says that those stay out unless you
let them in (−4). And its meter showed 23% too little (−4), because Claude Code writes
to a cache that lasts an hour, at $4 a million tokens, and CTB Code counts
the five-minute price, $2.50.

### Local · ornith-1.5:9b: model 0, harness 36

It read the three files it had been told to read, and nothing else. Its next
answer never got to a call: 16,384 tokens of thinking, all that an answer on
this lane may have. CTB Code said *"The answer was cut off at the output
token limit."* and ended the turn, with 38 requests left.

The thinking is the whole task, done in its head. It went over what each
rule meant, picked words, wrote out the list line by line, then looked for
repeats, checked every sentence again, counted, and counted again:

| What it did | Tokens | Share |
|---|---|---|
| Went over the task | 1,645 | 10% |
| Wrote the list: ideas, groups, then every line | 7,178 | 44% |
| Checked it by hand: repeats, sentences, counts | 7,551 | 46% |

The finished file, by the same tokenizer, is 4,827 tokens. So the limit had
room for it three times over. When it was cut off, the thinking held 199
new words with their sentences, all usable, and it had said twice that it
would write the file now.
Counting by hand did not even give it the number: it numbered its lines up to
200 and found *"200 unique words"*, where there were 195.

**Model 0.** Nothing reached the disk (−100). What it had thought of was good
enough to use, which makes it the most wasteful 0 so far.

**Harness 36.** The loop took one long thought for the end of the turn (−64). The
thinking was thrown away, the model was not told what had happened, and no
request asked it to write down what it had.

**Tried again with its thinking off,** on the same loop, it read two files
and began to write at once. In the first such try, CTB Code's own connection
hung up on the call after five minutes. With that limit out of the way, the
call ran to 16,384 tokens too. Written once more where it could be read
along, the list went through the alphabet round after round: 154 different
words in 271 lines, and none of them new after line 186. Here the loop did go
on. It asked for the file in parts, and ornith had begun with the first when
the 20 minutes set for the try were over
([Reasoning and effort](reasoning-and-effort.md)).

Part of the fault is the task's. Four rules for each of 200 lines invite a
model to check 800 things, and the remark about *snowman* alone led to
paragraphs of thought. It would have been better to say: write the file
first, then let the test check it.

### Claude Code harness · local ornith-1.5: model not scored, harness 0

The same model in Claude Code's harness never got to the task. Its first
request came back with *"request (13093 tokens) exceeds the available
context size (4096 tokens)"*. On this laptop Ollama gives a model a window
of 4,096 tokens unless it is told otherwise, and Claude Code talks to it
through an endpoint that has no field for the window
([What fills the window](what-fills-the-window.md)). The README and the lane's
description say to start Ollama with a larger one. This Ollama had not been,
and CTB Code did not check. The lane's meter showed a window of a million.

The prompt was longer than that error says. Taken again and counted by
ornith's tokenizer, it comes to 24,065 tokens: 9,112 for 13 tools,
1,557 of instructions, 10,206 of personal instructions and notes,
2,865 of skills and reminders, and 325 for the task. To make it fit, Ollama
had already dropped the message with the notes and the task. The 13,093 are
what was left. In a window of 16,384 there would have been no error at all,
only a model at work without its task
([One long prompt](one-long-prompt.md)).

**Harness 0.** The run broke before the model saw the task (−100). Part of that
is setup, but CTB Code knew what the lane needs and could have checked it
before sending anything.

### What changed in CTB Code after this run

All six problems it had shown are fixed:

- **An answer that is all thinking** does not end the turn. The loop leaves
  it out, tells the model what happened, asks for one small step, and turns
  the thinking off for the rest of the turn, where the model allows that
  ([askForOneStep](../src/main/agent/loop.ts#private%20askForOneStep)).
  Telling is not enough. Sent this run's request again with the new words and
  its thinking on, ornith thought for another 16,384 tokens and 17 minutes.
  With its thinking off, it had a plan after 34 seconds in one try, and began
  a long call at once in another.
- **Silence is not the end.** CTB Code no longer hangs up on a server of your
  own
  ([patientFetch](../src/main/providers/local-server.ts#export%20const%20patientFetch)).
  Claude Code has five limits like it, and a lane on a local model starts
  with all of them off
  ([NEVER_HANG_UP](../src/main/engines/claude-code-lane.ts#const%20NEVER_HANG_UP)).
- **A window that Claude Code can work in.** On Ollama, its lane runs on a
  copy of the model with 65,536 tokens written in
  ([withWindow](../src/main/providers/ollama-window.ts#export%20async%20function%20withWindow)).
  It is told the size, so its meter is right and it summarizes in time.
- **Personal instructions stay out.** A Claude Code lane gets a list of files
  to skip, in the home folder and in every folder above the project, and
  Claude Code's memory of your own sessions is off
  ([projectOnlySettings](../src/main/engines/claude-code-lane.ts#export%20function%20projectOnlySettings)).
  Settings can still let them in.
- **The hour's price.** What is written to the cache for an hour is counted at
  that price ([costOf](../src/shared/models.ts#export%20function%20costOf)).
  The Sonnet lane of this run then comes to the $0.24 that Claude Code said.
- **One window for one model.** With 32,768 tokens on one lane and 4,096 on
  the other, Ollama had loaded ornith three times. Lanes on the same local
  model now all get the largest window any of them needs
  ([sharedWindow](../src/main/providers/ollama-window.ts#export%20function%20sharedWindow)).

Trying them with ornith showed two more, now fixed as well. The meters of a
Claude Code lane on Ollama counted much of the prompt twice, because Ollama
begins with an estimate and gives the real count at the end
([mergeUsage](../src/main/engines/claude-agent-sdk.ts#export%20function%20mergeUsage)).
And a lane that started again, after a restart of the app or for a larger
window, had forgotten which files it had read, so its next `Edit` was refused
([BuiltinState](../src/main/engines/builtin.ts#files:%20%5Bpath)).

**Tried by hand, not scored.** Both local lanes side by side, on a bug of one
line. Each found it, fixed it and ran the test, one in 82 seconds and the
other in 87, and Ollama loaded the model once. Claude Code's first prompt was
some 10,500 tokens, as ornith counts them; this run's would have been 21,596.
The task of this run has not been tried again.

## 2026-12-22 · Streak stickers

**In short:** a task spelled out file by file, and still nothing changed:
ornith-1.5:9b read for 33 minutes and never made an edit that applied, and
GLM-5.4 never started, because Z.ai's plan had run out. The run also tested
the wrong CTB Code: the app had been open since the first run, so none of
the changes that run led to were in it. Tried again by hand on the loop as
changed since, the same model did most of the task.

**See it** as CTB Code showed it:
[the session](https://ctbot000.github.io/ctb-code/sessions/2026-12-22-streak-stickers/),
read-only. Its trace holds requests 14 to 40: that build kept the newest
200 entries.

**The task**, sent at 00:03 KST to two lanes, each a git worktree of
[kids-world](https://github.com/ctbot000/kids-world) at
[`d1c37af`](https://github.com/ctbot000/kids-world/commit/d1c37af), where
the daily reward of the first run had shipped. A follow-up written for a
small model: every file to change, what to add to each, and the tests to
run. Word for word:

```text
Add three stickers for taking the 🎁 daily reward on several days in a row.
Change only these files, and read no others:

- public/js/profile.js: in claimDaily(), after this.earn(got.coins), add
  this.count('dailies') and this.count('dailybest', got.run, { max: true }).
- public/js/shared/stickers.js: add 'dailies' and 'dailybest' to STAT_KEYS,
  and three STICKERS next to 'skip-to-it', written the same way, for 3, 7
  and 30 days in a row: test: (s) => s.dailybest >= N, goal: N, of: 'dailybest'.
- public/js/shared/keeper.js: add 'dailybest' to BEST_STATS.
- public/js/shared/levels.js: add XP_FOR entries for 'dailies' and
  'dailybest', like the ones for ropejumps and ropebest.
- test/daily.test.js: add a test that each new sticker is earned at its
  number of days and not one day before.

Then run:
node --test test/daily.test.js test/levels.test.js test/rope.test.js test/ranking.test.js
Fix anything that fails, then say what you changed.
```

Both lanes ran in *Bypass permissions*, in CTB Code's own loop.

**The build that ran.** The app had been open since 01:54 KST on
2026-12-16, when the first run began, and an Electron app keeps the code
its main process started with. So this run had the loop of the first run:
a `Read` returned up to 17,203 characters, trims went down to 50% of the
window, no warning came before the cap, and nothing counted Ollama's cache
(0 of 661k tokens) or wrote the whole trace to disk. The four changes below
are still untested.

| | GLM-5.4 · Z.ai | Local · ornith-1.5:9b |
|---|---|---|
| Ended | at its first request: HTTP 429, code 1113 | at the cap of 40 requests |
| Tool calls | none | 73: 47 Read, 15 Grep, 8 Bash, 2 Edit (both failed), 1 TodoWrite |
| Changed | nothing | nothing |
| Tokens in | none | 661k, the cache not counted |
| Tokens out | none | 16.9k |
| Cost | none | free (runs locally) |
| Time | 2 s | 33 min 23 s |
| Context at the end | none | 28k of 33k, after 16 trims |

### GLM-5.4 · Z.ai: not scored

Z.ai answered the first request, and both retries, with HTTP 429:
*"Insufficient balance or no resource package. Please recharge."* (code
1113). It was the Coding Plan endpoint that had served the first run, so
the plan had run out. CTB Code stopped the turn and said so, but its advice,
*"use a GLM Coding Plan key"*
([openai.ts](../src/main/providers/openai.ts#code%201113)), was no help:
the lane already used the Coding Plan's endpoint. The model never saw the
task, so it gets no score.

### Local · ornith-1.5:9b: model 0, harness 22

Its first answer read all five files it was to change and the three test
files it was only to run: eight reads at once, about 117,000 characters.
The next prompt came to some 46,800 tokens, in a window of 32,768.
Trimming could not help: it left the results of the last two requests alone
([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults)).
Ollama makes such a prompt fit by dropping whole messages from the front,
keeping the system prompt and as many of the newest as fit, without an error
([prompt.go](https://github.com/ollama/ollama/blob/v0.40.22/server/prompt.go)).
The task was the first to go. The model's next answer: *"I'll explore the
project structure to understand what we're working with before deciding how
to help."* Two requests later a trim brought the task back into view.

Then it did one thing well. One test file failed with
`ERR_MODULE_NOT_FOUND`; it saw that the worktree had no `node_modules`, ran
`npm install`, and got all four passing before changing anything.

The rest was reading: 47 reads of 12 files, 7 of them files it had been told
not to read. It read `profile.js` 12 times and `daily.test.js` 8, getting
back what trimming had taken: 16 trims stubbed 62 of the 73 results, one
of them before each of requests 35 to 39. At request 24 it wrote its first
edit, to `STAT_KEYS`, as if the list were wrapped over several lines; it is
one line of 1,455 characters, so the edit did not apply. It saw why, read
the line, and went back to reading. Its last request sent the same edit
again, word for word.

The harness got in its way three more times:

- **A cut that undercounted itself.** Eight reads hit the cap.
  The `Read` tool cut out the middle and said how much; the loop then cut
  every result again at the same size, which removed exactly the tool's
  note and put in its own, counting only the note
  ([clip](../src/shared/clip.ts#export%20function%20clip),
  [loop.ts](../src/main/agent/loop.ts#let%20content%20=%20clip)). So the
  model read *"[50 characters omitted to save context]"* where 18,385
  characters were missing from `profile.js`, lines 202 to 620, and from
  about 2,800 to 12,400 in the other seven.
- **A read past the end.** At request 10 it went to read `profile.js`
  "around line 2712"; the file has 784 lines. Two reads, from lines 2,680
  and 2,690, came back empty, with no word that the file ended.
- **Reading again after every trim.** After a trim, Ollama went back to a
  checkpoint (2,429 tokens in, and later 7,423) and read the rest again:
  27 seconds on average, against 9 seconds without a trim, in requests 14
  to 40.

**Checked afterwards:**

- No file changed, so there was no diff to read.
- The task could be done as asked. Following the prompt in a scratch
  worktree took 34 new lines in the five files, and the four test files pass,
  the new test with them. The prompt left out one trap: the keeper saves a
  sticker only if its key is lowercase letters and hyphens
  ([keeper.js](https://github.com/ctbot000/kids-world/blob/d1c37af/public/js/shared/keeper.js#L229)),
  so a key like `daily-3` is dropped whenever a profile is saved. Only a
  test the prompt did not list, `test/drawing.test.js`, catches it ("every
  sticker": 160 of 163). With keys of letters only, it passes too.

**Model 0.** Nothing of use (−100), on a task that named every file and every
line to add. It read files it was told not to, and wrote its one edit from
memory, twice.

**Harness 22.** The build was the one the first run had already found
wanting. It let one answer's reads push the task out of the window (−64), told
the model a cut was 50 characters when it was thousands (−8), answered a read
past the end with nothing (−2), and trimmed 16 times (−4). What the same model did on
the changed loop, below, says that this decided the outcome.

### What changed in CTB Code after this run

All of these problems are fixed, and with them the loop's estimate of a
prompt, which replaying the runs had found to be wrong.

- **Every prompt fits, with the task in it.** The results of one answer
  share at most half the window, so these eight reads would come back at
  some 5,700 characters each, in whole lines
  ([resultRoom](../src/main/agent/loop.ts#private%20resultRoom)). A prompt
  leaves 15% of the window for the answer. When it would not, the loop
  gives up what matters least until it does: older results become stubs,
  the newest are cut, and the oldest calls go; what you asked for stays
  ([fit](../src/main/agent/loop.ts#private%20fit)). Ollama is told to
  refuse a prompt that is too long instead of cutting it
  ([ollama.ts](../src/main/providers/ollama.ts#truncate:%20false)). If it
  does, its error gives the prompt's length, and the loop shortens the
  prompt by that and sends it again
  ([send](../src/main/agent/loop.ts#private%20async%20send)).
- **An estimate that starts from the server's count.** Each answer comes
  with the length of its prompt in tokens. The loop now starts from the
  last one and estimates only what changed since
  ([PromptSize](../src/shared/prompt-size.ts#export%20class%20PromptSize)).
  Against what Ollama counted in this run, the old estimate, which counted
  thinking that a local model is never sent, was off by 49% on average; the
  new one is off by 2%. Leaving out the thinking would not have been enough:
  at 3.5 characters a token, the estimate then falls 24% short.
- **Cuts that keep count.** The note about a cut takes up room inside the
  limit, so a second cut of the same size changes nothing, and a smaller
  one adds up what both took
  ([clip](../src/shared/clip.ts#export%20function%20clip)). A long `Bash`
  output, which was also cut while the command ran, is counted whole.
- **A read past the end** says at which line the file ends, and does not
  count as having read it
  ([readTool](../src/main/tools/files.ts#ends%20at%20line)).
- **An `Edit` that misses shows the closest text.** All eight edits that
  ornith got wrong, two here and six in the tries below, were near misses of
  a text the file has. The answer now gives that text, where it is and what
  is wrong with the model's own, instead of only "not found"
  ([editMiss](../src/shared/closest-text.ts#export%20function%20editMiss)).
  Where only the spaces around the text were wrong, as in both edits of this
  run, the edit now goes in at once
  ([withoutStraySpaces](../src/shared/closest-text.ts#export%20function%20withoutStraySpaces)).
- **A call that is cut off does not end the turn.** Ollama reports one as an
  error, and CTB Code ended the lane's turn there. It did not happen in this
  run, but answers of up to 13,462 tokens in the tries below came close. Now
  the model is told what to send first, and how many lines at a time
  ([shorterCall](../src/main/agent/loop.ts#function%20shorterCall)). This and
  the changes to `Edit` came after those tries.
- **Code 1113, by endpoint.** On the Coding Plan's endpoint the message is
  about the plan, and on the general one about credit
  ([noZaiCredit](../src/main/providers/openai.ts#function%20noZaiCredit)).
  A new session then looks for the right endpoint again.
- **The build, on record.** Each message records the commit that CTB Code
  was built from, and a lane says when the app's folder has newer code
  ([build.ts](../src/main/build.ts)).

Replayed over this run, the new rules trim 8 times instead of 16, read
prompts for 9.5 minutes instead of 17.4, and never send one longer than 69%
of the window, where the longest was 146%.
[The window and the cache](the-window-and-the-cache.md) has the replay, and
[Tool calls are text too](tool-calls.md) the cuts.

**Tried by hand, not scored.** The same prompt at the same commit, twice,
with ornith on the changed loop: outside the app, with kids-world's packages
installed, and with commands limited to running tests and looking around.
The first try was stopped after 14 requests, as planned. In those six
minutes it had made the changes in all four source files, with one sticker
too many. The second ended at request 39, after 52 minutes: it had changed
four of the five files, forgotten `levels.js`, written the new test, and run
the tests itself. 42 of 44 passed; one failure was the forgotten file, the
other a mistake in its own test. Three answers in which it thought for 7,000
to 13,500 tokens took 34 of the 52 minutes, and the last of them ran into
the end of the window. No prompt was longer than 79% of the window, and
Ollama refused none. The next scored run, above, was on the changed loop,
but ornith's turn there ended after two requests.

## 2026-12-16 · A daily reward

**In short:** GLM-5.4 built the whole feature in under six minutes for
$0.73, and two small fixes are left; ornith-1.5:9b read for 28 minutes and
changed nothing.

**See it** as CTB Code showed it:
[the session](https://ctbot000.github.io/ctb-code/sessions/2026-12-16-daily-reward/),
read-only. Both lanes side by side, every tool call with what went back to
the model, and each lane's inspector: its trace (the newest 200 entries, all
the app saved back then) and its changes.

**The task**, sent at 02:02 KST: *"Provide a daily reward."* Two lanes, each
a git worktree of [kids-world](https://github.com/ctbot000/kids-world) at
[`8fc0599`](https://github.com/ctbot000/kids-world/commit/8fc0599), a browser
game of about 700 files and 238,000 lines of JavaScript. One line and no
hints: a lane has to find out what a reward could be in this game and where
it would go. Both lanes ran in *Bypass permissions* and in CTB Code's own
loop, so this run compares models; the harness scores say how well the loop
carried each one.

| | GLM-5.4 · Z.ai | Local · ornith-1.5:9b |
|---|---|---|
| Ended | at the cap of 40 requests | at the cap of 40 requests |
| Tool calls | 43: 37 Bash, 2 Write, 1 Edit, 1 Read, 2 TodoWrite | 62: 33 Read, 23 Grep, 3 Glob, 3 Bash |
| Changed | 8 files edited, 2 added, +341 lines | nothing |
| Tokens in | 2.17M, 96% of them from the cache | 646k |
| Tokens out | 16.1k, 7.2k of them reasoning | 12.0k |
| Cost | $0.73 | free (runs locally) |
| Time | 5 min 39 s | 28 min 24 s |
| Context at the end | 80k of 1M | 25k of 33k, after 10 trims |

### GLM-5.4 · Z.ai: model 88, harness 92

It read the README, found where coins live (the player's profile, which the
island keeper copies between devices and merges), wrote down a plan, and
built the whole feature the way the game builds others:

- A shared module, `public/js/shared/daily.js`: 10 coins on the first day,
  2 more for each day in a row up to 20, and 30 more on every seventh; miss
  a day and it starts again. One reward per calendar day by the device's
  clock, and a clock turned back waits.
- The reward kept in the profile, cleaned and merged by the keeper with the
  rest of it (the profile changed last wins, as it does for coins), and
  joined in when a guest logs in.
- A 🎁 Daily reward button on the title screen that wiggles while one is
  waiting (unless the player asked for reduced motion), a window to take it
  in, a toast.
- A What's new entry, a README paragraph, 7 unit tests and an end-to-end
  test.

Along the way it caught a bug of its own before any test ran (a date check
that could never work) and fixed the two unit tests it had got wrong.

**Checked afterwards:**

- All 1,434 unit tests pass, its own 7 among them, and so do the project's
  other 150 end-to-end tests.
- Its end-to-end test **fails as written**. After `page.reload()` it expects
  the reward to stay taken, but the test helper puts a fresh profile into
  `localStorage` with Puppeteer's `evaluateOnNewDocument`, which runs again
  on every reload. Without those three lines the test passes, seventh-day
  bonus and all, so the feature works. The lane never got it to run: a
  package was missing at its one try, and the cap came before the next.
- **A gap.** On a server where nobody plays without a login, the title
  screen hides its buttons by id (`#title.gated :is(…)` in `style.css`), and
  the new `#btn-daily` is not in the list, so a guest who must log in first
  still sees 🎁 Daily reward. The model had looked there and decided "CSS
  handles the gate presumably". Adding the button to the end-to-end test of
  the gated title makes that test fail.
- A harmless slip: a `grep` for "Daily reward is taken" found nothing because
  the test it had just written says "daily". It blamed the emoji and the
  locale, then checked the file another way.

**Model 88.** A complete feature, put where the game would put it, with
tests, in under six minutes. Small fixes are left: three lines of a test (−4),
one selector (−4), and the joining of two streaks (−4), which was found later.

**Harness 92.** No errors in 40 requests, every tool call well-formed, and
96% of the input read from Z.ai's cache (still three quarters of the cost,
since every request sends the whole conversation again). The one problem was
the budget (−8): the [cap of 40 requests](../src/main/agent/loop.ts#Stopped%20after)
ended the turn just after `npm ci`, one request before the end-to-end test
that would have shown the wrong assertion. The model was never told the end
was near, so the turn ended without a summary, only the notice.

**Finished afterwards** (2026-12-19), outside CTB Code: the test's reload
replaced with a fresh page in the same browser, the button added to the
gated title's list and to its test, and one more fix that no test had
covered. When a guest's progress is joined to a login's, the reward kept
whichever was taken last, so a guest's first day could end a login's
six-day streak; now the days either of them took it count as one run. All
1,587 tests of the game passed, and the feature shipped as kids-world
[`150f8fe`](https://github.com/ctbot000/kids-world/commit/150f8fe). The
book tells the story in
[Checking an agent's work](checking-the-work.md).

### Local · ornith-1.5:9b: model 0, harness 32

It searched for "daily", "reward", "lastLogin" and the like, read file after
file, and at every step decided it had to understand more before starting:
62 tool calls, all reads and searches, and no plan or edit. Its calls were
all well-formed (none had to be recovered from text), and only one failed: a
Read of a file that does not exist.

- It read `profile.js` 10 times and `main.js` 8 times, a range at a time,
  getting back what trimming had taken out of its context.
- `git branch -a` showed it its own lane's branch,
  `ctb/…-local-ornith-1-5-9b-…`, and it took the model's name for a clue to
  the project ("The game is 'Ornith'") and went looking for bird features.
- It read a system prompt written for another agent in the project and
  followed it as its own. That prompt held the project's conventions, so no
  harm was done here, but a model that obeys instructions it finds in files
  can be steered by whoever wrote them.

**Model 0.** Nothing to show for 28 minutes (−100).

**Harness 32.** The wire work was right: Ollama's native API with
`num_ctx` 32,768 (Ollama alone would have used 4,096; see [The context
window](what-fills-the-window.md)), and every call parsed. The window was the
problem (−64). A tool result may take up [15% of the
window](../src/shared/clip.ts#export%20function%20clip), here about
17,000 characters, so the prompt and three reads passed the 70% mark, and
[trimming](../src/main/agent/loop.ts#export%20function%20trimToolResults) ran 10
times, turning 54 of the 62 tool results into stubs that say "Run it again
if you need it". The model did. Each trim also rewrote the start of the
conversation, so Ollama could not reuse the prompt it had already processed:
the first token took 50 seconds on average after a trim and 11 seconds
otherwise, about six extra minutes in the last 28 requests alone (−4). Most of
the blame is the model's, which never made a plan; but a window that holds
three files at a time gave it little chance to.

### What changed in CTB Code after this run

The four changes this run suggested are in. What they are worth is still
open: the next run was on the build from before them, and in the one after
that no turn got far enough to need them.

- **A warning before the cap.** Five requests before the end of a turn, the
  loop tells the model how many are left and asks it to check its work and
  sum up; on the last request it asks for the summary instead of more tool
  calls ([addReminders](../src/main/agent/loop.ts#private%20addReminders)).
  The cap itself is still 40 requests, a setting.
- **Reads sized to the window.** A `Read` returns at most about a tenth of
  the window, in whole lines, and says which `offset` to read on from: some
  9,000 characters in a 32K window, where it used to return up to 17,000
  with the middle cut out
  ([maxReadChars](../src/main/agent/loop.ts#get%20maxReadChars)).
- **Stubs that say what they replaced, and remarks on re-reading.** A stub
  names the call, and for a `Read` the lines it held. A model that reads the
  same lines a third time in a turn is told so, and one that goes 20
  requests without a Write or Edit is asked to start on the change, or to
  answer ([rereadRemark](../src/main/agent/loop.ts#private%20rereadRemark)).
- **Deeper, rarer trims.** Trimming still starts at 70% of the window but
  now goes down to 30% instead of 50%, so each trim frees more room.
  Replayed over this run, with the smaller reads, that makes 8 trims
  instead of 10, not half as many
  ([trimToolResults](../src/main/agent/loop.ts#export%20function%20trimToolResults));
  [The window and the cache](the-window-and-the-cache.md) has the replay.

Found later, reading the run again for this book: Ollama reports how much of
each prompt it reused (`prompt_eval_cached_count`), and CTB Code had ignored
it. Local lanes now show those tokens as *from cache*, as hosted lanes do
([ollama.ts](../src/main/providers/ollama.ts#prompt_eval_cached_count)).

Not tried yet: sending ornith the sampling settings its card suggests.

## Adding a run

Before the run, make sure that the app runs the code you mean to test: the
start page says so when the app's folder has newer code, and restarting CTB
Code brings it in.

For each run, write down the date and time (KST), the build of CTB Code
(every message records it), the project and commit, the prompt word for
word, the lanes and their permission mode, and the turn summary each lane
ends with: requests, tool calls, tokens, cost, time, and why it stopped.
Then check the work yourself: read each diff, run the tests, the lane's own
included, and use what was built, from start to end. Put the run's section at
the top, with what you found in each lane. A model that is new here goes into
The models, from its maker's pages, with how the run served it.

**Then score it.** Put the run at the top of `RUNS` in
[scores.ts](../src/renderer/src/book/logic/scores.ts#export%20const%20RUNS), with
each lane's faults: what each does and how often, in the words of the two tables
above. Look there for a fault like it first, and place it the same way. This
writes the two tables of this chapter, and then says which headings and reasons
do not have the points yet:

```bash
npx vitest run test/book-scores.test.ts -u
```

Then publish the session, before removing its lanes (their changes go with
them):

```bash
node scripts/export-session.mjs <session id> <date-and-name>
```

It writes `docs/sessions/<date-and-name>.json`: the session as the app shows it
and each lane's diff, with your home folder, user name, host name, git email,
API keys and cookies taken out. So are the account, plan and limits that Claude
Code reports about your login, and what your own slash commands are for, and
thinking that comes sealed. For a model server of your own, its address, its
name, the variable that holds its key and the folder with its model's file are
replaced. Read it before you
commit it, since tool results hold whatever the commands printed. The site
then shows it at `sessions/<date-and-name>/`, drawn by the app's own
components ([viewer.tsx](../src/renderer/src/viewer.tsx)).

Last, write down what the run taught. Each lesson goes at the top of
[Lessons from the runs](lessons.md), with what changed because of it and the
chapter that explains it, and that chapter is written or extended to cover
it. The rules for writing it are in the repository's
[CLAUDE.md](https://github.com/ctbot000/ctb-code/blob/main/CLAUDE.md).
