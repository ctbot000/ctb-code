# Inside Claude Code

The Code tab of Claude Desktop does not contain an agent loop of its own. It
runs **Claude Code**, the same program as the `claude` command in a terminal,
and talks to it through the **Claude Agent SDK**. CTB Code's Claude Code
lanes do exactly the same ([claude-agent-sdk.ts](../src/main/engines/claude-agent-sdk.ts)),
so what you see in them is what the Code tab does.

```
 CTB Code (Electron main process)
   └─ query()  ── Claude Agent SDK
        │  stdin / stdout: one JSON message per line
        ▼
      claude  (a child process: the real Claude Code, with its own loop,
        │      tools, permission rules, hooks, compaction…)
        ▼  HTTPS
      Anthropic API, or any Anthropic-compatible server (Z.ai, Ollama)
```

The loop has the shape of [CTB Code's own](the-agent-loop.md), with much more
around it: about 25 tools, subagents, skills, memory files, plan mode,
background shells. We cannot see inside the process, but we can read every
message it exchanges with the SDK.

## The protocol

CTB Code starts the process itself (the SDK's `spawnClaudeCodeProcess`
option) and copies every line both ways into the Trace tab, filter
**protocol**. A turn looks like this (▶ to Claude Code, ◀ from it):

```
▶ control_request / initialize      the hooks to call back
▶ user                              your message
◀ control_response / success        ready: its commands and subagents
◀ system / init                     version, model, tools, permission mode
◀ stream_event × many               the answer, token by token
◀ assistant                         the complete answer: text + tool_use blocks
◀ control_request / hook_callback   PreToolUse: CTB Code's step-mode hook
▶ control_response / success
◀ control_request / can_use_tool    "may Bash run?"  → the permission card
▶ control_response / success        allow (or deny, with a message)
◀ user                              the tool_result Claude Code sends the model
   … more stream events, assistant, user …
◀ result / success                  the turn is over: cost, turns, duration
▶ control_request / get_context_usage
◀ control_response / success        the breakdown shown in the Context tab
```

Two kinds of line are counted, not listed, since there is one for every few
tokens: `stream_event`, and `thinking_tokens`, which says how long the model has
thought. In ornith's lane of the fifth run, the second kind alone made 6,524 of
7,289 lines
([skippedLines](../src/main/engines/claude-agent-sdk.ts#skippedLines)). A
`stream_event` carries one of the Anthropic streaming events from [Wire
formats](wire-formats.md), which is how the transcript shows the answer as it
is written.

```widget claude-code-protocol
One recorded turn, message by message. Go from round to round, and click a
message to see what it is for and what was in it.
```

## Who decides what

| Concern | Claude Code lanes | CTB Code lanes |
|---|---|---|
| The loop | inside the `claude` process | [loop.ts](../src/main/agent/loop.ts) |
| Tools | Claude Code's ~25 | CTB Code's 8 |
| System prompt | Claude Code's (`preset: "claude_code"`) | [system-prompt.ts](../src/main/agent/system-prompt.ts) |
| Permission rules | Claude Code's settings and rules; it asks CTB Code only when they say *ask* | [permissions.ts](../src/main/agent/permissions.ts) |
| Step mode | before tools only, through a `PreToolUse` hook | before requests and tools |
| Context | Claude Code compacts on its own | trimming and compaction in the loop |
| HTTP to the model | made by Claude Code, not visible to CTB Code | recorded in the Trace tab |

That last row is the main limit: CTB Code sees the protocol, not Claude
Code's own HTTP requests, so it cannot pause before them or show their
bodies. The stream events and the `result` message still give the tokens,
cost and timing.

## Settings the lane sets

From `start()` in the engine:

- `systemPrompt: {type: "preset", preset: "claude_code"}`: Claude Code's own
  prompt, as in the terminal.
- `settingSources: ["project", "local"]`: the project's `CLAUDE.md` and
  `.claude/settings.json` apply, your personal `~/.claude` does not, so all
  lanes get the same instructions. Settings can turn your own on.
- `settings: {claudeMdExcludes: […], autoMemoryEnabled: false}`: for your
  notes, leaving `user` out is not enough. Claude Code reads the `CLAUDE.md`
  of every folder above the one it works in, and your home folder is one of
  them, with `~/.claude/CLAUDE.md` in it. It also brings along what it has
  remembered from your own sessions in the folder. These two settings keep
  both out
  ([projectOnlySettings](../src/main/engines/claude-code-lane.ts#export%20function%20projectOnlySettings)).
- `disableClaudeAiConnectors: true`, and a list of `disallowedTools`: your
  account stays out as well. Signed in with a Claude account, Claude Code adds
  the connectors that account has, and tools that act for it: scheduled
  tasks, messages to your phone, files for your projects. A lane that asks
  before nothing should not have those, and neither should a comparison
  ([BEYOND_THE_LANE](../src/main/engines/claude-code-lane.ts#export%20const%20BEYOND_THE_LANE)).
- `maxTurns`: how many model requests one message of yours may lead to, from
  *Max model requests per message* in Settings. Claude Code then ends the turn,
  and *continue* gives it as many again. The summaries it writes of a long
  conversation do not count, and neither do the requests of its subagents. An
  agent that you define can have a limit of its own, but the ones that come
  with Claude Code have none. So the lane counts their requests, and stops a
  subagent that has made as many
  ([onSubagent](../src/main/engines/claude-agent-sdk.ts#private%20onSubagent)).
  With another model than Claude, the lane also ends a turn that only reads and sums
  up ([Context for a long
  task](context-for-a-long-task.md#a-lane-that-only-sums-up)).
- `includePartialMessages: true`: send the stream events.
- `canUseTool`: called when Claude Code's rules say *ask*.
- `resume`: the saved session id, so a lane picks up its conversation after
  CTB Code restarts.

## Claude Code with another model

Claude Code speaks the Anthropic Messages format, and some other servers do
too. Point it at one with environment variables and the whole harness runs on
a different model:

```
ANTHROPIC_BASE_URL=https://api.z.ai/api/anthropic
ANTHROPIC_AUTH_TOKEN=<your Z.ai key>
ANTHROPIC_MODEL=glm-5.4                 # plus the opus/sonnet/haiku defaults
CLAUDE_CODE_SUBAGENT_MODEL=glm-5.4      # subagents too
CLAUDE_CODE_MAX_CONTEXT_TOKENS=1000000  # the model's window
CLAUDE_CODE_MAX_OUTPUT_TOKENS=32768     # its longest answer
```

That is the "Claude Code harness · GLM-5.4" profile. Compare it with the
"GLM-5.4 · Z.ai" lane, the same model in CTB Code's loop: what differs is the
harness alone. (Claude Code's own cost figure comes from its built-in price
table, which does not know GLM's prices; trust the lane's meter instead.)

A model on a server of your own needs four things more:

- **Its window.** Claude Code cannot ask Ollama for one, so there the lane
  runs on a copy of the model that has it written in
  ([What fills the window](what-fills-the-window.md)).
- **Patience.** Claude Code gives up on an answer after five minutes without
  a byte, and on a subagent after ten. A local model can be silent for longer
  than that and still be at work: reading a long prompt, or writing a long
  tool call, which Ollama sends only once it is whole. So the lane turns
  those limits off
  ([NEVER_HANG_UP](../src/main/engines/claude-code-lane.ts#const%20NEVER_HANG_UP)).
- **The same start.** Claude Code puts a line before its instructions that is
  meant for Anthropic: its version, and a fingerprint of your first message.
  Anthropic takes the line out. Any other server reads it as part of the prompt
  ([Claude Code's documentation](https://code.claude.com/docs/en/llm-gateway-protocol#system-prompt-attribution-block)).
  But a server can use what it has read of a prompt again only up to the first
  difference ([The window and the cache](the-window-and-the-cache.md)). So for
  every other task it had to read all the instructions and tools anew, though
  they were the same as before. The lane leaves that line out
  ([SAME_START](../src/main/engines/claude-code-lane.ts#const%20SAME_START)). On
  one computer, a conversation then began after 17 seconds instead of 81
  ([A model on your own
  computer](a-model-on-your-computer.md#a-larger-window-and-another-harness)).
- **Shorter reads.** One `Read` returns up to 25,000 tokens of a file,
  whatever the window, and that by Claude Code's own count. In a window of
  65,536 a single file can leave no room to work. So the lane sets the limit
  to a tenth of the room there is
  ([readLimit](../src/main/engines/claude-code-lane.ts#export%20function%20readLimit)).
  A `Read` that is cut short says so, but in a system message, and the
  templates of some local models leave those out. So a `PostToolUse` hook
  writes it at the end of the result, with the call that goes on from there
  ([withWhereItStops](../src/main/engines/claude-code-lane.ts#export%20function%20withWhereItStops)).

## A clean environment

A Claude Code started from *inside* another Claude Code session inherits
variables such as `CLAUDECODE=1` that change how it behaves. If you launch CTB
Code from a terminal in Claude Code, that is exactly what would happen. So the
lane removes those variables before starting the process, keeping only the
ones a person sets on purpose ([env.ts](../src/main/env.ts)).

## Logging in

Claude Code lanes on Claude models use Claude Code's own login, which is
separate from Claude Desktop's. If the lane says it is not logged in, run
`claude auth login` in a terminal once.

## Try it

- Send the same task to *Claude Code harness · GLM-5.4* and to *GLM-5.4 · Z.ai*
  (GLM in CTB Code's loop). It is one model in two harnesses: compare the tool
  calls each makes, the tokens, and the context before the first message.
- In the Trace tab of the Claude Code lane, filter to **protocol**, and find the
  messages of the turn above.
