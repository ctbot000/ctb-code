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

Not every server that speaks OpenAI's format does so to the letter. Gemini's
sends each call whole, without an `index`, and says at the end that it stopped
for `stop` ([others have recorded
it](https://github.com/StartupBros-com/hov-router/issues/1132)). So the adapter
tells calls apart by their `id`, too
([slotFor](../src/main/providers/openai.ts#function%20slotFor)), and an answer
with a call in it counts as one, whatever its reason to stop.

## Usage and stop reasons

| | Tokens in | Tokens out | Cache | Why it stopped |
|---|---|---|---|---|
| Anthropic | `input_tokens` | `output_tokens` | `cache_read_input_tokens`, `cache_creation_input_tokens` | `stop_reason`: `tool_use`, `end_turn`, `max_tokens`, `model_context_window_exceeded`, `refusal` |
| OpenAI | `prompt_tokens` | `completion_tokens` | `prompt_tokens_details.cached_tokens` | `finish_reason`: `tool_calls`, `stop`, `length`, (Z.ai) `model_context_window_exceeded`, `sensitive` |
| Ollama | `prompt_eval_count` | `eval_count` | `prompt_eval_cached_count` | `done_reason`: `stop`, `length` |

Each adapter maps these onto one neutral form, so the loop asks one question:
did the model call a tool?

OpenRouter and Kilo say one thing more, in both formats: what the request cost, in
dollars, as `usage.cost`. The lane shows that, and not what the list prices come to
([costIn](../src/main/providers/openai.ts#export%20function%20costIn)). Claude Code
makes its own guess, from prices that it knows only for Claude. But it hands on what
the server said, and the lane reads it there.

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

Gemini keeps its reasoning to itself, and signs its tool calls instead. The
signature comes with the call, in `extra_content.google.thought_signature`, and
has to go back with it. If it does not, [the next request gets a
400](https://github.com/StartupBros-com/hov-router/issues/1132), and the agent
is stuck after its first tool call. So the adapter keeps whatever a server
sends along with a call, and returns it all
([StreamingCall](../src/main/providers/openai.ts#interface%20StreamingCall)).
A call that Gemini did not write as one, but in its text, has no signature. For
that Google has a stand-in
([UNSIGNED](../src/main/providers/openai.ts#const%20UNSIGNED)).

OpenRouter and Kilo have models of many makers, and one form for what they think:
`reasoning_details`, a list of pieces. A piece is text, or a summary, or locked up so
that only its maker can read it, and some are signed. While a model calls tools, [all
of it has to go back
unmodified](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens). But it
arrives in fragments, and their `index` is no help: many pieces have the same one. So
the adapter puts them together as [OpenRouter's own
client](https://github.com/OpenRouterTeam/ai-sdk-provider/blob/main/src/chat/index.ts)
does. Text joins the text before it, until a signature closes that. What is locked up
stays as it is ([addTo](../src/main/providers/openai.ts#function%20addTo)).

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
- **Gemini**: the same, but it knows no effort `max`, so that becomes `xhigh`.
  And Google reads a tool's schema as [one of its
  own](https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta),
  which has fewer words than JSON Schema. For one word that it does not know it
  refuses the whole request. Its own API says so even before it asks for a key:
  *Unknown name "propertyNames" … Cannot find field*. (The address for OpenAI's
  format wants a key first, and we have none to try it with.) So the adapter
  leaves such words out
  ([forGoogle](../src/main/providers/openai.ts#function%20forGoogle)). Of CTB
  Code's tools that is `additionalProperties`. Claude Code's tools have four
  more. The harness checks the arguments anyway.
- **Claude on OpenRouter**: `cache_control`, since OpenRouter [remembers a prompt for
  Claude only when it is asked
  to](https://openrouter.ai/docs/guides/best-practices/prompt-caching). Kilo asks by
  itself. Six older Qwen and DeepSeek models on OpenRouter want a mark of their own on
  single messages, which CTB Code does not set.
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

A key can also be one too many. Kilo's free models answer a request without a
key, and refuse one with a key that they do not know. The SDKs of OpenAI and
Anthropic insist on having one. So for a server that needs none, the adapter
gives the SDK a placeholder, and takes the header with it out of the request
([Authorization](../src/main/providers/openai.ts#Authorization:%20null)).

## From one format into another

Claude Code speaks Anthropic's format and no other. Kilo, OpenRouter and Z.ai
have an address for that, next to the one for OpenAI's. Google has none, and
NVIDIA's says *model not found* for every model that we tried. And Kilo runs a few
models in a way of its own, which know OpenAI's format alone. So for all of these in
Claude Code's harness, CTB Code has a translator, on this computer
([translator.ts](../src/main/providers/translator.ts)). It reads each request into the neutral conversation, and the same adapter sends it that CTB
Code's own loop uses. The answer it writes down again as Anthropic's API would
stream it.

Most of it has a counterpart. These things do not:

- **System messages in the middle.** Claude Code writes some into the
  conversation, for example which tools there are to find. Many models' templates
  allow one only at the start. So those before the first answer join the
  instructions, and the others go into a user message, between
  `<system-reminder>` tags
  ([readRequest](../src/main/providers/translator.ts#export%20function%20readRequest)).
- **Tools that are held back.** Claude Code sends 11 tools whole, and of the
  others only the names. The model looks one up with `ToolSearch`. The result is
  a mere reference, and Anthropic's API puts the tool in its place. Here the
  translator does that. It saves a lot: a first request with all of the tools has
  84 KB, and this way 50.
- **What came with a call.** Claude Code keeps the id of a call, its name and its
  input, and nothing else. But Gemini wants its signature back. So the translator
  keeps each call as the server wrote it, and puts that in when the call returns.
- **An id for each call.** Some servers count from `call_0` in every answer, and
  Claude Code tells calls apart by their ids. So one that was there before gets a
  new one.
- **Thinking goes one way.** Claude Code gets it, and shows it. When it comes
  back, the translator leaves it out.
- **Web search.** Anthropic's servers do that themselves, and these have nothing
  like it. So the lane does not get the tool, rather than one that always fails.

Errors need a translation, too. Claude Code does what two headers say:
`x-should-retry`, and `retry-after`, up to a minute. When a prompt is too long, it
sums the conversation up. It tells that from the words of the error, and knows
NVIDIA's (*maximum context length*) and Google's (*maximum number of tokens
allowed*) as well as Anthropic's. CTB Code's loop had to learn them
([contextOverflow](../src/main/providers/types.ts#export%20function%20contextOverflow)).

## When a request fails

An error has to answer two questions: what is wrong, and is it worth trying
again? Every server puts the answers in a place of its own:

| | What is wrong | When to try again |
|---|---|---|
| Z.ai | `error.message` | it does not say |
| Google | `error.message`, inside a list | `retryDelay` in `error.details` |
| OpenRouter | `error.message` or `error.metadata.raw` | `Retry-After` or `X-RateLimit-Reset` |
| Kilo | `error.message` or `message` | not if `x-should-retry` is `false` |
| NVIDIA | `detail`, `title` or `message` | it does not say |

OpenRouter passes requests on to other servers. When one of those refuses, its
words are in `metadata.raw`, and `message` says no more than *Provider returned
error*. The reset is a time in milliseconds, and Google's delay a text such as
`"13s"`.

The adapter looks in all of these places
([errorIn](../src/main/providers/types.ts#export%20function%20errorIn),
[wordsOf](../src/main/providers/openai.ts#function%20wordsOf)), so that the
transcript has the server's own words. What the loop does then is in [The agent
loop](the-agent-loop.md#23-request-and-stream).

And a request can fail after HTTP has said that all is well. OpenRouter answers
`200 OK` as soon as a server behind it takes the request. What goes wrong after
that comes [in the stream](https://openrouter.ai/docs/api_reference/errors-and-debugging),
with the status it would have had as its `code`:

```json
{ "error": { "code": 429, "message": "Rate limit exceeded" },
  "choices": [{ "index": 0, "delta": { "content": "" }, "finish_reason": "error" }] }
```

## Try it

- Run the same prompt on *Claude Opus 5.5 · API* and on *GLM-5.4 · Z.ai*, then
  compare the first request of each in the **Trace** tab: one conversation, two
  shapes.
- Open the response to one of them. The events are there exactly as the server
  sent them.
- With a key for NVIDIA or Google, run *Claude Code harness · Nemotron 3.5 Super
  VL · NVIDIA* or *· Gemini Helium · Google*. Its **Trace** tab has what Claude
  Code's requests became in OpenAI's format.
