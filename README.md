# CTB Code

An educational desktop coding agent. Run a local model, GLM-5.4 and Claude
Code side by side on the same task, and look inside each agent while it
works: every model request, every tool call, every permission decision, and
what fills the context window.

Built like Claude Desktop's Code tab (Electron, React, TypeScript, Vite), with
a similar interface. CTB Code is an independent project, not affiliated with
Anthropic.

## What it does

- **Side-by-side lanes.** A session runs up to five lanes at once, each a
  model in a harness, each in its own git worktree (or copy) of your project.
  One message goes to all of them; lanes on the same model of your own take turns.
  **Compare changes** shows every lane's diff.
- **Two harnesses.** CTB Code's own agent loop, small enough to read in one
  sitting, with adapters for the Anthropic Messages API, any OpenAI-compatible
  server (GLM on Z.ai, LM Studio, vLLM, oMLX…) and Ollama. And the real Claude Code,
  run through the Claude Agent SDK as Claude Desktop runs it.
- **An inspector per lane.**
  - *Loop*: where the agent is in its loop, live.
  - *Trace*: the exact HTTP requests and raw streamed responses (keys
    masked), or for Claude Code the JSON protocol between the SDK and the
    `claude` process.
  - *Context*: what fills the context window, and what was cached.
  - *Changes*: the lane's diff.
- **Step mode.** Pause before every model request (and see the exact body
  about to be sent) and before every tool call.
- **Learn.** Nine chapters on how coding agents work, linked into the real
  source code, which the app can show you ([docs/](docs/01-what-is-a-coding-agent.md);
  also on the web at <https://ctbot000.github.io/ctb-code/>), and a
  [scorecard](docs/10-scorecard.md) of real runs, each lane's model and
  harness scored, with the specs of each model and each run's session
  published read-only, as the app shows it.
- **CTB Code Internal.** A book on how large language models and AI coding
  agents work, from tokens up, written as CTB Code runs real tasks and
  learns from them, with figures and tools to try drawn from those runs
  ([book/](book/index.md); also on the web at
  <https://ctbot000.github.io/ctb-code/book/>).

## Run it

Requires Node.js 22 or later and git. Developed on macOS.

```bash
npm install
```

```bash
npm run dev
```

`npm start` runs a production build instead.

## Set up the models

Each lane needs its model set up once. Keys are read from environment
variables in the shell you start CTB Code from; the app never asks for them.

| Lane | Setup |
|---|---|
| Local · ornith-1.5:9b | Install [Ollama](https://ollama.com), then `ollama pull ornith-1.5:9b` (6.6 GB; fits a 16 GB Mac) |
| GLM-5.4 · Z.ai, Claude Code harness · GLM-5.4 | `export ZAI_API_KEY=…` (pay-as-you-go or GLM Coding Plan key; CTB Code finds the right endpoint) |
| Claude Code · Opus 5.6 / Sonnet 5.6 | `claude auth login` once. Claude Code's login is separate from Claude Desktop's. |
| Claude Opus 5.5 · API, Claude Haiku 5.5 · API | Install Anthropic's CLI (`brew install anthropics/tap/ant`), then `ant auth login`, or set `ANTHROPIC_API_KEY`. Either way it uses a Claude Console account, billed apart from any claude.ai plan. |
| Models on another computer of yours | In **Settings**, choose **Add server**, and give its address and the name of the variable that holds its key. CTB Code asks it which models it runs, and offers each for its own loop and for Claude Code's harness ([Your own models](docs/08-comparing-models.md)). |
| Claude Code harness · local ornith-1.5 | Same as the local lane. It runs on a copy of the model with a larger window, which CTB Code makes: `ctb-code/ornith-1.5:9b-64k` in `ollama list`. The copy takes no extra space. |

If you use `ant auth login`, keep Claude Code's own login current too: when
Claude Code's login has expired, it can switch to the Console sign-in without
asking, which bills your Console organization.

**Settings** shows which providers and servers of your own are ready, and lets
you edit or add model profiles (any OpenAI-compatible server or Ollama model).

## Where things live

| What | Where | Override |
|---|---|---|
| Lane workspaces (worktrees, copies) | `~/.ctb-code/workspaces` | `CTB_CODE_HOME` |
| Settings and saved sessions | `~/Library/Application Support/CTB Code` | `CTB_CODE_USER_DATA` |

A worktree lane works on its own branch, `ctb/…`, in your repository.
Removing the lane removes the worktree and the branch, unless the agent
committed to it.

## Safety

The agent runs commands on your machine. In the default permission mode it
asks before every edit and every command that is not plainly read-only;
*Bypass permissions* runs everything without asking. Commands get an
environment with API keys and tokens removed, and file tools cannot reach
outside the lane's workspace. A web page that an agent opens to check its work
runs in a hidden window that reaches nothing but that workspace. See
[Permissions](docs/04-permissions.md) and [Tools](docs/03-tools.md).

## Tests

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run e2e
```

`npm test` covers the agent loop (against a scripted mock model) and the
permission gate. `npm run e2e` builds the app and drives it with Playwright
against a mock OpenAI-compatible server. To run the end-to-end test against
real models (costs a little):

```bash
CTB_LIVE=1 CTB_LIVE_PROFILES=local-ornith-1.5,glm-5.4,claude-code-glm npx playwright test e2e/live.spec.ts
```

The test answers the lanes' permission prompts itself. It allows only what
stays inside its temp folder and denies the rest
([live-permits.ts](e2e/live-permits.ts)), so a model that wanders cannot change
files elsewhere on your machine.

## Libraries

Electron, electron-vite, React, Tailwind CSS, zustand, lucide-react,
react-markdown with remark-gfm and rehype-highlight; the official
`@anthropic-ai/sdk`, `openai` and `ollama` clients; `@anthropic-ai/claude-agent-sdk`;
zod for tool schemas; jsdiff; ripgrep via `@vscode/ripgrep`; vitest and
Playwright. Why each, and how the app is put together:
[How CTB Code is built](docs/09-how-ctb-code-is-built.md).

## License

MIT
