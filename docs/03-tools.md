# Tools

A tool, as far as the model knows, is three things: a **name**, a
**description**, and a **JSON Schema** for its input. That is all it ever
sees. Here is `Read`, exactly as CTB Code sends it (open the Context tab of a
CTB lane to see all of them):

```json
{
  "name": "Read",
  "description": "Read a text file from the working directory. Returns its lines numbered like `cat -n`. Call this before editing a file, and whenever you need to see code instead of guessing. Reads up to 2000 lines, fewer when the context window is small (the result then says where to go on); use offset and limit for longer files.",
  "input_schema": {
    "type": "object",
    "properties": {
      "file_path": { "type": "string", "description": "Path of the file to read, absolute or relative to the working directory." },
      "offset": { "type": "integer", "minimum": 1, "description": "Line number to start from (1-based). Only for large files." },
      "limit": { "type": "integer", "minimum": 1, "description": "How many lines to read (default 2000)." }
    },
    "required": ["file_path"]
  }
}
```

The description is a small piece of prompt engineering: it says *when* to use
the tool, not just what it does. Models follow these closely.

## CTB Code's tools

CTB Code offers seven tools, named and shaped like Claude Code's so the lanes
are comparable ([tools/index.ts](../src/main/tools/index.ts)):

| Tool | Kind | What it does |
|---|---|---|
| Read | read | a file, with line numbers ([files.ts](../src/main/tools/files.ts)) |
| Glob | read | find files by name pattern ([search.ts](../src/main/tools/search.ts)) |
| Grep | read | search file contents with ripgrep |
| Edit | edit | replace an exact string in a file |
| Write | edit | create or overwrite a file |
| Bash | exec | run a shell command ([bash.ts](../src/main/tools/bash.ts)) |
| TodoWrite | meta | keep a visible task list |

Each tool declares its *kind*, which the permission gate uses: reading is
harmless, editing changes your files, running a command can do anything.
Read-only calls the model asks for together also run in parallel.

Claude Code has more, about 25 (subagents, web fetch and search, notebook
editing, background shells…). Its Context tab shows how many tokens their
definitions take before you type a word.

## The schema is generated from code

Each tool's input is a [zod](https://zod.dev) schema in TypeScript. The same
object does two jobs ([tools/types.ts](../src/main/tools/types.ts)):

1. `z.toJSONSchema(schema)` produces the JSON Schema sent to the model;
2. `schema.safeParse(input)` checks what the model sends back.

The second job matters. The model's arguments are untrusted input: it may
leave out a field, send a number as a string, or invent a parameter. The loop
validates every call and, if it does not fit, returns the problem to the model
as an error so it can try again:

```
Invalid input for Edit: old_string: Invalid input: expected string, received
undefined. Fix the arguments and call it again.
```

## Two rules that keep edits safe

Borrowed from Claude Code, enforced in [files.ts](../src/main/tools/files.ts):

1. **Read before you write.** `Edit` and `Write` refuse to change an existing
   file the agent has not read in this session. Otherwise a model could
   overwrite a file it has only imagined.
2. **No stale edits.** If the file changed on disk since it was read (you
   edited it, or a build regenerated it), the edit is refused until the agent
   reads it again.

`Edit` also insists that `old_string` occurs exactly once (unless the model
sets `replace_all`), so a change cannot land in the wrong place. The model
gets back the edited lines, so it can check its work without another Read;
the transcript shows a diff.

A model writes `old_string` from memory, and often gets it slightly wrong.
Where only the spaces or line breaks around the text are wrong, and the text
is in the file exactly once, the edit goes in without them
([withoutStraySpaces](../src/shared/closest-text.ts#export%20function%20withoutStraySpaces)).
Anything else that is not in the file word for word is not replaced, but the
model is told what the file has instead: the closest text, where it is, and
what is wrong with its own
([editMiss](../src/shared/closest-text.ts#export%20function%20editMiss)).

In a long task, the loop may take the text of old writes out of the
conversation and leave a note in its place
([Context window](05-context-window.md)). A model that copies such a note as
the text to write gets an error, and the file stays as it was
([requireRealText](../src/main/tools/files.ts#function%20requireRealText)).

## Paths are confined

Every path is resolved against the lane's working directory, following
symlinks, and refused if it ends up outside
([paths.ts](../src/main/tools/paths.ts)). `../../etc/passwd` does not work, and
neither does a symlink inside the project that points elsewhere.

## Results are for the model

A tool's result is text the model will read, so it is shaped for that: line
numbers on file contents (so the model can cite and target lines), a cap on
length scaled to the model's context window (a model with a 16k window cannot
take a 60 kB file), and errors written as instructions ("…does not
exist. Use Glob to find files.").

It also has to be true, because the model cannot check it: a result that was
cut says how much is missing, however many times it was cut on the way
([clip](../src/shared/clip.ts#export%20function%20clip)), and a `Read` past
the end of a file says where the file ends, instead of returning nothing.
[The book](../book/tool-calls.md) has the run that showed why.

And it should end where the code does. A `Read` that cannot take the rest of
a file stops between two functions, and leaves out up to a fifth of its lines
for that ([endOfRead](../src/main/tools/files.ts#export%20function%20endOfRead)).
It goes by blank lines and how far each line is indented, so it needs to know
no language. A model that is shown the first half of a function may make up
the other half: [the book](../book/context-for-a-long-task.md) has the game
that broke that way.

## When a model writes a tool call as text

Small open models sometimes *write* a call instead of making one:

```
I'll read the file first.

{"name": "Read", "arguments": {"file_path": "math.js"}}
```

The server's parser misses it and reports an ordinary answer. Without help,
the loop would see no tool call and end the turn. CTB Code recognises such
calls — only for tools that were actually offered, and only when the JSON is
valid — and runs them, marking the card **from text**
([text-tool-calls.ts](../src/main/providers/text-tool-calls.ts)). It refuses to
guess at broken JSON: a half-repaired call could edit the wrong file.

Older and smaller local models do this often. The default local model,
Ornith 1.5 9B, rarely does, and GLM and Claude practically never do: reliable
structured tool calls are one of the biggest practical differences between
models.

## Try it

- Expand a tool card: you see the arguments the model sent, the permission
  decision, and the exact result returned to the model.
- In the Trace tab, filter to `tool` entries: each shows how many characters
  went back into the conversation.

Next: [Permissions](04-permissions.md).
