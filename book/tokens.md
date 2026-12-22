# Tokens

A language model never sees letters or words. Before your text reaches it,
a **tokenizer** cuts it into pieces from a fixed list, the model's
**vocabulary**. The model reads those pieces, called **tokens**, and writes
new ones. Each token is just a number: its place in the vocabulary.

Everything about an agent is counted in tokens: how much fits in one
request, how long an answer takes, and what it costs.

## What a token looks like

You can watch tokens arrive. A model streams its answer as it writes it,
usually one token per chunk, and CTB Code's Trace tab keeps every chunk. In
the [first run on the scorecard](../docs/10-scorecard.md), GLM-5.4 began the
reasoning of its last answer with these chunks (`·` marks a space):

`No` `·node` `_modules` `.` `·Install` `·deps` `·(` `npm` `·ci` `)` … `·--`
`no` `-a` `udit` `·--` `no` `-f` `und`

Common words are one token each, and the space before a word is part of its
token: `·Install`, `·deps`. Rarer strings come apart. `node_modules` is two
tokens, `·node` and `_modules`, and the flag `--no-audit` is four. In the same
run the local model, ornith-1.5:9b, wrote *codebase* as `·code` + `base` and
*server-side* as `·server` + `-side`.

```widget token-stream
Each lane's last answer in the run, replayed chunk by chunk in the order it
streamed: its reasoning, its words and its tool call.
```

## Counting them

Each model has its own tokenizer. Ollama counts the tokens of any text with
the local model's tokenizer, and these are its counts for ornith-1.5:9b:

| Text | Characters | Tokens |
|---|---|---|
| `The cat sat on the mat.` | 23 | 7 |
| `고양이가 매트 위에 앉았다.` (the same, in Korean) | 15 | 8 |
| `node_modules` | 12 | 2 |
| `npm ci --no-audit --no-fund` | 27 | 10 |
| a line of the game's code, from the run | 86 | 26 |
| `🎁` | 1 | 3 |
| `strawberry` | 10 | 3 |
| `·strawberry`, with the space before it | 11 | 1 |

English prose and code both come to about 3.3 characters per token here.
What a coding agent reads is denser: file contents with line numbers and
command output came to 2.8 in the scored runs, by ornith's tokenizer. That
is what CTB Code guesses for text no server has counted yet
([CHARS_PER_TOKEN](../src/shared/loop-limits.ts#export%20const%20CHARS_PER_TOKEN)).
Korean is about two characters per token, because this vocabulary holds
whole Korean syllables and words. The emoji is three tokens. It is four bytes in UTF-8, and
the vocabulary has no single piece for it.

The last two rows are the strangest. *strawberry* is one token after a
space and three without one, as at the start of a text. The tokenizer
learned `·strawberry`, space and all, as one piece; without the space, the
word has to be put together from three. This is also why a model can miscount the letters in a word: it never
saw the letters, only the token.

```widget tokenizer
Type anything to see it cut into tokens. The page counts with two of
OpenAI's published vocabularies, and shows ornith's own count for the
examples above.
```

## Where the vocabulary comes from

ornith's vocabulary has 248,320 tokens. Its tokenizer uses **byte-pair
encoding**, which Ollama labels `gpt2`. Before training, it starts from
single bytes and keeps merging the pair that appears most often in a large
body of text, until the vocabulary is full. Frequent strings end up as one
token. Anything else, in any language or script, can still be written from
smaller pieces and, at worst, from single bytes. To see the seams fall as
you type, try the tokenizer in
[LLM Internal](https://ctbot000.github.io/llm-internal/), an interactive
explainer with a real byte-pair tokenizer trained in the page.

Each model has a vocabulary of its own, so the same text can come to a
different number of tokens in each. The token totals of two lanes are never
quite the same measure.

## Why everything is counted in tokens

**The window.** The most a model can take in at once is a number of tokens:
GLM-5.4 takes 1M and ornith-1.5:9b 256K. In the run, ornith ran with 32K,
because a window costs memory ([The window and the cache](the-window-and-the-cache.md)).

**Time.** A model writes one token after another. On the laptop in the run,
ornith wrote about 12.6 tokens a second. A 500-token answer is 40 seconds of
waiting.

**Money.** Hosted models charge per million tokens, and charge separately
for what you send and what comes back. At GLM-5.4's prices, every million
tokens sent costs $1.40, or $0.26 if the provider has them cached, and every
million written costs $4.40. In the run, GLM sent 2.17M tokens and wrote
16.1k, for $0.73 ([One long prompt](one-long-prompt.md) explains why it
sent so many).

## Tokens you never typed

A request holds far more than your words. The model reads special tokens
that mark who is speaking, the instructions and tool schemas the agent adds,
and every earlier message ([One long prompt](one-long-prompt.md)). A
reasoning model also writes tokens you may never read: 7.2k of GLM's 16.1k
output tokens in the run were reasoning. They took time, and they were
billed like the rest.

## Try it

- Open a lane's inspector, pick **Trace**, and open a response. The raw
  stream shows each chunk as it came: a `data:` line for GLM, a JSON line
  for Ollama.
- Under each lane's name, the meters show tokens in and out for the turn.
  Compare two lanes that did the same task.
- Read the [recorded session](https://ctbot000.github.io/ctb-code/sessions/2026-12-16-daily-reward/)
  in your browser, to see the same streams without running anything.
