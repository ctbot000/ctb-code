# Tools

[The last chapter](tool-calls.md) followed a call from the model's text to its
result. This one is about the tools themselves: what CTB Code offers a model,
and what each tool does to keep the work safe and the results true.

As far as the model knows, a tool is three things: a **name**, a
**description**, and a **JSON Schema** for its input. That is all it ever
sees. Here is `Read`, exactly as CTB Code sends it:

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

The description says *when* to use the tool, not just what it does. It is a
small piece of prompt engineering, and models follow it closely.

## CTB Code's tools

CTB Code offers eight tools. All but `OpenPage` are named and shaped like
Claude Code's, so the lanes are comparable
([tools/index.ts](../src/main/tools/index.ts)):

| Tool | Kind | What it does |
|---|---|---|
| Read | read | a file, with line numbers ([files.ts](../src/main/tools/files.ts)) |
| Glob | read | find files by name pattern ([search.ts](../src/main/tools/search.ts)) |
| Grep | read | search file contents with ripgrep |
| Edit | edit | replace an exact string in a file |
| Write | edit | create or overwrite a file |
| Bash | exec | run a shell command ([bash.ts](../src/main/tools/bash.ts)) |
| OpenPage | read | open a web page of the project in a hidden window, and use it ([page.ts](../src/main/tools/page.ts)) |
| TodoWrite | meta | keep a visible task list |

Each tool declares its *kind*, which the permission gate uses: reading is
harmless, editing changes your files, running a command can do anything.
Read-only calls the model asks for together also run in parallel.

Claude Code has more, about 25 (subagents, web fetch and search, notebook
editing, background shells…), but none that runs a page of the project. So its
lanes get `OpenPage` from CTB Code ([Inside Claude
Code](inside-claude-code.md#settings-the-lane-sets)). The Context tab shows how
many tokens their definitions take before you type a word.

## The schema is generated from code

Each tool's input is a [zod](https://zod.dev) schema in TypeScript. The same
object does two jobs ([tools/types.ts](../src/main/tools/types.ts)):

1. `z.toJSONSchema(schema)` produces the JSON Schema sent to the model;
2. `schema.safeParse(input)` checks what the model sends back.

The second job matters. The model's arguments are untrusted input: it may
leave out a field, send a number as a string, or stop in the middle. The loop
validates every call and, if it does not fit, returns the problem to the model
as an error so it can try again:

```
Invalid input for Edit: old_string: Invalid input: expected string, received
undefined. Fix the arguments and call it again.
```

A field that the tool does not have is no error. It is left out, and the call
goes on without it.

```widget tool-schemas
The eight tools, by the room they take in every request. Pick one to read what
the model reads, then change the arguments of a call and see what the loop
answers.
```

## Two rules that keep edits safe

Borrowed from Claude Code, enforced in [files.ts](../src/main/tools/files.ts):

1. **Read before you write.** `Write` refuses to replace a file that the agent
   has not read in this session. Otherwise a model could overwrite a file it has
   only imagined. An `Edit` can prove that it has not: its `old_string` stands
   in the file, word for word. Then the model has seen that part, wherever it
   was. If the text is not there, the model is told to read the file first.
2. **No stale edits.** If the file changed on disk since it was read (you
   edited it, or a build regenerated it), the edit is refused until the agent
   reads it again.

The first rule was the same for both until the fifth run. There Qwen had found
the lines it wanted to change with `Grep`, and copied them without a mistake.
`Edit` refused, because it had not read the file with `Read`
([wasRead](../src/main/tools/files.ts#function%20wasRead)).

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
([What fills the window](what-fills-the-window.md)). A model that copies such a
note as the text to write gets an error, and the file stays as it was
([requireRealText](../src/main/tools/files.ts#function%20requireRealText)).

## Paths are confined

Every path is resolved against the lane's working directory, following
symlinks, and refused if it ends up outside
([paths.ts](../src/main/tools/paths.ts)). `../../etc/passwd` does not work, and
neither does a symlink inside the project that points elsewhere. A symlink to a
file that is not there yet is refused as well, since writing to it would make
that file, wherever it is. The directory itself may be behind a symlink. Then it
has two paths, and `pwd` gives the other one, so both work.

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
[Tool calls are text too](tool-calls.md) has the run that showed why. The output of a
long command comes in pieces, and a piece can end in the middle of a Korean letter, which
takes three bytes. So CTB Code puts the pieces together before it reads them as text.

What a call means counts more than what it says. Qwen asked `Grep` for two lines
around each match, and forgot to say that it wanted to see lines at all. It got
the name of a file, and no line. Now a `Grep` that asks for the lines around a
match shows them ([search.ts](../src/main/tools/search.ts#input.output_mode%20%3F%3F)).

And a result should end where the code does. A `Read` that cannot take the rest of
a file stops between two functions, and leaves out up to a fifth of its lines
for that ([endOfRead](../src/main/tools/files.ts#export%20function%20endOfRead)).
It goes by blank lines and how far each line is indented, so it needs to know
no language. A model that is shown the first half of a function may make up
the other half: [Context for a long task](context-for-a-long-task.md) has the
game that broke that way.

## A glob only narrows a search

`Grep` leaves out what is seldom worth a search: hidden files, what git ignores, and
folders such as `node_modules`. A model can narrow the rest down with a **glob**, a
pattern for the names of files, such as `*.js`.

CTB Code used to pass the glob on to ripgrep, the program that does the searching. But
ripgrep takes a glob for an order. A file that it names is searched, whatever speaks
against it, and `**/*` names every file there is. That brings in `.env`, where many
projects keep their keys, and the copies of the project that agents work on in
`.claude/worktrees`.

A search with a glob should find what the same search finds without one, less the files
that do not match. We tried that with 18 globs in 117 projects on our computer, which
makes 2,106 searches. The old `Grep` got 469 of them wrong, the new one none:

| Glob | What the old `Grep` searched |
|---|---|
| `*`, `**` and `**/*` | the 4,249 files it should have, and more than 129,000 others, each time |
| `src/**` and `{src,js,public}/**` | six and seven files too many, which git ignores |
| `./**/*.md` | nothing in any of the 115 projects with such files, because of the `./` |

Now `Grep` makes two lists first: the files that it looks at anyway, and those that the
glob names. What is only on the second list is left out again
([matching](../src/main/tools/search.ts#async%20function%20matching)). That takes about a
hundredth of a second. A hidden file comes in only when the glob names it with its dot, as
`.github/**` does. And if there is nothing left to search, the answer says so, and says
where `Grep` does not look. Before, the model got ripgrep's advice to its own users:
*"Running with --debug will show why files are being skipped."*

No recorded lane has met this. Of their 53 searches nine had a glob, and it was `*.js`
each time. But one lane has asked `Glob`, which finds files by their names, for `**/*`.

## Opening a page

A model that has built a web page can read its code and test its parts, and
still not know whether the page works. `OpenPage` opens it in a window that
nobody sees. Back come the errors, each with the line of code it happened on
and, where it can be told, with what was null there
([quoteLine](../src/main/tools/page.ts#export%20function%20quoteLine)). Then
comes the page as text, with the ids of what can be used: up to 4,000 characters of
it ([What fills the window](what-fills-the-window.md#one-long-result)). A `script` can use the
page, and the answer says what came of it. When the script follows a link, the
answer shows the page that it led to, and the rest of the script stays behind
([Checking an agent's work](checking-the-work.md#an-alarm-can-be-false)).

The script has `userEvent`, from
[Testing Library](https://testing-library.com/docs/user-event/intro), which
clicks and types as a person does, one key after the other, and refuses what
no person could do, such as pressing a button that lies behind something
([page-user.js](../src/main/page-user.js)). Models like to put a value into
a field in one go. A page can take that well, and a person's typing badly, so
the answer to such a script says that typing is still untried. Some scripts
make the events of the keys themselves. No browser types anything for those,
and the answer says that, too.
[Checking an agent's work](checking-the-work.md) has the pages that showed it.

A script may take 90 seconds, and it does not have to wait for what takes longer,
such as a round against the clock: `await passTime(90)` has 90 seconds go by in
the page at once ([keepClock](../src/main/open-page.ts#async%20function%20keepClock)).
When it leaves a clock running, the answer says so ([Checking an agent's
work](checking-the-work.md#play-it-to-the-end)).

A script is waited for even where its steps are in a function or a timer. The answer
says in words what a small model takes for good news: a script that came back
too early or did nothing, and one that only looked at the page. It also asks
the model to work out what each value should be, and to compare
([describePage](../src/main/tools/page.ts#export%20function%20describePage)).

The page runs code that nobody has looked at, and you are not asked first. So
its window is sealed ([open-page.ts](../src/main/open-page.ts)). It gets the
files of the lane's folder, from the app itself and not over the network, and
every other address is refused. It cannot change a file, keep anything, open
a window or ask for a permission. And to Chromium the script is no user, so
the page cannot get at your clipboard or your files.

A page that needs a build step or a server of its own does not run there, and
the answer says so. What the build writes does.

The loop knows which pages have changed since they were last opened, and which
failed then, and asks for both ([The agent loop](the-agent-loop.md)). A Claude
Code lane knows it, too. There the model hears of it when few requests are left
([The budget of a turn](the-budget-of-a-turn.md#a-word-before-the-stop)).

## Try it

- In a lane on CTB Code's own loop, open the inspector's **Context** tab. *The
  tool schemas* there has all of them, as the lane sends them.
- Expand a tool card: you see the arguments the model sent, the permission
  decision, and the exact result returned to the model.
- Ask a lane to `Grep` for a word with the glob `**/*`, and then with
  `node_modules/**`. What does it get back?
- In the Trace tab, filter to `tool` entries: each shows how many characters
  went back into the conversation.
- Ask a lane for a small web page, and expand its `OpenPage` card: the script
  it used the page with, and what it was told.
