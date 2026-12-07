# What a coding agent is

A language model on its own can only do one thing: read some text and write
some text back. It cannot open a file, run your tests or look at a directory.
Yet Claude Code, and every lane in this app, reads code, edits files and runs
commands. What does that?

**A program around the model.** That program is the *agent* (or *harness*).
It does three jobs:

1. **It talks to the model.** It sends the model instructions, the
   conversation so far, and a list of *tools* the model may use.
2. **It acts for the model.** When the model answers "please call the tool
   `Read` with `{"file_path": "src/app.ts"}`", the agent reads the file —
   if it is allowed to.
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

That is the whole idea. Everything else — permissions, context management,
step-by-step plans, subagents — is engineering on top of this loop.

## The model never touches your computer

This is worth saying twice. The model produces *text*. A tool call is just a
piece of structured text in the model's answer. Nothing happens until the
agent decides to do it. That is why the agent, not the model, is where safety
lives: it checks every call against rules and, when in doubt, asks you
([Permissions](04-permissions.md)).

## The model remembers nothing

Each request is independent. To "remember" the earlier part of the
conversation, the agent sends **all of it again** with every request: your
messages, the model's answers, every tool call and every tool result. A task
that takes 20 tool calls means 20+ requests, each longer than the one before.
That is why context windows and caching matter so much for agents
([The context window](05-context-window.md)).

## What this app shows you

CTB Code puts several agents side by side on the same task, each in its own
copy of your project:

| Lane | Harness | Model |
|---|---|---|
| Local · qwen2.5-coder | CTB Code's own loop | a 7B model on your Mac (Ollama) |
| GLM-5.4 · Z.ai | CTB Code's own loop | GLM-5.4 over the OpenAI-compatible API |
| Claude Code · Opus 5.5 | the real Claude Code | Claude Opus 5.5 |

Two harnesses, three models. Mix them to separate the effects:

- **Same harness, different models** (local vs GLM in CTB's loop): what the
  model itself contributes — tool-call discipline, planning, knowing when it
  is done.
- **Same model, different harnesses** (GLM in CTB's loop vs "Claude Code
  harness · GLM-5.4"): what the harness contributes — its system prompt, its
  tools, its context management.

## Try it

1. Start a session with the default three lanes on a small project.
2. Ask something that needs a few steps, such as *"Find where the config is
   loaded and explain it"*.
3. Click the microscope on a lane to open the **inspector**, then the
   **Trace** tab. Every model request and response is there, byte for byte.

Next: [the agent loop, step by step](02-the-agent-loop.md).
