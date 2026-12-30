# The next token

A language model does one thing: given the tokens so far, it scores every
token in its vocabulary for how likely it is to come next. To write an
answer, something outside the model picks one token from those scores,
appends it, and asks again. A 500-token answer is 500 of these steps, each
one reading everything before it.

## What the model gives back

Ollama can return the model's scores as probabilities. These came from
ornith-1.5:9b, the local model of the first scored run, for three
unfinished sentences about the feature that run built (the top candidates,
`·` for a space):

**"You get 10 coins on the first day and 2 more for each day in a …"**

| `·row` | `·` | `·month` | `·week` | `·certain` | `·new` |
|---|---|---|---|---|---|
| 55.2% | 13.0% | 11.3% | 4.5% | 1.8% | 1.6% |

**"Miss a day, and your run starts again from …"**

| `·scratch` | `·the` | `·zero` | `·` | `·square` | `·day` |
|---|---|---|---|---|---|
| 34.7% | 31.8% | 17.5% | 4.0% | 1.6% | 1.1% |

**"A daily reward gives the player ten …"**

| `·(` | `·percent` | `·gold` | `·times` | `·free` | `·coins` |
|---|---|---|---|---|---|
| 17.3% | 7.1% | 5.6% | 5.4% | 5.3% | 4.0% |

The first is nearly settled. The second is a close race between three good
endings. The third is wide open, and the word a person would expect,
*coins*, is sixth. None of them is ever certain: every token in the
vocabulary gets some share, however small.

## Picking one

Always taking the top token is **greedy** decoding. Given a comment that
describes the reward and the start of a function, ornith wrote
` 10 + (day - 1) * 2;` and closed the function this way. Most of its steps
were over 97% sure; the first, a space or `·day`, was 71.6%.

```widget token-walk
ornith-1.5:9b writing a line of code greedily, one token at a time: at each
step, the five likeliest tokens and the one it took.
```

Greedy decoding is repeatable, but it tends to loop and repeat itself, so
most setups draw by chance instead, with three settings shaping the draw:

- **Temperature** sharpens or flattens the scores before the draw. Below 1,
  the likely tokens get likelier; above 1, the unlikely ones get a better
  chance. At 0 the draw becomes greedy.
- **top_k** keeps only the *k* likeliest tokens.
- **top_p** keeps the fewest tokens whose shares add up to *p*. For the
  second sentence, a top_p of 0.9 keeps six candidates: 34.7 + 31.8 + 17.5 +
  4.0 + 1.6 + 1.1 is just over 90.

Ollama uses temperature 0.8, top_k 40 and top_p 0.9 unless a model or a
request says otherwise ([its documentation](https://docs.ollama.com/modelfile)).
ornith's model card suggests temperature 0.6, top_p 0.95 and top_k 20 for
coding. Those are the settings its makers measured it with. The run used
Ollama's, and trying the card's is still on the list.

Ollama applies them in a fixed order: top_k first, then temperature, then
top_p ([its sampler](https://github.com/ollama/ollama/blob/v0.40.22/mlxrunner/sample/sample.go)).
top_k shares the draw among the *k* likeliest, which makes each share
larger, and a temperature of 0.8 makes the likely ones likelier still. So at
Ollama's defaults, the second sentence keeps three candidates, not six.

```widget next-token
The model's real scores for the three sentences, shaped the way Ollama
shapes them. Move the settings and watch which tokens can still be drawn,
then draw one, or a hundred.
```

## Why the same task gives different runs

Because every token is drawn, two runs of the same prompt part ways at the
first token where the draw goes differently. In an agent, one different
token early on can mean another file read, and everything after it
changes. One run is one sample. The [scorecard](scorecard.md)
scores each lane on one run, so a 4 or a 1 there says what happened, not
what always happens. [Five runs of one
model](comparing-models.md#one-model-five-runs) show how far apart they can be.

On a hosted service, even a temperature of 0 does not make a run
repeatable. Your request is computed together with other people's, and the
arithmetic of one batch is not exactly that of the next, so the scores
themselves can differ slightly from one request to another.

## A slip that comes back

What stands in the prompt makes itself likelier to be written again, and more so
each time it is repeated
([Xu and others, 2022](https://arxiv.org/abs/2206.02369)). That goes for a
model's own slips. In a turn
[on another computer](a-model-on-your-computer.md), Qwen4-35B-A3B gave a test a
Korean title: *with the same seed, the same order of problems*. For *seed* it
wrote 시ード. The word is 시드: its second half had come out in Japanese letters.

It saw the slip, and set out to mend it. Most of the next 14 requests, of the
turn's 40, went into that. In six of them it wrote the title anew, and each time
the slip was back. By then the wrong word stood in its prompt 17 times. In the
end it gave the test another title, which makes no sense.

It knows the word. When it searched the file for 시드, it spelled it right. Asked
for the word outside the turn, it was right 12 times out of 12, and four of those
were to mend that very line. But with the turn's prompt in front of it, sent
again five times, it wrote the title twice, and both had the slip.

In the eighth run it happened to Qwen again. In a Korean comment it had written *them* in
Chinese, 它们. It saw that, and wrote the line anew in three requests, each time with the Chinese
word in it. Then it tried one version after the other in a single script, 24 of them. In 21 the
word was Chinese, and in two it was English. The last one leaves that half of the sentence out,
and is clean. Slips like this one took ten of the turn's 40 requests.

So when an agent makes one slip over and over, another try helps little. Saying it without
that word helps. So may a new session, since none of the old tries are in its prompt.

## How an answer ends

The vocabulary has special tokens that are not text. One of them means
*end of message*. A model trained to chat learned to write it when its
answer is done, and the server stops there. The other way to end is to run
out. In the runs, CTB Code asked for at most 16K tokens an answer from ornith
and 32K from GLM, and an answer that reaches its limit is cut off. The response
says which happened. Ollama reports `stop` or `length`, and
[Wire formats](wire-formats.md) lists what each API calls them.

## Thinking is tokens too

A reasoning model writes its reasoning before its answer, one token at a
time, like everything else. ornith's chat template opens each answer with a
`<think>` tag for this, and GLM-5.4 sends its reasoning in a field of its
own. Reasoning often makes the answer better. It is never free: it takes
the same time to write as any other text, and it is billed as output. In
the first run, 7.2k of GLM's 16.1k output tokens were reasoning, at the low
effort CTB Code asks it for. [Reasoning and effort](reasoning-and-effort.md)
looks at what it buys.

## Try it

- In a lane's Trace tab, the request body shows what the lane sent. For an
  Ollama lane, `options` holds the window (`num_ctx`) and the most tokens
  to write (`num_predict`). There are no sampling settings, so Ollama's
  defaults apply.
- Run the same task twice in two lanes with the same model. Where do the
  transcripts first part ways?
- The prediction section of [LLM Internal](https://ctbot000.github.io/llm-internal/)
  lets you move the temperature, top_k and top_p over a whole vocabulary
  and watch the candidates change.
