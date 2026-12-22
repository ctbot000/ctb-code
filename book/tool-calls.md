# Tool calls are text too

A model can only write. It cannot open a file, run a command or change a
line of code. What turns it into an agent is a program around it, the
**harness**, that offers it tools, reads its requests to use them, carries
them out, and tells it what happened. Every one of those steps is text
going in or out of the model. The [guide](../docs/03-tools.md) describes
CTB Code's tools; this chapter is about how a model uses any tool at all.

## Offering a tool

A tool is offered as a **schema**: a name, a sentence on what it does, and
the parameters it takes, in JSON Schema. CTB Code's `Read`, for example,
takes a `file_path` and, optionally, an `offset` and a `limit` in lines. The
schemas go into every request. With ornith-1.5:9b, the chat template writes
them into the system message, inside `<tools>` tags, together with
instructions on how to call them ([One long prompt](one-long-prompt.md)
shows the text).

They are paid for like everything else in the prompt. CTB Code's seven tools
take about 1,500 tokens, so a 40-request turn sends some 60,000 tokens of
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
model writes them ([the guide on wire formats](../docs/06-wire-formats.md)).
Either way, the harness sees a request, not an action. Nothing has happened
yet.

## Carrying it out

The harness now decides. It checks the call against its schema, asks
whether it is allowed ([the guide on permissions](../docs/04-permissions.md)),
runs it, and appends the result to the conversation. The model sees the
result at the start of its next request: with ornith, inside
`<tool_response>` tags in a user message. Then it writes again, perhaps
another call. That cycle is the **agent loop**, and the
[guide](../docs/02-the-agent-loop.md) takes it one step at a time.

```widget tool-call-flow
One call from the run, step by step: offered, written, parsed, carried out
and returned.
```

A model may ask for more than one call in a single answer. In the first
scored run, several of ornith's answers held two: a `Read` and a `Grep`. The
harness runs them and sends all the results back together.

## When the text is not quite a call

A call is text the model wrote, so it can be written wrong: a tag left
open, a parameter misspelled, JSON in place of the expected format. The
server then finds no call at all and passes the text on as if it were an
answer. CTB Code looks for calls written in other common formats in such
answers and recovers them, and says so in the transcript
([the guide on it](../docs/03-tools.md)). A small model, or a model served
with the wrong template, needs this more often.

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

The model's own part in a call has to be exact too. An `Edit` names the
text to replace, and it must match the file character for character.
ornith's one edit in that run described the line as it remembered it,
wrapped over several lines, when the file has it as one line of 1,455
characters. The tool said the text was not found, and to read the file
again and copy it exactly. The model read the line, then went on reading
other files, and in its last request sent the same edit again, word for
word.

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
  before it runs ([the agent loop](../docs/02-the-agent-loop.md)).
- In the transcript, each call shows its result exactly as it went back to
  the model.
