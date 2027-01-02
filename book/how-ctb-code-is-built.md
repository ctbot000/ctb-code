# How CTB Code is built

CTB Code uses the same stack as Claude Desktop: **Electron**, with a
**React** interface written in **TypeScript** and built by **Vite**. The
chapters before this one link into its source. This one is a map of it, so you
can find your way around.

## Three processes

An Electron app is several processes with different powers:

```
 main process (Node.js)                 renderer (a web page)
 ─────────────────────                  ─────────────────────
 windows, files, child processes        React UI, no Node access
 agent loops, tools, providers          window.ctb.*  ◀── preload bridge
 Claude Code subprocesses                     │
        ▲                                     │
        └──────────── IPC (invoke + events) ──┘
```

- **main** ([src/main](../src/main/index.ts)) owns everything that touches
  the machine: sessions, lanes, the agent loops, tools, providers and the
  Claude Code subprocesses.
- **preload** ([src/preload](../src/preload/index.ts)) runs before the page,
  in a sandbox, and exposes one object, `window.ctb`, with the exact list of
  things the page may ask for ([api.ts](../src/shared/api.ts)).
- **renderer** ([src/renderer](../src/renderer/src/components/App.tsx)) is an
  ordinary React app. It cannot read files or start processes; it asks main.

This split is a security boundary. The page renders text written by models
and tools, which is untrusted; if a model managed to inject script into it,
it could still only call the functions on `window.ctb`. The window is
sandboxed with context isolation, the content security policy allows only the
app's own scripts, and links open in your browser, never in the app.

## How a token reaches the screen

```
 provider stream ─▶ AgentLoop / ClaudeAgentEngine
                     ─▶ Lane (LaneHost): addItem / appendText / patchItem / trace
                         ─▶ SessionManager: queue, every 33 ms coalesce + send
                             ─▶ IPC 'lane:events'
                                 ─▶ store.ts: applyLaneEvent ─▶ React re-render
```

Both sides apply the same events with the same function,
[applyLaneEvent](../src/shared/reduce.ts#export%20function%20applyLaneEvent),
so main's copy of each lane and the page's copy cannot drift apart. Each event
has a sequence number; if the page notices a gap (say it was reloaded), it
fetches a fresh snapshot instead of guessing. Streaming text arrives as many
tiny appends, so main merges consecutive appends to the same item before
sending ([coalesce](../src/shared/reduce.ts#export%20function%20coalesce)):
the page re-renders at most about 30 times a second however fast tokens come.

```widget token-path
One second of an answer. Each token is an event, and each message to the page
carries all that came in 33 ms. Change the speed, or take the wait away, and
count the messages.
```

## The engine interface

A lane does not care which harness it runs. It talks to an `Engine`
([engines/types.ts](../src/main/engines/types.ts)): `send(prompt)`,
`compact()`, `setPermissionMode()`, `saveState()`. Two implementations:

- [BuiltinEngine](../src/main/engines/builtin.ts): CTB Code's own
  [AgentLoop](../src/main/agent/loop.ts) with a provider adapter.
- [ClaudeAgentEngine](../src/main/engines/claude-agent-sdk.ts): Claude Code
  through the Agent SDK.

And engines report back through a `LaneHost`: add a transcript item, append
text, ask permission, pause in step mode, record a trace entry. That
interface is all the UI knows about agents.

## Persistence

Sessions are JSON files in the app's data folder (on macOS,
`~/Library/Application Support/CTB Code/sessions`), written 1.5 s after the
last change, atomically (to a temporary file, then renamed). Each lane saves
its transcript and its engine's state: for CTB Code's loop, the conversation
and allow rules; for Claude Code, just the session id, because Claude Code
keeps the conversation itself and resumes it. The trace goes to a log beside
the file, `<id>.trace.jsonl`, one entry per line
([trace-log.ts](../src/main/trace-log.ts)). Every entry is kept, and the
trace is most of what a session records, since each request entry holds the
whole conversation sent, so a save appends the new entries instead of
rewriting the rest. Sessions saved before the log kept only the newest 200.
A session saved before transcripts marked each model request gets its
markers back when it opens, worked out from that saved conversation
([steps.ts](../src/main/agent/steps.ts)).

Every message also records the build that took it: the commit CTB Code was
built from. An app keeps the code it was started with, however long it stays
open, so a session can be read later knowing what ran it. When the app's
folder has newer code by then, the start page says so and asks for a restart,
and so does each lane when it begins ([build.ts](../src/main/build.ts)).
Settings shows the build too.

## Source map

| Where | What |
|---|---|
| [main/agent/loop.ts](../src/main/agent/loop.ts) | the agent loop |
| [main/agent/reminders.ts](../src/main/agent/reminders.ts) | what the loop says to the model about limits it cannot see, and a Claude Code lane, too |
| [shared/loop-limits.ts](../src/shared/loop-limits.ts) | the loop's limits: when it trims, how much a tool may return, when it reminds the model |
| [shared/prompt-size.ts](../src/shared/prompt-size.ts) | how many tokens the next prompt will be, from the server's count of the last one |
| [shared/clip.ts](../src/shared/clip.ts) | how a tool result too long for the window is cut, with a note of how much is missing |
| [shared/closest-text.ts](../src/shared/closest-text.ts) | an Edit that is not quite right: put right where only the spaces around the text are wrong, else answered with the closest text in the file |
| [main/agent/permissions.ts](../src/main/agent/permissions.ts) | the permission gate; [read-only.ts](../src/main/tools/read-only.ts) and [git-files.ts](../src/main/tools/git-files.ts) tell it which commands only look, and which edits are not like others |
| [main/agent/system-prompt.ts](../src/main/agent/system-prompt.ts) | the system prompt |
| [main/agent/conversation.ts](../src/main/agent/conversation.ts) | the provider-neutral conversation |
| [main/agent/checks.ts](../src/main/agent/checks.ts) | what a lane made and nobody has checked since, in both harnesses: web pages to open or to mend ([pages.ts](../src/main/agent/pages.ts)), and tests to run or to mend, its own and those of the files it changed ([tests.ts](../src/main/agent/tests.ts)); [waiting.ts](../src/main/agent/waiting.ts) has what the two share |
| [main/agent/commands.ts](../src/main/agent/commands.ts), [test-runs.ts](../src/main/agent/test-runs.ts), [test-results.ts](../src/main/agent/test-results.ts) | what a Bash command is made of, which tests it runs, and whether they passed, also when a pipe hides their exit code |
| [main/tools/](../src/main/tools/index.ts) | Read, Write, Edit, Glob, Grep, Bash, OpenPage, TodoWrite |
| [main/open-page.ts](../src/main/open-page.ts) | the sealed window that OpenPage opens a page in; [page-start.js](../src/main/page-start.js), [page-user.js](../src/main/page-user.js) and [page-outline.js](../src/main/page-outline.js) run in that page |
| [main/providers/](../src/main/providers/registry.ts) | Anthropic, OpenAI-compatible and Ollama adapters, the wire tap |
| [main/providers/local-server.ts](../src/main/providers/local-server.ts) | what is different about a server of your own: no hanging up on a long silence, and lanes that share its model |
| [main/providers/own-servers.ts](../src/main/providers/own-servers.ts), [shared/servers.ts](../src/shared/servers.ts) | the servers you add in Settings: what each says it runs, or why it says nothing, and the profile that comes of it |
| [main/providers/server-watch.ts](../src/main/providers/server-watch.ts), [relay.ts](../src/main/providers/relay.ts) | waiting for such a server while it is gone, and what keeps Claude Code's requests until it is back, or takes the key out of them for a host that wants none |
| [main/providers/translator.ts](../src/main/providers/translator.ts) | Claude Code on a server that speaks only OpenAI's format |
| [main/providers/host-lists.ts](../src/main/providers/host-lists.ts), [shared/host-models.ts](../src/shared/host-models.ts), [ModelPicker.tsx](../src/renderer/src/components/ModelPicker.tsx) | every model that the hosted APIs have for an agent: their lists, the profile that comes of one, and the dialog that you pick it in |
| [main/providers/gateway-trouble.ts](../src/main/providers/gateway-trouble.ts) | whether OpenRouter or Kilo has trouble with a model now, in its own word |
| [main/providers/ollama-window.ts](../src/main/providers/ollama-window.ts) | the window of a model on Ollama: a copy for Claude Code, one size for all lanes that share the model |
| [main/engines/](../src/main/engines/types.ts) | the two harnesses; [wire-trace.ts](../src/main/engines/wire-trace.ts) shows the requests that a lane sends itself in the inspector |
| [main/engines/claude-code-lane.ts](../src/main/engines/claude-code-lane.ts) | what Claude Code is started with: another model and its limits, only the project's instructions |
| [main/engines/claude-code-tools.ts](../src/main/engines/claude-code-tools.ts) | the tool that Claude Code gets from CTB Code: OpenPage |
| [main/lane.ts](../src/main/lane.ts), [main/sessions.ts](../src/main/sessions.ts) | lanes, sessions, persistence, event batching |
| [main/model-queue.ts](../src/main/model-queue.ts) | whose turn it is, among lanes on one model of your own |
| [main/workspace.ts](../src/main/workspace.ts) | worktrees, copies, diffs |
| [main/build.ts](../src/main/build.ts) | which commit the app was built from, and whether its folder has moved on |
| [main/env.ts](../src/main/env.ts) | environment hygiene for child processes |
| [shared/models.ts](../src/shared/models.ts), [shared/profiles.ts](../src/shared/profiles.ts), [shared/hosts.ts](../src/shared/hosts.ts) | the model profiles and their prices, what the form for a new one fills in, and where each hosted API has its keys |
| [shared/](../src/shared/types.ts) | types, the event reducer |
| [renderer/](../src/renderer/src/components/App.tsx) | the interface |
| [renderer/src/components/Reader.tsx](../src/renderer/src/components/Reader.tsx), [lib/library.ts](../src/renderer/src/lib/library.ts) | the reader of this book, with the source beside a chapter, and the pages it has |
| [shared/book.ts](../src/shared/book.ts) | this book's parts and chapters, read from its contents page |
| [renderer/src/book/](../src/renderer/src/book/Widget.tsx) | the book's figures and tools, and the logic they run, such as the replay of a run's trims |
| [renderer/src/book-web.tsx](../src/renderer/src/book-web.tsx) | the book on the web: the same reader and figures as a page of the site |
| [renderer/src/viewer.tsx](../src/renderer/src/viewer.tsx) | the session viewer: the same interface on a web page, showing a recorded session read-only |
| [scripts/](../scripts/export-session.mjs) | publishing: a session as a recording, a run's numbers for the book's figures, and the site |
| [book/](index.md) | this book |
| docs/sessions/ | the recorded sessions of the [scored runs](scorecard.md) |

## Libraries

| Job | Library |
|---|---|
| Desktop shell | Electron |
| Build | electron-vite (Vite), TypeScript |
| UI | React, Tailwind CSS, lucide-react icons, zustand for state |
| Markdown and code | react-markdown, remark-gfm, rehype-highlight (highlight.js), rehype-slug |
| The book's figures | recharts for charts; gpt-tokenizer for the tokenizer |
| Model APIs | `@anthropic-ai/sdk`, `openai`, `ollama` |
| Requests to a server of your own | undici, the library inside Node's `fetch`, for its limits on silence |
| Claude Code | `@anthropic-ai/claude-agent-sdk` |
| Tool input schemas, and the hosted APIs' lists of models | zod |
| Long lists: the trace, and the models to pick from | `@tanstack/react-virtual` |
| Diffs | diff (jsdiff) |
| The closest text to a failed edit | approx-string-match |
| Grep | ripgrep, via `@vscode/ripgrep` |
| A user's hands in OpenPage | `@testing-library/user-event` |
| Tests | vitest; Playwright driving the real Electron app |

## Tests

- `npm test`: unit tests of the loop (against a scripted mock model, and one
  with a window that refuses what does not fit), the tools and the
  permission gate, and of the book: its contents, its links, and the logic
  behind its figures.
- `npm run e2e`: Playwright starts the built app with a mock
  OpenAI-compatible server, creates a session, approves a command, and checks
  the transcript and the inspector. The real Claude Code runs there, too, on a
  server that goes away and comes back.
- `CTB_LIVE=1 npx playwright test e2e/live.spec.ts`: the same with real
  models (costs a little; needs the keys).

## Try it

- Follow a link into the source. In CTB Code it opens beside the chapter, and
  shows the code that is running.
- Open **Settings** to see the commit your app was built from.
- That is the whole app. Change something, run `npm run dev`, and watch your
  change in the inspector.
