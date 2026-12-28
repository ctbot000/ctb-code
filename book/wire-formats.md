# Wire formats

"Calling a model" is an HTTP POST with a JSON body, answered by a stream of
small events. Every provider agrees on that much and disagrees on the rest.
CTB Code speaks three formats, and its agent loop sees none of them. It works
with a conversation in a format of its own
([conversation.ts](../src/main/agent/conversation.ts)), and one adapter per
provider's format translates.

To see the real thing, open a lane's **Trace** tab: every request is recorded
exactly as it left the machine (API keys masked), and every response as the
raw bytes the server streamed back ([wire.ts](../src/main/providers/wire.ts)).
The trick is small: all three SDKs accept a custom `fetch`, and CTB Code's
copies the response stream with `tee()`, one branch for the SDK, one for the
inspector.

## One exchange, three ways

The model asks to read `math.js`; the agent answers with the file.

**Anthropic Messages**: `POST /v1/messages` ([anthropic.ts](../src/main/providers/anthropic.ts))

```json
{ "system": "You are CTB Code…",
  "tools": [{ "name": "Read", "input_schema": { … } }],
  "messages": [
    { "role": "user", "content": [{ "type": "text", "text": "Fix the bug in math.js" }] },
    { "role": "assistant", "content": [
        { "type": "thinking", "thinking": "…", "signature": "…" },
        { "type": "tool_use", "id": "toolu_01", "name": "Read", "input": { "file_path": "math.js" } } ] },
    { "role": "user", "content": [
        { "type": "tool_result", "tool_use_id": "toolu_01", "content": "     1\tfunction add(a, b) {…" } ] } ] }
```

Everything is a typed block in a `content` array. The tool call lives in the
assistant's content; its result goes back in the next *user* message.

**OpenAI Chat Completions**: `POST /chat/completions`, used for GLM on Z.ai
and any OpenAI-compatible server ([openai.ts](../src/main/providers/openai.ts))

```json
{ "messages": [
    { "role": "system", "content": "You are CTB Code…" },
    { "role": "user", "content": "Fix the bug in math.js" },
    { "role": "assistant", "content": null, "reasoning_content": "…",
      "tool_calls": [{ "id": "call_1", "type": "function",
        "function": { "name": "Read", "arguments": "{\"file_path\":\"math.js\"}" } }] },
    { "role": "tool", "tool_call_id": "call_1", "content": "     1\tfunction add(a, b) {…" } ],
  "tools": [{ "type": "function", "function": { "name": "Read", "parameters": { … } } }] }
```

The system prompt is just the first message. Tool calls sit in a separate
field, with `arguments` as a JSON *string*, and each result is its own
`role: "tool"` message.

**Ollama native**: `POST /api/chat` ([ollama.ts](../src/main/providers/ollama.ts))

```json
{ "messages": [
    { "role": "system", "content": "You are CTB Code…" },
    { "role": "user", "content": "Fix the bug in math.js" },
    { "role": "assistant", "content": "",
      "tool_calls": [{ "function": { "name": "Read", "arguments": { "file_path": "math.js" } } }] },
    { "role": "tool", "tool_name": "Read", "content": "     1\tfunction add(a, b) {…" } ],
  "options": { "num_ctx": 16384, "num_predict": 4096 }, "keep_alive": "30m",
  "truncate": false, "shift": false }
```

Like OpenAI's, but `arguments` is an object, calls have no ids (a result
names its tool instead), and `options` sets the context window.

```widget wire-formats
The same exchange, as the loop keeps it and as each adapter sends it. Pick a
part, then go from one format to the next to see where it went.
```

## Streaming

| | Transport | Shape |
|---|---|---|
| Anthropic | Server-Sent Events | `message_start`, then `content_block_start` / `content_block_delta` / `content_block_stop` per block, `message_delta` (stop reason, usage), `message_stop` |
| OpenAI | Server-Sent Events | `choices[0].delta` chunks; a tool call's arguments arrive in pieces keyed by `index`; ends with `data: [DONE]` |
| Ollama | newline-delimited JSON | one object per line; the last one has `done: true` and the token counts |

A tool call's arguments stream in as fragments of JSON (`{"file_` …
`path": "ma` …). The transcript shows them as they arrive, but nothing runs
until the call is complete and validated.

## Usage and stop reasons

| | Tokens in | Tokens out | Cache | Why it stopped |
|---|---|---|---|---|
| Anthropic | `input_tokens` | `output_tokens` | `cache_read_input_tokens`, `cache_creation_input_tokens` | `stop_reason`: `tool_use`, `end_turn`, `max_tokens`, `model_context_window_exceeded`, `refusal` |
| OpenAI | `prompt_tokens` | `completion_tokens` | `prompt_tokens_details.cached_tokens` | `finish_reason`: `tool_calls`, `stop`, `length`, (Z.ai) `model_context_window_exceeded`, `sensitive` |
| Ollama | `prompt_eval_count` | `eval_count` | `prompt_eval_cached_count` | `done_reason`: `stop`, `length` |

Each adapter maps these onto one neutral form, so the loop asks one question:
did the model call a tool?

An answer that is cut off in the middle of a tool call stops for the same
reasons as any other: its own limit (`max_tokens`, `length`) or the window's
end (`model_context_window_exceeded`). Ollama is the exception, for models
whose calls llama.cpp's server reads, such as ornith. In place of its last
line comes an error, without token counts
([ollama/ollama#19493](https://github.com/ollama/ollama/issues/19493)):

```json
{ "error": "llama-server returned invalid tool call arguments for \"Write\": unexpected end of JSON input" }
```

The adapter knows this one and reports what it means, a call to `Write` that
was cut off ([cutOffCall](../src/main/providers/ollama.ts#function%20cutOffCall)).

oMLX, a server for models on a Mac, leaves such a call out (version 0.8.9).
The answer ends with `finish_reason: "length"`, and nothing says that the
model was calling a tool. Only the count shows it: 900 tokens written, and
hardly any text there. So the adapter compares the two, and the loop asks the
model for a shorter call
([lostCall](../src/main/providers/openai.ts#const%20lostCall)).

## Thinking

Models that reason before answering return that reasoning too, each in its own
way: Anthropic as `thinking` blocks with a cryptographic `signature`, GLM as
`reasoning_content`, some local models as `<think>…</think>` inside the text
([ContentSplitter](../src/main/providers/text-tool-calls.ts#export%20class%20ContentSplitter)
separates it, even when a tag is split across chunks).

Reasoning has to go back unchanged in later requests: Claude verifies the
signature, and GLM is told to keep earlier reasoning in context
(`clear_thinking: false`). So each assistant message keeps the provider's
*native* copy, and the adapter replays it byte for byte when the next request
goes to the same provider.

## What each lane adds to the request

- **Claude**: `thinking: {type: "adaptive"}` (the model decides how much to
  think), `output_config.effort`, `cache_control` for prompt caching,
  `eager_input_streaming` on each tool, and server-side fallbacks for models
  that support them.
- **GLM on Z.ai**: `thinking: {type: "enabled", clear_thinking: false}`,
  `tool_stream: true` (stream tool arguments), `reasoning_effort`.
- **Any OpenAI-compatible server**: `stream_options.include_usage`, so the
  last chunk carries token counts, and `reasoning_effort` when the profile
  sets an effort. A server that refuses one of them gets the request again
  without it. The effort is the same in every request of a lane: some models
  are told of it at the very start of the prompt, so another one would make
  the server read the whole conversation again.
- **Ollama**: `num_ctx`, `num_predict`, `keep_alive`, and `think` for
  models that can; `truncate: false` and `shift: false`, so that it never
  drops the start of a conversation that is too long
  ([What fills the window](what-fills-the-window.md)).

Many servers for models of your own speak two formats, OpenAI's and
Anthropic's. So the same model can run in both harnesses: CTB Code's loop
talks to `/v1/chat/completions`, and Claude Code to `/v1/messages`.

Z.ai has two OpenAI-compatible endpoints, pay-as-you-go and the GLM Coding
Plan, and a key works on only one. CTB Code tries each with a one-token
request and remembers which answered
([findZaiEndpoint](../src/main/providers/registry.ts#export%20async%20function%20findZaiEndpoint)).

## Try it

- Run the same prompt on *Claude Opus 5.5 · API* and on *GLM-5.4 · Z.ai*, then
  compare the first request of each in the **Trace** tab: one conversation, two
  shapes.
- Open the response to one of them. The events are there exactly as the server
  sent them.
