# What a coding agent is

A language model on its own can only read some text and write some text back.
It cannot open a file, run your tests or look at a folder. Yet Claude Code,
and every lane in CTB Code, reads code, edits files and runs commands. What
does that?

**A program around the model.** That program is the **agent**, also called the
**harness**. It does three jobs:

1. **It talks to the model.** It sends the model instructions, the
   conversation so far, and a list of **tools** that the model may use.
2. **It acts for the model.** When the model answers "please call the tool
   `Read` with `{"file_path": "src/app.ts"}`", the agent reads the file, if
   that is allowed.
3. **It loops.** It sends the result back to the model and asks again. It
   stops only when the model answers without asking for a tool.

```
          ┌───────────────┐   request: instructions + conversation + tools
          │               │ ──────────────────────────────────────────────▶ ┌───────┐
  you ──▶ │     agent     │                                                 │ model │
          │  (a program)  │ ◀────────────────────────────────────────────── └───────┘
          │               │   answer: text, or "call Read(src/app.ts)"
          └──────┬────────┘
                 │ runs the tool, if allowed
                 ▼
         files, shell, git…
```

That is the whole idea. Everything else is engineering on top of this loop:
permissions, what to keep in the window, step-by-step plans, subagents.

## The model never touches your computer

This is worth saying twice. The model produces *text*. A tool call is just a
piece of structured text in the model's answer. Nothing happens until the
agent decides to do it. That is why the agent, not the model, is where safety
lives. It checks every call against rules and, when in doubt, asks you
([Permissions](permissions.md)).

```widget who-does-what
Three turns that were recorded, one step at a time. The arrows light up for
whoever is at work. Watch the model's side: text goes in, text comes out, and
nothing else ever does.
```

## The agent remembers, the model does not

A model keeps nothing between requests, so the agent sends the whole
conversation again with every one ([One long prompt](one-long-prompt.md)).
Each round of tool calls is one more request, and each is longer than the one
before. That is why the window and the cache matter so much to an agent
([What fills the window](what-fills-the-window.md)).

## What CTB Code shows you

CTB Code puts several agents side by side on the same task, each in its own
copy of your project. Three of its lanes show what that is good for:

| Lane | Harness | Model |
|---|---|---|
| GLM-5.4 · Z.ai | CTB Code's own loop | GLM-5.4 over the OpenAI-compatible API |
| Claude Code harness · GLM-5.4 | the real Claude Code | GLM-5.4 |
| Claude Code · Opus 5.6 | the real Claude Code | Claude Opus 5.6 |

That is two harnesses and two models. Mix them to tell their effects apart
([Comparing models](comparing-models.md)):

- **Same harness, different models** (the last two): what the model itself
  brings. Does it call tools well, does it plan, does it know when it is done?
- **Same model, different harnesses** (the first two): what the harness brings,
  with its system prompt, its tools and the way it handles a full window.

A model of your own can join them, on this computer or on another one in your
network ([A model on your own computer](a-model-on-your-computer.md)).

## Try it

- Start a session with the three lanes above on a small project, and ask
  something that takes a few steps, such as *"Find where the config is loaded
  and explain it"*.
- Click the microscope on a lane to open its **inspector**, then the **Trace**
  tab. In a lane on CTB Code's own loop, every request to the model and every
  answer is there, byte for byte. In a Claude Code lane it is every message
  between Claude Code and CTB Code.
