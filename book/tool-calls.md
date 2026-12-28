# Tool calls are text too

A model can only write. The harness around it offers it tools, reads its
requests to use them, carries them out, and tells it what happened
([What a coding agent is](what-is-a-coding-agent.md)). Every one of those steps
is text going in or out of the model. This chapter is about how a model uses
any tool at all. The next one, [Tools](tools.md), is about those of CTB Code.

## Offering a tool

A tool is offered as a **schema**: a name, a sentence on what it does, and
the parameters it takes, in JSON Schema. CTB Code's `Read`, for example,
takes a `file_path` and, optionally, an `offset` and a `limit` in lines. The
schemas go into every request. With ornith-1.5:9b, the chat template writes
them into the system message, inside `<tools>` tags, together with
instructions on how to call them ([One long prompt](one-long-prompt.md)
shows the text).

They are paid for like everything else in the prompt. CTB Code's eight tools
take about 1,800 tokens, so a 40-request turn sends some 70,000 tokens of
tool schemas, most of them from the cache.

## Asking to use one

To use a tool, the model writes a call in the format its training taught
it. ornith writes XML-like tags:

```text
<tool_call>
<function=Read>
<parameter=file_path>
public/js/shared/stickers.js
</parameter>
</function>
</tool_call>
```

Other models use other formats. The server knows its model's format, finds
the call in the text, and hands it to the harness as structured data. Over
Ollama's API, the same call arrives as JSON:

```json
{ "function": { "name": "Read", "arguments": { "file_path": "public/js/shared/stickers.js" } } }
```

A hosted API such as GLM-5.4's streams the call's arguments in pieces as the
model writes them ([Wire formats](wire-formats.md) shows how).
Either way, the harness sees a request, not an action. Nothing has happened
yet.

## Carrying it out

The harness now decides. It checks the call against its schema, asks
whether it is allowed ([Permissions](permissions.md)), runs it, and appends
the result to the conversation. The model sees the result at the start of its
next request: with ornith, inside `<tool_response>` tags in a user message.
Then it writes again, perhaps another call. That is one round of
[the agent loop](the-agent-loop.md).

```widget tool-call-flow
One call from the run, step by step: offered, written, parsed, carried out
and returned.
```

A model may ask for more than one call in a single answer. In the first
scored run, several of ornith's answers held two: a `Read` and a `Grep`. The
harness runs them and sends all the results back together. That is easy to
forget when only one call is on your mind. In step mode, where each call waits
for you, two `Read`s in one answer used to stop CTB Code's lane for good: only
the later one could be let through. Now they wait one behind the other
([pauses](../src/main/lane.ts#private%20pauses)).

## When the text is not quite a call

A call is text the model wrote, so it can be written wrong: a tag left
open, a parameter misspelled, JSON in place of the expected format. A small
model, or one served with the wrong template, may write this:

```
I'll read the file first.

{"name": "Read", "arguments": {"file_path": "math.js"}}
```

The server then finds no call at all and passes the text on as if it were an
answer. Without help, the loop would see no tool call and end the turn. So CTB
Code looks for calls written in other common formats in such answers and runs
them, with **from text** on the card
([text-tool-calls.ts](../src/main/providers/text-tool-calls.ts)). It takes only
tools that were offered, and only JSON that is valid. At broken JSON it does
not guess: a call that is half repaired could edit the wrong file.

```widget call-parser
Text in, calls out: a parser for ornith's format, and CTB Code's own
recovery for calls written as JSON. Try the examples, or edit the text.
```

In the first scored run, it was never needed. All 43 of GLM-5.4's calls
and all 62 of ornith's arrived well-formed.

## When the result is not quite true

A result is text too, and the model believes it: it cannot see the file,
only what came back. So every step that touches a result has to keep it
true, and the second scored run found two that did not.

- **A cut that undercounted itself.** A result too long for the window is
  cut in the middle, with a note that says how much is missing
  ([clip](../src/shared/clip.ts#export%20function%20clip)). CTB Code's
  `Read` cut the result to fit, and then the loop cut every result again at
  the same size ([loop.ts](../src/main/agent/loop.ts#let%20content%20=%20clip)).
  The first cut's note made the text just over the limit, so the second cut
  took out exactly that note and put in its own. ornith read *"[50
  characters omitted to save context]"* where 18,385 characters, lines 202
  to 620 of `profile.js`, were missing.
- **An empty answer.** Asked for line 2,680 of a file of 784 lines, `Read`
  returned nothing at all, not even that the file had ended. The model
  asked again from line 2,690, and got nothing again.

```widget double-clip
What ornith read of each file the run cut, and the note the model was left
with. Then a result of any length, cut by the tool and again by the loop:
as in the run, and as CTB Code does it now.
```

Both are fixed. A cut's note now takes up room inside the limit, so cutting
again at the same size changes nothing, and cutting shorter adds up what
every cut took. A read past the end says at which line the file ends
([readTool](../src/main/tools/files.ts#ends%20at%20line)). The rule behind
both: a result has to say what it leaves out, and go on saying it, whoever
cuts it next.

## When the call is not quite true

The model's own part in a call has to be exact too. An `Edit` names the
text to replace, and it must match the file character for character. In
that run ornith made one edit, to a list it remembered as wrapped over
several lines; the file has it as one line of 1,455 characters. The tool
said that the text was not found, and to read the file again and copy it
exactly. The model read the line, then went on reading other files, and in
its last request sent the same edit again, word for word.

In two later tries at the same task, six more of its edits failed. All
eight were near misses. Four had the right words, with two spaces before
them that are not there. Two began with "..." for what the model had left
out. One had its spaces inside a line wrong, and one was a line put
together from two others. "Not found" was true each time, and no help.

So now the tool looks at what the file has instead. Where only the spaces
around the model's text are wrong, and the text itself is in the file
exactly once, there is nothing left to guess: the edit goes in without them
([withoutStraySpaces](../src/shared/closest-text.ts#export%20function%20withoutStraySpaces)).
Four of the eight would have. The others are refused, but the model is shown
the closest text in the file, and what is wrong with its own
([editMiss](../src/shared/closest-text.ts#export%20function%20editMiss)):

```widget edit-miss
An edit that missed, the closest text in the file, and what the model is
told about it, then and now.
```

The closest text is the one with the fewest characters to change, add or
leave out, not counting spaces and line breaks. The
[approx-string-match](https://github.com/robertknight/approx-string-match-js)
library finds it. Out of 4,400 pieces of two code bases with words changed,
dropped or made up, it led back to the right place for 95%; out of 5,000
pieces of other files, it called 2% close. That is good enough to show, but
not to change a file by: a tool that guessed might change the wrong place.

Does it help a small model? At first the tool only showed the closest text,
whatever was wrong. ornith was put back at four of these misses, five times
each, told "not found" or shown the text, and let go on with the real tools
for up to five requests:

| | "Not found" | Shown the closest text |
|---|---|---|
| The next request got the edit in | 1 of 20 | 10 of 20 |
| Within five requests | 16 of 20 | 18 of 20 |
| Time, on average | 67 s | 33 s |

Told "not found", it mostly went to read the file again. Shown the text, it
mostly tried again at once, and six of those tries failed too. While the
wording was being tested, 36 of 42 such tries still began with the very
spaces the answer had said to leave out. A clear answer helps a model; it
does not make it careful.

That is why the edit now goes in where only those spaces are wrong. At least
30 of the 42 failed tries would have. Other agents forgive more:
[Aider](https://github.com/Aider-AI/aider/blob/7c9cff2f6e/aider/coders/editblock_coder.py)
and [Codex](https://github.com/openai/codex/blob/685270a56a/codex-rs/apply-patch/src/seek_sequence.rs)
also accept lines whose indentation is wrong. CTB Code does not, where it
would have to work out how several new lines should be indented.

## When the call is cut off

A call can also stop halfway. An answer has a limit
([how an answer ends](the-next-token.md)), and a new file written in one
`Write` can be longer than that, or than what is left of the window. In the
tries after the second run, ornith's longest answers came to 7,376, 8,533
and 13,462 tokens, in a window of 32,768. A call that was cut off must not
run, even where it can be read: half a file can look like a whole one.

CTB Code knew that, and refused a call that stopped at the answer's limit.
Three things were still wrong:

- **On ornith's lane, the turn ended.** Ollama answers such a call with an
  error, not with the part it has and the reason `length`
  ([wire formats](wire-formats.md)). CTB Code took it for a
  failure of the server. Now it knows that error for what it is
  ([cutOffCall](../src/main/providers/ollama.ts#function%20cutOffCall)).
- **The window's end went unnoticed.**
  [Claude](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons)
  and [GLM](https://docs.z.ai/api-reference/llm/chat-completion) report it
  under a name of its own, `model_context_window_exceeded`. CTB Code did not
  know it, and tried to run what there was of the call.
- **The advice was no plan.** The model was told to try again in smaller
  steps, "for example, write a long file in parts". In one turn ornith
  answered that with another `Write` that was too long, seven times in a
  row.

"In parts" leaves the hard question open: which part, and how long? So the
answer now says what to send first and how many lines to add at a time,
counted from the room an answer has left
([shorterCall](../src/main/agent/loop.ts#function%20shorterCall)):

> Write the file without its long parts first (empty lists, empty
> functions). It may be incomplete for now: add those parts with Edit,
> about 10 lines in each answer.

```widget cut-off
One file of 45 lines, with room for about 30 in an answer: the same task
with CTB Code as it was, with only the error understood, and as it is now.
```

Once the error was understood, ornith wrote the file with either advice, as
the second and third turns show. The new advice gets it going sooner. That
shows best in the very next answer after a call that was cut off, which had
600 tokens after a `Write` and 1,000 after an `Edit`:

| Told, after a call that was cut off | Cut off or too long again |
|---|---|
| A `Write`: "try again in smaller steps…" | 7 of 8 |
| A `Write`: the words above | 2 of 8 |
| An `Edit`: "only the first part", "the first few lines" | 4 of 9 |
| An `Edit`: "just the first 10 lines" | 0 of 3 |

Not being cut off is not yet progress: of the six good answers to the new
`Write` advice, three started the file and three first looked whether it was
there. So in whole turns the gain is smaller. After the first call that was
cut off, the file was started one or two requests later in three turns with
the new advice, and three or four later in two turns with the old.

Some servers do not even say that there was a call. oMLX 0.8.9, which runs
models on a Mac, sends a call only once it is whole, as Ollama does, and one
that is cut off it leaves out. What arrives is an empty answer with the reason
`length`, which looks like one that was all thinking. But the server still counts
the tokens: 900 were written, and none of them came. So when an answer that was
cut off has far more tokens than text, CTB Code takes it for a lost call, and
asks for a shorter one
([lostCall](../src/main/providers/openai.ts#const%20lostCall)).

Each request saved is a long one, because an answer that is cut off is as
slow as an answer can be. On its own lane ornith could write 16,384 tokens,
and at the [12.6 a second](a-model-on-your-computer.md) of the first run
that is over 20 minutes, with nothing to show for it. So if three in a row
are cut off all the same, the loop stops and says which limits to raise.
That can be too early: in one turn with the old advice, the fourth answer
started the file.

## A long call is a silent one

Text comes in word by word. A call does not: Ollama sends it only once it is
whole. While ornith writes a long file, nothing arrives at all, and from the
outside a model hard at work looks the same as one that hangs.

And somebody always hangs up in the end. CTB Code talked to Ollama through
`fetch`, which is built into Node, and `fetch` gives up on an answer
[after 300 seconds without a byte](https://github.com/nodejs/undici/blob/main/docs/docs/api/Client.md).
At the 16 tokens a second of the third scored run, that is a call of some
4,850 tokens. The file that run asked for is 4,827, before the marks a call
puts around it.

We gave ornith that task again with its thinking off. It said that it would
create the file, and began to. Five minutes later the turn was over, with one
word for a reason: *"terminated"*. A long call from a slow model failed,
however good it was.

So CTB Code no longer hangs up on a server of your own
([patientFetch](../src/main/providers/local-server.ts#export%20const%20patientFetch)).
Claude Code has the same habit, and more than one clock. We put it in front
of a server that said nothing for minutes, and turned its limits off one by
one. It has four on a request, and with any one of them left on, it hung up.
A fifth ends a subagent that has been silent for ten minutes. A lane on a
local model now starts with all five off
([NEVER_HANG_UP](../src/main/engines/claude-code-lane.ts#const%20NEVER_HANG_UP)).

The price is that nobody notices a server that really hangs. That is left to
you, and to the square button that stops a lane. On a server far away, the
limits stay: there, five minutes of silence do mean that something broke.

## Knowing how is not knowing what

Well-formed calls are only the start. ornith's 62 calls were all reads and
searches: 33 `Read`, 23 `Grep`, 3 `Glob` and 3 `Bash`, and not one edit, in
40 requests. GLM-5.4's 43 calls built the whole feature: 37 `Bash`, 2
`Write`, 1 `Edit`, 1 `Read` and 2 `TodoWrite`, the last to keep a written
plan. Calling a tool is a matter of format, which models learn in training
and almost always get right. Choosing the next call well is the actual
work, and that is where the two models differed. In the second scored run,
ornith made 73 calls, 47 of them reads, and both of its edits failed.

## Try it

- In a lane's Trace tab, a request's body holds the `tools` array, and a
  response holds the call as the API sent it.
- Turn on **Step mode** to stop before each tool call and see its input
  before it runs ([the agent loop](the-agent-loop.md)).
- In the transcript, each call shows its result exactly as it went back to
  the model.
