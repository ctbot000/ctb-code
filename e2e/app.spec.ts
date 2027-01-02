import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { parseContents } from '../src/shared/book'
import type { HostModel, HostOffer } from '../src/shared/host-models'
import { startMockAnthropic } from '../test/helpers/mock-anthropic'
import { startMockOllama } from '../test/helpers/mock-ollama'
import { startMockOpenAI, type MockServer } from '../test/helpers/mock-openai'

// End to end: the real app, the real agent loop and tools, a fake model.
// Run with `npm run e2e` (it builds first).

let app: ElectronApplication
let page: Page
let mock: MockServer
let root: string
let repo: string

test.beforeAll(async () => {
  mock = await startMockOpenAI()
  root = mkdtempSync(join(tmpdir(), 'ctb-e2e-'))
  repo = join(root, 'demo-project')
  mkdirSync(repo)
  writeFileSync(join(repo, 'README.md'), '# Demo\n\nA tiny project for the end-to-end test.\n')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('commit', '-q', '-m', 'init')

  app = await electron.launch({
    args: ['.'],
    // Claude Code keeps its conversations here too, and finds no login of yours.
    env: { ...process.env, CTB_CODE_USER_DATA: join(root, 'user-data'), CTB_CODE_HOME: join(root, 'home'), CLAUDE_CONFIG_DIR: join(root, 'claude') }
  })
  page = await app.firstWindow()
  await page.setViewportSize({ width: 1500, height: 950 })
})

test.afterAll(async () => {
  await app?.close()
  await mock?.close()
  rmSync(root, { recursive: true, force: true })
})

test('home page renders', async () => {
  await expect(page.getByText('Run coding agents side by side')).toBeVisible()
  await page.screenshot({ path: 'test-results/01-home.png' })
})

test('the start page says when the app is behind its folder', async () => {
  const notice = page.getByRole('status')
  await expect(notice).toHaveCount(0)
  // The folder moves on while the page is open, and you come back to it.
  const behind = 'This CTB Code was built from 6f8e8e3 of 2026-12-16, and its folder has newer code. Restart it to use that.'
  const answer = (text: string | null) =>
    app.evaluate(({ ipcMain }, text) => {
      ipcMain.removeHandler('app:newer-code')
      ipcMain.handle('app:newer-code', () => text)
    }, text)
  await answer(behind)
  await page.evaluate("window.dispatchEvent(new Event('focus'))")
  await expect(notice).toHaveText(behind)
  await page.screenshot({ path: 'test-results/01b-behind.png' })
  await answer(null)
  await page.evaluate("window.dispatchEvent(new Event('focus'))")
  await expect(notice).toHaveCount(0)
})

test('every model that a hosted API has can be picked: for a new session, an open one, and the settings', async () => {
  const model = (n: number, more: Partial<HostModel> = {}): HostModel => ({
    id: `acme/model-${n}`,
    name: `Model ${n}`,
    released: '2026-06-01',
    contextWindow: 1_000_000,
    efforts: ['high'],
    pricing: { input: 1, output: 4, source: 'a list' },
    ...more
  })
  const free = { input: 0, output: 0, source: 'free plan' }
  const offers: HostOffer[] = [
    {
      host: 'kilo',
      status: { id: 'kilo', label: 'Kilo Gateway', ok: true, onlyFree: true, detail: 'Make a key for the others.' },
      models: [model(1, { id: 'acme/glyph', name: 'Glyph', released: '2026-12-30', pricing: free, learns: true }), model(2, { id: 'acme/tiny', name: 'Tiny', contextWindow: 16_384, pricing: free }), model(3)],
      leftOut: 54
    },
    { host: 'openrouter', status: { id: 'openrouter', label: 'OpenRouter', ok: false, detail: 'Make a key.' }, models: Array.from({ length: 400 }, (_, n) => model(n)), leftOut: 0 },
    { host: 'nvidia', status: { id: 'nvidia', label: 'NVIDIA', ok: true, detail: 'NVIDIA_API_KEY is set.' }, models: [], leftOut: 0, problem: 'NVIDIA’s models are not to be had now: HTTP 503.' }
  ]
  await app.evaluate(({ ipcMain }, offers) => {
    ipcMain.removeHandler('models:hosted')
    ipcMain.handle('models:hosted', () => offers)
  }, offers)
  const search = page.getByPlaceholder(/^Search by name/)
  const button = (name: string) => page.getByRole('button', { name, exact: true })

  await page.getByRole('button', { name: /^More models/ }).click()
  await expect(page.getByText('403 models, the newest first')).toBeVisible()
  await expect(page.getByText('NVIDIA’s models are not to be had now: HTTP 503.')).toBeVisible()
  // Only those in sight are drawn.
  expect(await page.getByRole('button', { name: / in CTB Code’s loop$/ }).count()).toBeLessThan(40)
  await page.screenshot({ path: 'test-results/01c-models.png' })
  // All the words have to be there, in the name, the id or the host.
  await search.fill('model openrouter 399')
  await expect(page.getByText('1 model, the newest first')).toBeVisible()
  await expect(page.getByText('needs OPENROUTER_API_KEY')).toBeVisible()
  await search.fill('')
  await page.getByLabel('Free only').check()
  await expect(button('Kilo 2')).toBeVisible()
  await expect(button('OpenRouter 0')).toBeVisible()
  // Claude Code would fill its window before it had begun.
  await expect(button('Tiny from Kilo in Claude Code’s harness')).toBeDisabled()
  for (const where of ['CTB Code’s loop', 'Claude Code’s harness']) {
    await button(`Glyph from Kilo in ${where}`).click()
    await expect(button(`Glyph from Kilo in ${where}`)).toHaveAttribute('aria-pressed', 'true')
  }
  await page.keyboard.press('Escape')
  await expect(search).toHaveCount(0)
  await expect(page.getByText('Glyph · Kilo', { exact: true })).toBeVisible()
  await expect(page.getByText('Claude Code harness · Glyph · Kilo', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/01d-picked.png' })

  // In a session, it is one more lane.
  await page.evaluate(async (folder) => window.ctb.createSession({ folder, title: 'Picked', profileIds: ['kilo/acme/glyph'], isolation: 'worktree', permissionMode: 'default' }), repo)
  await page.getByText('Picked', { exact: true }).click()
  await page.getByRole('button', { name: 'Add lane' }).click()
  await page.getByRole('button', { name: /^More models/ }).click()
  await search.fill('kilo model-3')
  await button('Model 3 from Kilo in CTB Code’s loop').click()
  await expect(page.getByText('Model 3 · Kilo', { exact: true }).first()).toBeVisible()
  await expect(search).toHaveCount(0)

  // In the settings, it comes with its form, and is yours once you save it.
  const ids = () => page.evaluate(async () => (await window.ctb.getSettings()).profiles.map((p) => p.id).filter((id) => id.includes('acme')))
  await button('Settings').click()
  await button('Choose a model').click()
  await search.fill('model-7')
  await button('Model 7 from OpenRouter in Claude Code’s harness').click()
  await expect(page.getByLabel('Base URL (empty: your Claude Code login)')).toHaveValue('https://openrouter.ai/api')
  await expect(page.getByLabel('Price out')).toHaveValue('4')
  expect(await ids()).toEqual(['kilo/acme/glyph', 'claude-code-kilo/acme/glyph', 'kilo/acme/model-3'])
  await button('Save profile').click()
  await expect.poll(ids).toContain('claude-code-openrouter/acme/model-7')
})

test('a lane runs the loop: streams, reads a file, asks before running a command', async () => {
  await page.evaluate(async (url) => {
    const settings = await window.ctb.getSettings()
    settings.profiles.push({
      id: 'mock',
      label: 'Mock model',
      description: 'A scripted fake model for tests',
      engine: 'builtin',
      provider: 'openai',
      model: 'mock-model',
      baseUrl: url,
      apiKeyEnv: '',
      contextWindow: 32768,
      maxOutputTokens: 4096,
      pricing: { input: 1, output: 2 }
    })
    await window.ctb.setSettings(settings)
  }, mock.url)
  await page.evaluate(
    async (folder) => window.ctb.createSession({ folder, title: 'E2E session', profileIds: ['mock'], isolation: 'worktree', permissionMode: 'default' }),
    repo
  )
  await page.getByText('E2E session').click()
  await expect(page.getByText('Mock model').first()).toBeVisible()

  const composer = page.getByPlaceholder('Ask the agent…')
  await composer.fill('What is in the README?')
  await composer.press('Enter')
  await expect(page.getByText('All done: the tool worked.')).toBeVisible()
  await expect(page.getByText('README.md').first()).toBeVisible()
  // The message carries the build that took it: the commit this checkout is at.
  const commit = execFileSync('git', ['log', '-1', '--abbrev=7', '--format=%h'], { encoding: 'utf8' }).trim()
  await expect(page.getByTitle(new RegExp(`CTB Code ${commit} of `))).toHaveText('What is in the README?')

  // A command needs permission in the default mode.
  await expect(page.getByText('Idle', { exact: true })).toBeVisible()
  await composer.fill('Please run a command')
  await composer.press('Enter')
  await expect(page.getByText('Run this command?', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/02-permission.png' })
  await page.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.getByText('All done: the tool worked.')).toHaveCount(2)

  // The model saw the command's output in the tool result.
  const last = mock.requests.at(-1)!
  const toolMessage = (last['messages'] as Array<{ role: string; content: string }>).findLast((m) => m.role === 'tool')
  expect(toolMessage?.content).toContain('mock-ran')

  // The inspector shows the wire traffic.
  await page.getByTitle('Inspector: see inside this agent').click()
  await page.getByRole('button', { name: /^Trace/ }).click()
  await expect(page.getByText(/POST 127\.0\.0\.1:\d+\/v1\/chat\/completions/).first()).toBeVisible()
  await page.screenshot({ path: 'test-results/03-inspector.png' })
})

test('lanes on one local model take turns', async () => {
  // Each lane runs a command for two seconds, and then says so.
  const ollama = await startMockOllama({ 'qwen4:8b': {} }, undefined, ({ messages }) =>
    messages.at(-1).role === 'tool' ? { content: 'Slept well.' } : { tool_calls: [{ function: { name: 'Bash', arguments: { command: 'sleep 2' } } }] }
  )
  try {
    await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const local = { description: '', engine: 'builtin' as const, provider: 'ollama' as const, model: 'qwen4:8b', contextWindow: 32768, maxOutputTokens: 4096 }
        const lanes = ['First', 'Second'].map((label) => ({ ...local, id: `turn-${label}`, label: `${label} lane`, baseUrl: url }))
        await window.ctb.setSettings({ ...settings, profiles: [...settings.profiles, ...lanes] })
        await window.ctb.createSession({ folder: folder!, title: 'Two on one model', profileIds: lanes.map((p) => p.id), isolation: 'worktree', permissionMode: 'bypassPermissions' })
      },
      [ollama.url, repo]
    )
    await page.getByText('Two on one model').click()
    const composer = page.getByPlaceholder('Ask 2 agents at once…')
    await composer.fill('Sleep a little.')
    await composer.press('Enter')
    await expect(page.getByText('Waiting its turn · after First lane')).toBeVisible()
    await expect(page.getByText('This lane takes its turn after First lane.')).toBeVisible()
    await page.screenshot({ path: 'test-results/02b-turns.png' })
    await expect(page.getByText('Slept well.')).toHaveCount(2)
    expect(ollama.requests.map(({ body }) => body.messages.length)).toEqual([2, 4, 2, 4])
  } finally {
    await ollama.close()
  }
})

test('a page is opened in a sealed window before the work on it is called done', async () => {
  // A server on this computer that the page must not reach.
  const outside = await startMockOpenAI()
  const html = (script: string) =>
    `<!doctype html><title>Sum</title><p id="q">20 + 3</p><input id="a"><button id="ok">OK</button><p id="say"></p><script type="module">
      await fetch('${outside.url}/models').catch(() => {})
      ${script}
      const [a, ok, say] = ['#a', '#ok', '#say'].map((id) => document.querySelector(id))
      let keys = 0
      a.onfocus = () => (say.textContent = 'Type a number.')
      a.oninput = () => keys++
      a.onkeydown = (event) => { if (event.keyCode === 13) ok.click() }
      ok.onclick = () => (say.textContent += a.value === '23' ? \` Right, after \${keys} keys!\` : ' Wrong.')
    </script>`
  const write = (script: string) => ({ call: { name: 'Write', args: { file_path: 'sum.html', content: html(script) } } })
  const done = { text: 'The game is done.' }
  // Scripts can give themselves any name: of a file outside the project, or of one that is no address.
  const named = ['../../../../../../../../../../etc/hosts', '50%'].map((name) => `setTimeout('throw "${name}" //# sourceURL=http://localhost/${name}')`)
  const answers = [
    write([...named, "document.querySelector('#gone').focus()"].join('\n')),
    done,
    { call: { name: 'OpenPage', args: { file_path: 'sum.html' } } },
    write("document.querySelector('#a').value = ''"),
    // Two ways that small models write a script: all of it in a function, and in a timer.
    { call: { name: 'OpenPage', args: { file_path: 'sum.html', script: "(async () => { await userEvent.type(document.querySelector('#a'), '23{Enter}'); return document.querySelector('#say').textContent })()" } } },
    { call: { name: 'OpenPage', args: { file_path: 'sum.html', script: "setTimeout(() => { userEvent.type('#a', '24'); userEvent.click('#ok') }, 100); 'started'" } } },
    { call: { name: 'OpenPage', args: { file_path: 'sum.html', script: "await userEvent.type('#a', '2'); await userEvent.type('#a', '3{Enter}'); document.querySelector('#say').textContent" } } },
    { call: { name: 'OpenPage', args: { file_path: 'sum.html', script: "await userEvent.click('#next')" } } },
    { text: 'I played the game, and it works.' }
  ]
  const model = await startMockOpenAI((_, n) => answers[n - 1] ?? done)
  try {
    await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const mock = settings.profiles.find((p) => p.id === 'mock')!
        await window.ctb.setSettings({ ...settings, profiles: [...settings.profiles, { ...mock, id: 'page', label: 'Page maker', baseUrl: url }] })
        await window.ctb.createSession({ folder: folder!, title: 'A page', profileIds: ['page'], isolation: 'worktree', permissionMode: 'acceptEdits' })
      },
      [model.url, repo]
    )
    await page.getByText('A page', { exact: true }).click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('Make a small game.')
    await composer.press('Enter')
    await expect(page.getByText('I played the game, and it works.')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('The model called its work done, but nobody has opened sum.html since the last change: asked it to see to that first.')).toBeVisible()
    await expect(page.getByText('3 errors', { exact: true })).toBeVisible()
    await expect(page.getByText('no errors', { exact: true })).toHaveCount(3)
    // The model may call it done. The user hears of its last try.
    await expect(page.getByText('script failed', { exact: true })).toBeVisible()
    await expect(page.getByText('When the model last opened sum.html, its script failed, perhaps only because its window cannot load what is outside the project.')).toBeVisible()
    await page.screenshot({ path: 'test-results/02g-page.png' })

    const results = (model.requests.at(-1)!['messages'] as { role: string; content: string }[]).filter((m) => m.role === 'tool').map((m) => m.content)
    // An error comes with the line it happened on, but only out of a file that the page was given.
    expect(results[1]).toMatch(
      /^Opened sum\.html\. 3 errors:\n- Uncaught TypeError: Cannot read properties of null \(reading 'focus'\) \(sum\.html:5\)\n  5: document\.querySelector\('#gone'\)\.focus\(\)\n  Here document\.querySelector\('#gone'\) is null\.\n- Uncaught \S+hosts \(\S+hosts:1\)\n- Uncaught 50% \(50%:1\)\n\n/
    )
    expect(results[1]).toContain(`since this window reaches nothing outside the project, which may be behind an error above:\n- ${outside.url}/models`)
    expect(results[1]).toContain('Title: Sum\n#q: 20 + 3\n[text field #a = ""] [button #ok "OK"]\n#say: (empty)')
    // Typed like a user: the field has the focus, and hears each key.
    expect(results[3]).toMatch(/^Opened sum\.html\. No errors\.[\s\S]*The script returned: Type a number\. Right, after 2 keys!\nWork out[^\n]*\n\nThe page now shows:[\s\S]*\[text field #a = "23"\]/)
    // Its steps are waited for, one after the other.
    expect(results[4]).toMatch(/The script returned: started\nIt returned before it was done:[^\n]*\n\nThe page now shows:[\s\S]*\[text field #a = "24"\][\s\S]*#say: Type a number\. Wrong\./)
    // Typing adds to what a field holds, and a model may not think of that. Keys such as Enter add nothing.
    const added = 'It typed into a field that held text already, and type adds to that text'
    expect(results[5]).toContain(`The script returned: Type a number. Right, after 2 keys!\n${added}`)
    expect(results[3]).not.toContain(added)
    expect(outside.requests).toEqual([])
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  } finally {
    await Promise.all([model.close(), outside.close()])
  }
})

test('a link in a page leads on to the next, and each answers for itself', async () => {
  const write = (file_path: string, content: string) => ({ call: { name: 'Write', args: { file_path, content } } })
  const open = (file_path: string, script: string) => ({ call: { name: 'OpenPage', args: { file_path, script } } })
  const html = (body: string) => `<!doctype html><title>Games</title><script src="shared.js"></script>${body}`
  const wait = 'await new Promise((go) => setTimeout(go, 400))'
  const done = { text: 'The games are done.' }
  const answers = [
    write('shared.js', 'const right = 23'),
    write('home.html', html('<a href="play.html?n=2">Play</a>')),
    write('play.html', html('<form><input id="a"><button>OK</button></form><p id="say"></p><script src="play.js"></script>')),
    write('play.js', "document.querySelector('form').onsubmit = () => (document.querySelector('#say').textContent = a.value == right)"),
    // The rest of a script stays behind with the page it began in, and either fails there or goes with it. In the sixth run, the page got the blame.
    open('home.html', "await userEvent.click(document.querySelector('a')); await userEvent.type('#a', '23{Enter}')"),
    open('home.html', `await userEvent.click(document.querySelector('a')); ${wait}; return document.title`),
    // Both pages have loaded this file, the second out of Chromium's memory.
    write('shared.js', 'const right = 24'),
    // The form of this one is sent, and loads the page anew.
    open('play.html', `await userEvent.type('#a', '24{Enter}'); ${wait}; return document.querySelector('#say').textContent`),
    done,
    done
  ]
  const model = await startMockOpenAI((_, n) => answers[n - 1] ?? done)
  try {
    await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const mock = settings.profiles.find((p) => p.id === 'mock')!
        await window.ctb.setSettings({ ...settings, profiles: [...settings.profiles, { ...mock, id: 'link', label: 'Link maker', baseUrl: url }] })
        await window.ctb.createSession({ folder: folder!, title: 'Two pages', profileIds: ['link'], isolation: 'worktree', permissionMode: 'acceptEdits' })
      },
      [model.url, repo]
    )
    await page.getByText('Two pages', { exact: true }).click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('Make two pages.')
    await composer.press('Enter')
    await expect(page.getByText('When the model last opened play.html, its script failed, so it may not work.')).toBeVisible({ timeout: 20_000 })
    // The page with the link gets no blame for where that led.
    await expect(page.getByText('When the model last opened home.html')).toHaveCount(0)
    await expect(page.getByText('home.html → play.html', { exact: true })).toHaveCount(2)
    await page.screenshot({ path: 'test-results/02h-link.png' })

    const results = (model.requests.at(-1)!['messages'] as { role: string; content: string }[]).filter((m) => m.role === 'tool').map((m) => m.content)
    const use = 'To use play.html, open it with OpenPage and a script of its own.\n\nThe window went on to play.html. It now shows:\nTitle: Games\n[text field #a = ""] [button "OK"]'
    expect(results[4]).toContain(
      `Opened home.html. No errors.\n\nThe script failed: Uncaught Error: userEvent.type: #a is not in the page.\nBy then the window was on its way to play.html, and a script stays behind with the page it began in. ${use}`
    )
    expect(results[5]).toContain(`Opened home.html. No errors.\n\nThe script ended when the window went on to play.html, so any steps after that did not run. ${use}`)
    expect(results[6]).toMatch(/\n\n\[CTB Code: Nobody has opened home\.html and play\.html since this change\./)
    expect(results[7]).toContain('Opened play.html. No errors.\n\nThe script ended early, because the page loaded itself anew. A form does that when it is sent, unless its submit handler calls event.preventDefault().\n\nThe page now shows:')
  } finally {
    await model.close()
  }
})

test('a script that types nothing is not held against the page, and a long page is shown in part', async () => {
  const game = `<!doctype html><title>Sum</title><p>20 + 3</p><input id="a" type="number"><button id="ok">OK</button><p id="say"></p><script>
    a.onkeydown = (event) => { if (event.key === 'Enter') ok.click() }
    ok.onclick = () => (say.innerHTML = a.value ? '<b class="verdict">' + (a.value === '23' ? 'Right!' : 'Wrong.') + '</b>' : 'Write an answer.')
  </script>`
  const report = `<!doctype html><title>Tests</title><ul></ul><p>All passed.</p><script>
    document.querySelector('ul').innerHTML = Array.from({ length: 9000 }, (_, i) => '<li>test ' + (i + 1) + ' passed').join('')
  </script>`
  const open = (script: string, file_path = 'sum.html') => ({ call: { name: 'OpenPage', args: { file_path, script } } })
  const verdict = "document.querySelector('#ok').click(); return document.querySelector('.verdict').textContent"
  // As Qwen wrote it in the eighth scored run.
  const inVain = `const field = document.querySelector('#a'); field.value = ''; for (const d of '23') field.dispatchEvent(new KeyboardEvent('keydown', { key: d, bubbles: true })); ${verdict}`
  const done = { text: 'The page is done.' }
  const answers = [
    { call: { name: 'Write', args: { file_path: 'sum.html', content: game } } },
    // Keys of its own, and the text with them, as a browser does it.
    open(`const field = document.querySelector('#a'); for (const d of '23') { field.dispatchEvent(new KeyboardEvent('keydown', { key: d })); field.value += d } ${verdict}`),
    open("await userEvent.type('#a', '23'); document.querySelector('#a').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); return document.querySelector('.verdict').textContent"),
    { call: { name: 'Write', args: { file_path: 'tests.html', content: report } } },
    open("return document.querySelectorAll('li')[4499].textContent", 'tests.html'),
    open(inVain),
    done,
    done
  ]
  const model = await startMockOpenAI((_, n) => answers[n - 1] ?? done)
  try {
    await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const mock = settings.profiles.find((p) => p.id === 'mock')!
        await window.ctb.setSettings({ ...settings, profiles: [...settings.profiles, { ...mock, id: 'keys', label: 'Key maker', baseUrl: url }] })
        await window.ctb.createSession({ folder: folder!, title: 'Keys of its own', profileIds: ['keys'], isolation: 'worktree', permissionMode: 'acceptEdits' })
      },
      [model.url, repo]
    )
    await page.getByText('Keys of its own', { exact: true }).click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('Make a small game.')
    await composer.press('Enter')
    await expect(page.getByText('When the model last opened sum.html, its script failed, perhaps only because the script made key events itself, which type nothing.')).toBeVisible({ timeout: 20_000 })

    const results = (model.requests.at(-1)!['messages'] as { role: string; content: string }[]).filter((m) => m.role === 'tool').map((m) => m.content)
    const remark = 'It made key events itself and sent them to a field.'
    for (const result of [results[1], results[2]]) {
      expect(result).toContain('The script returned: Right!')
      expect(result).not.toContain(remark)
    }
    expect(results[5]).toMatch(/The script failed: Uncaught TypeError: Cannot read properties of null \(reading 'textContent'\)\nIt made key events itself[\s\S]*\[number field #a = ""\][\s\S]*#say: Write an answer\./)
    // The end is that of the page, and not that of what was kept of it.
    expect(results[4]).toMatch(/The script returned: test 4500 passed[\s\S]*Title: Tests\ntest 1 passed\n[\s\S]*\ntest 9000 passed\nAll passed\.\n\nThis page shows a lot, and only the start and the end of that are above\./)
    expect(results[4]!.length).toBeLessThan(4500)
  } finally {
    await model.close()
  }
})

test("a script can have the time of a page go by, and hears of a clock that it left running", async () => {
  // A round of 90 seconds, which is as long as a script may take. Three things end with it: one by the time of day, one drawn frame by frame, and one a little later.
  const round = `<!doctype html><title>Round</title><button id="go">Start</button><p id="left"></p><p id="say"></p><script>
    const say = (text) => (document.querySelector('#say').textContent += text)
    // It runs from the start, and ends nothing.
    setInterval(() => {}, 500)
    document.querySelector('#go').onclick = () => {
      const end = Date.now() + 90_000
      const begun = performance.now()
      const tick = setInterval(() => {
        document.querySelector('#left').textContent = Math.ceil((end - Date.now()) / 1000)
        if (Date.now() < end) return
        clearInterval(tick)
        say('Time is up.')
        setTimeout(() => say(' Here are your points.'), 300)
      }, 200)
      requestAnimationFrame(function draw(now) {
        if (now - begun < 90_000) requestAnimationFrame(draw)
        else say(' The bar is empty.')
      })
    }
  </script>`
  const open = (script: string) => ({ call: { name: 'OpenPage', args: { file_path: 'round.html', script } } })
  const wait = (ms: number) => `await new Promise((go) => setTimeout(go, ${ms}))`
  const text = (id: string) => `document.querySelector('#${id}').textContent`
  const answers = [
    { call: { name: 'Write', args: { file_path: 'round.html', content: round } } },
    open(`await userEvent.click('#go'); ${wait(300)}; return ${text('left')}`),
    open(`await userEvent.click('#go'); await passTime(90); return ${text('say')}`),
    // After that, the time goes by as ever: for the page, and for the script. And there may be another round.
    open(`await userEvent.click('#go'); await passTime(91); const from = Date.now(); ${wait(500)}; const ms = Date.now() - from; await userEvent.click('#go'); ${wait(1300)}; return [${text('left')}, ms >= 500 && ms < 1500]`),
    open("passTime(5); await userEvent.click('#go'); await passTime(5); return " + text('left')),
    open("await passTime('a minute')"),
    open(`return ${text('say')}`),
    // What it has seen, it has seen of the page as it was.
    { call: { name: 'Write', args: { file_path: 'round.html', content: round.replace('Start', 'Begin') } } },
    open("await userEvent.click('#go'); return 'begun'"),
    { text: 'The round begins and ends.' }
  ]
  const model = await startMockOpenAI((_, n) => answers[n - 1] ?? { text: 'The round begins and ends.' })
  try {
    await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const mock = settings.profiles.find((p) => p.id === 'mock')!
        await window.ctb.setSettings({ ...settings, profiles: [...settings.profiles, { ...mock, id: 'clock', label: 'Clock maker', baseUrl: url }] })
        await window.ctb.createSession({ folder: folder!, title: 'A round', profileIds: ['clock'], isolation: 'worktree', permissionMode: 'acceptEdits' })
      },
      [model.url, repo]
    )
    await page.getByText('A round', { exact: true }).click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('Make a round of 90 seconds.')
    await composer.press('Enter')
    await expect(page.getByText('The round begins and ends.')).toBeVisible({ timeout: 20_000 })

    const results = (model.requests.at(-1)!['messages'] as { role: string; content: string }[]).filter((m) => m.role === 'tool').map((m) => m.content)
    const runs = 'A clock still runs in the page. If it ends something, such as a round or a break, see that end, too: await passTime(90)'
    expect(results[1]).toMatch(/The script returned: 90\n/)
    expect(results[1]).toContain(runs)
    expect(results[2]).toMatch(/The script returned: Time is up\. The bar is empty\.\n[\s\S]*\n#left: 0\n#say: Time is up\. The bar is empty\. Here are your points\.$/)
    expect(results[3]).toContain('The script returned: ["89",true]')
    expect(results[4]).toContain('The script returned: 85')
    expect(results[5]).toContain('The script failed: Uncaught Error: passTime takes how many seconds are to pass, as in passTime(60).')
    for (const result of results.slice(2, 7)) expect(result).not.toContain(runs)
    expect(results[8]).toContain(runs)
    await expect(page.getByText('A clock was still running in round.html when the model last used it. Nobody has seen what comes when the time is up.')).toBeVisible()
    await page.screenshot({ path: 'test-results/02h-clock.png' })
  } finally {
    await model.close()
  }
})

test('a test that failed is not called done without a word', async () => {
  const done = { text: 'The sum is right now, and the test passes.' }
  const answers = [
    { call: { name: 'Write', args: { file_path: 'sum.test.js', content: "require('node:assert').equal(20 + 3, 24)" } } },
    // The exit code is that of tail, and says that all is well.
    { call: { name: 'Bash', args: { command: 'node sum.test.js 2>&1 | tail -20', description: 'Run the test' } } },
    done
  ]
  const model = await startMockOpenAI((_, n) => answers[n - 1] ?? done)
  try {
    await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const mock = settings.profiles.find((p) => p.id === 'mock')!
        await window.ctb.setSettings({ ...settings, profiles: [...settings.profiles, { ...mock, id: 'test', label: 'Test maker', baseUrl: url }] })
        await window.ctb.createSession({ folder: folder!, title: 'A test', profileIds: ['test'], isolation: 'worktree', permissionMode: 'bypassPermissions' })
      },
      [model.url, repo]
    )
    await page.getByText('A test', { exact: true }).click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('Mend the sum.')
    await composer.press('Enter')
    await expect(page.getByText('When the model last ran sum.test.js, it failed, so something may not work.')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('The model called its work done, but sum.test.js failed when last run: asked it to see to that first.')).toBeVisible()
    await page.screenshot({ path: 'test-results/02i-failed-test.png' })
    expect(model.requests).toHaveLength(4)
    expect(JSON.stringify(model.requests[3]!['messages'])).toContain('[CTB Code: When you last ran sum.test.js, it failed. Find the cause')
  } finally {
    await model.close()
  }
})

test('the form for a new profile follows the engine and the model', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Add profile' }).click()
  await expect(page.getByLabel('Base URL')).toHaveValue('http://127.0.0.1:1234/v1')
  // The form for Claude Code used to keep that address, and the lane looked for Claude there.
  await page.getByLabel('Engine').selectOption('claude-agent-sdk')
  await expect(page.getByLabel('Base URL (empty: your Claude Code login)')).toHaveValue('')
  await page.getByLabel('Label').fill('Claude Code · Haiku')
  await page.getByLabel('Model id').fill('claude-haiku-5-5')
  await expect(page.getByLabel('Price in')).toHaveValue('0.1')
  await expect(page.getByLabel('Price out')).toHaveValue('0.5')
  await expect(page.getByText(/100,000/)).toBeVisible()
  await page.screenshot({ path: 'test-results/02c-profile.png' })
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('claude-haiku-5-5 · your Claude Code login · 1.00M context')).toBeVisible()
})

test('a server of your own needs only its address, and runs a lane', async () => {
  const mac = await startMockOpenAI()
  const address = mac.url.replace('/v1', '')
  try {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Add server' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Mac in the next room')
    await page.getByLabel(/^Address/).fill(`${address}/admin/dashboard`)
    await expect(page.getByText(`Taken as ${address}`)).toBeVisible()
    await page.getByLabel('API key variable').fill('sk-a-key-and-no-name')
    await expect(page.getByRole('button', { name: 'Save server' })).toBeDisabled()
    await page.getByLabel('API key variable').fill('CTB_E2E_NOT_SET')
    await page.screenshot({ path: 'test-results/02d-server.png' })
    await page.getByRole('button', { name: 'Save server' }).click()
    await expect(page.getByText('The environment variable CTB_E2E_NOT_SET, which holds its key, is not set.')).toBeVisible()

    await page.getByTitle('Edit Mac in the next room').click()
    await page.getByLabel('API key variable').fill('')
    await page.getByRole('button', { name: 'Save server' }).click()
    await expect(page.getByText(`${address} · 1 model(s): mock-model`)).toBeVisible()
    await page.screenshot({ path: 'test-results/02e-servers.png' })
    await page.getByRole('button', { name: '+ Mac in the next room · mock-model' }).click()
    await page.getByRole('button', { name: 'Save profile' }).click()
    await expect(page.getByText(`mock-model · ${mac.url} · 33k context`)).toBeVisible()
    await expect(page.getByText('On your servers but not in a profile')).toHaveCount(0)
    // Started again with a larger window, which the profile follows.
    mac.models[0]!['max_model_len'] = 131072
    await page.getByTitle('Check again').click()
    await expect(page.getByText(`mock-model · ${mac.url} · 66k context`)).toBeVisible()

    await page.evaluate(async (folder) => {
      const { profiles } = await window.ctb.getSettings()
      await window.ctb.createSession({ folder, title: 'On the Mac', profileIds: [profiles.at(-1)!.id], isolation: 'worktree', permissionMode: 'default' })
    }, repo)
    await page.getByText('On the Mac').click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('What is in the README?')
    await composer.press('Enter')
    await expect(page.getByText('All done: the tool worked.')).toBeVisible()
  } finally {
    await mac.close()
  }
  // Off now, which the start page says of its models, and asks again until it is on.
  const port = Number(new URL(address).port)
  const off = page.getByText(`Mac in the next room is on, but its server is off, or not open to the network (port ${port}). Still checking.`)
  await page.getByRole('button', { name: 'New session' }).click()
  await expect(off).toBeVisible()
  await page.screenshot({ path: 'test-results/02f-server-off.png' })
  const again = await startMockOpenAI(undefined, undefined, port)
  await expect(off).toHaveCount(0, { timeout: 15_000 })
  await expect(page.getByText('mock-model on Mac in the next room, in CTB Code’s loop.')).toBeVisible()
  // One that answered may be gone when you come back to the page.
  await again.close()
  await page.evaluate("window.dispatchEvent(new Event('focus'))")
  await expect(off).toBeVisible()
})

test('a Claude Code lane waits for a server that goes away, and has a tool to open a page', async () => {
  const mac = await startMockAnthropic(() => ({ text: 'Let me open the', breaks: true }))
  try {
    const workdir = await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const profile = { id: 'claude-code', label: 'Claude Code on the Mac', description: '', engine: 'claude-agent-sdk' as const, provider: 'anthropic' as const, model: 'mock-model', baseUrl: url, contextWindow: 200_000, maxOutputTokens: 8192 }
        await window.ctb.setSettings({ ...settings, servers: [...settings.servers, { id: 'upstairs', name: 'Mac upstairs', url: url!, apiKeyEnv: '' }], profiles: [...settings.profiles, profile] })
        const { lanes } = await window.ctb.createSession({ folder: folder!, title: 'Upstairs', profileIds: ['claude-code'], isolation: 'worktree', permissionMode: 'default' })
        return lanes[0]!.workdir
      },
      [mac.url, repo]
    )
    writeFileSync(join(workdir, 'sum.html'), '<!doctype html><title>Sum</title><input id="a"><p id="say"></p><script>a.oninput = () => (say.textContent = a.value === "5" ? "Right!" : "Wrong.")</script>')
    await page.getByText('Upstairs', { exact: true }).click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('Does the page work?')
    await composer.press('Enter')
    await expect(page.getByText('Waiting for its server · Mac upstairs')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText('This lane waits for it, and then goes on by itself.')).toBeVisible()
    await page.screenshot({ path: 'test-results/02h-away.png' })
  } finally {
    await mac.close()
  }

  const answers = [
    { text: 'Let me open the page.', call: { name: 'mcp__ctb-code__OpenPage', input: { file_path: 'sum.html', script: "await userEvent.type('#a', '5'); return document.querySelector('#say').textContent" } } },
    { text: 'I typed the answer, and it works.' }
  ]
  const back = await startMockAnthropic((n) => answers[n - 1]!, Number(new URL(mac.url).port))
  try {
    await expect(page.getByText('I typed the answer, and it works.')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/^Mac upstairs is back after \d+ s\. The lane goes on\.$/)).toBeVisible()
    await expect(page.getByText(/ of it waiting for its server/)).toBeVisible()
    // It asked nobody for permission, and shows as it does in CTB Code's own loop.
    await expect(page.getByText('OpenPage', { exact: true })).toBeVisible()
    await expect(page.getByText('no errors', { exact: true })).toBeVisible()
    await page.screenshot({ path: 'test-results/02i-back.png' })
    const { content } = back.requests[1]!['messages'].findLast(({ role }: { role: string }) => role === 'user')
    expect(JSON.stringify(content)).toMatch(/Opened sum\.html\. No errors\..*The script returned: Right!/)
  } finally {
    await back.close()
  }
})

test('a Claude Code lane hears that its requests run out, and what nobody has checked', async () => {
  const read = { call: { name: 'Read', input: { file_path: 'README.md' } } }
  const write = (file_path: string, content: string) => ({ call: { name: 'Write', input: { file_path, content } } })
  const answers = [
    write('sum.html', '<!doctype html><title>Sum</title><p id="say"></p><script src="sum.js"></script>'),
    { call: { name: 'mcp__ctb-code__OpenPage', input: { file_path: 'sum.html' } } },
    write('sum.test.js', "require('node:assert').equal(20 + 3, 24)"),
    { call: { name: 'Bash', input: { command: 'node sum.test.js', description: 'Run the test' } } },
    write('sum.js', 'say.textContent = 20 + 3'),
    // It was told to call none.
    read
  ]
  const mac = await startMockAnthropic((n) => answers[n - 1] ?? { text: 'One too many.' })
  const cap = (most: number) => page.evaluate(async (most) => {
    const settings = await window.ctb.getSettings()
    await window.ctb.setSettings({ ...settings, maxStepsPerTurn: most })
    return settings.maxStepsPerTurn
  }, most)
  const before = await cap(answers.length)
  try {
    await page.evaluate(
      async ([url, folder]) => {
        const settings = await window.ctb.getSettings()
        const profile = { id: 'short-turn', label: 'Claude Code in a hurry', description: '', engine: 'claude-agent-sdk' as const, provider: 'anthropic' as const, model: 'mock-model', baseUrl: url, contextWindow: 200_000, maxOutputTokens: 8192 }
        await window.ctb.setSettings({ ...settings, servers: [...settings.servers, { id: 'hurry', name: 'Mac in a hurry', url: url!, apiKeyEnv: '' }], profiles: [...settings.profiles, profile] })
        await window.ctb.createSession({ folder: folder!, title: 'A short turn', profileIds: ['short-turn'], isolation: 'worktree', permissionMode: 'bypassPermissions' })
      },
      [mac.url, repo]
    )
    await page.getByText('A short turn', { exact: true }).click()
    const composer = page.getByPlaceholder('Ask the agent…')
    await composer.fill('Make a page.')
    await composer.press('Enter')
    await expect(page.getByText('Stopped after 6 model requests in one turn. Send "continue" to let it go on.')).toBeVisible({ timeout: 60_000 })
    for (const text of [
      '5 requests left in this turn: asked the model to open sum.html, fix what does not work and sum up.',
      'Last request of this turn: asked the model for its summary.',
      // What the user hears is what is so now: the test failed before the change.
      'Nobody has opened sum.html since the last change, so it may not work.',
      'Nobody has run sum.test.js since the last change. Before that it failed, so it may still not pass.'
    ]) await expect(page.getByText(text)).toBeVisible()
    await page.screenshot({ path: 'test-results/02j-short-turn.png' })

    // Claude Code hands it on as a message of its own, after the results of the tools.
    const said = mac.requests.map(({ messages }) => JSON.stringify(messages.at(-1)))
    expect(said).toHaveLength(answers.length)
    expect(said[1]).toMatch(/"role":"system".*\[CTB Code: 5 model requests are left in this turn; .* Nobody has opened sum\.html since the last change, so nobody knows whether it works\. Before anything else that is left, open sum\.html now with OpenPage/)
    expect(said[5]).toMatch(/\[CTB Code: This is the last model request in this turn\. Do not call any more tools: .* Say, too, that nobody has opened sum\.html since the last change, and nobody has run sum\.test\.js since the last change\.\]/)
    for (const other of [said[0], said[2], said[3], said[4]]) expect(other).not.toContain('[CTB Code:')
  } finally {
    await cap(before)
    await mac.close()
  }
})

/** The book's list of chapters, and a chapter's button in it. */
const bookNav = () => page.locator('nav').last()
const chapterButton = (title: string) => bookNav().getByRole('button', { name: new RegExp(`^\\d+\\s*${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
const chapterTitle = (name: string) => page.getByRole('heading', { name, level: 1, exact: true })

test('the book opens every chapter in its contents', async () => {
  const contents = parseContents(readFileSync('book/index.md', 'utf8'))
  await page.getByRole('button', { name: 'CTB Code Internal' }).click()
  // The contents page first, with the chapters still to come among the others.
  await expect(chapterTitle('CTB Code Internal')).toBeVisible()
  await expect(bookNav().getByText('Attention, closer up')).toBeVisible()
  await page.screenshot({ path: 'test-results/04-book.png' })

  for (const { title } of contents.chapters) {
    await chapterButton(title).click()
    await expect(chapterTitle(title)).toBeVisible()
  }
  await chapterButton('One long prompt').click()
  await expect(page.locator('article pre').first()).toContainText('<|im_start|>system')
  await page.screenshot({ path: 'test-results/05-book-chapter.png' })
})

test("the book's links open the source, other chapters and their headings", async () => {
  await page.getByRole('button', { name: 'CTB Code Internal' }).click()

  // A link into src/ opens the file and highlights the line it names.
  await chapterButton('Wire formats').click()
  await page.getByRole('link', { name: 'ContentSplitter' }).click()
  await expect(page.getByText('src/main/providers/text-tool-calls.ts')).toBeVisible()
  await expect(page.locator('[data-line].bg-accent-soft')).toContainText('export class ContentSplitter')

  // Tests are part of the book too, and so are the scripts that run in a page.
  await chapterButton('Permissions').click()
  await page.getByRole('link', { name: 'permissions.test.ts' }).click()
  await expect(page.getByText('test/permissions.test.ts')).toBeVisible()
  await expect(page.locator('pre').last()).toContainText('PermissionGate')
  await page.screenshot({ path: 'test-results/06-book-source.png' })
  await chapterButton('How CTB Code is built').click()
  await page.getByRole('link', { name: 'page-user.js' }).click()
  await expect(page.getByText('src/main/page-user.js')).toBeVisible()
  await expect(page.locator('[data-line]').first()).toBeVisible()

  // To another chapter, and on from there.
  await chapterButton('The window and the cache').click()
  await page.getByRole('link', { name: 'What fills the window' }).first().click()
  await expect(chapterTitle('What fills the window')).toBeVisible()
  await page.getByRole('button', { name: /^Next/ }).click()
  await expect(chapterTitle('Context for a long task')).toBeVisible()

  // To a heading: of another chapter, and of the same one, as often as asked.
  await chapterButton('The budget of a turn').click()
  await page.getByRole('link', { name: 'The agent loop, step by step' }).click()
  await expect(chapterTitle('The agent loop, step by step')).not.toBeInViewport()
  await expect(page.getByRole('heading', { name: 'Safety stops' })).toBeInViewport()
  await chapterButton('Scorecard').click()
  await expect(chapterTitle('Scorecard')).toBeInViewport()
  for (let i = 0; i < 2; i++) {
    await page.getByRole('link', { name: 'Adding a run' }).click()
    await expect(page.getByRole('heading', { name: 'Adding a run' })).toBeInViewport()
  }

  // A lane's inspector leads to the chapter on the loop.
  await page.getByText('E2E session').click()
  await page.getByTitle(/Inspector/).first().click()
  await page.getByRole('button', { name: 'Loop', exact: true }).click()
  await page.getByRole('button', { name: 'Read: the agent loop, step by step' }).click()
  await expect(chapterTitle('The agent loop, step by step')).toBeInViewport()
})

test("the book's figures work, and keep their state while the page changes around them", async () => {
  await page.getByRole('button', { name: 'CTB Code Internal' }).click()
  const nav = page.locator('nav').last()

  // A tokenizer to type into, with ornith's own counts for the chapter's examples.
  await nav.getByRole('button', { name: /^1\s*Tokens/ }).click()
  const tokenizer = page.locator('[data-widget="tokenizer"]')
  await tokenizer.getByRole('button', { name: 'An emoji' }).click()
  await expect(tokenizer.getByText('counted by Ollama')).toBeVisible()
  await tokenizer.getByRole('textbox').fill('node_modules')
  await expect(tokenizer.getByText('Loading the vocabulary')).toHaveCount(0)
  await tokenizer.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/07-book-tokenizer.png' })

  // The trim replay: CTB Code's rules now trim 7 times, not 10.
  await nav.getByRole('button', { name: /The window and the cache/ }).click()
  const replay = page.locator('[data-widget="trim-sim"]')
  await expect(replay.getByText('the run: 10')).toBeVisible()
  await replay.getByRole('radio', { name: 'CTB Code now' }).click()
  await expect(replay.getByText('Trims', { exact: true }).locator('..')).toContainText('5')
  await expect(replay.getByText('−4.9 min against the run')).toBeVisible()
  await replay.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/08-book-trim-replay.png' })

  // Opening the source beside the page leaves the figure as it was.
  await page.getByRole('link', { name: 'trimToolResults' }).click()
  await expect(page.getByText('src/main/agent/loop.ts')).toBeVisible()
  await expect(replay.getByRole('radio', { name: 'CTB Code now' })).toHaveAttribute('aria-checked', 'true')

  // A chart can always be read as a table.
  await nav.getByRole('button', { name: /One long prompt/ }).click()
  const resend = page.locator('[data-widget="resend"]')
  await resend.getByRole('radio', { name: 'Table' }).click()
  await expect(resend.getByRole('cell', { name: '79,332' })).toBeVisible()

  // Three turns, request by request: point at one for what came of it.
  await nav.getByRole('button', { name: /Tool calls are text too/ }).click()
  const cutOff = page.locator('[data-widget="cut-off"]')
  await cutOff.getByRole('button', { name: 'As it was, request 1: cut off' }).hover()
  await expect(cutOff.getByText('The turn ended with an error')).toBeVisible()
  await cutOff.getByRole('button', { name: /^Told what to send first, request 4: changed the file/ }).hover()
  await expect(cutOff.getByText('Request 4 of 13')).toBeVisible()
  await page.screenshot({ path: 'test-results/09-book-cut-off.png' })

  // The ranking: from a model over many runs to one of its races, and to what that lane lost points for.
  await nav.getByRole('button', { name: /^\d+\s*Scorecard$/ }).click()
  const ranking = page.locator('[data-widget="ranking"]')
  await ranking.getByRole('button', { name: 'Muse-Glimmer-1.5-30B in CTB Code’s loop' }).click()
  await ranking.getByRole('button', { name: '2027-01-02' }).click()
  await expect(ranking.getByRole('combobox')).toHaveValue('2027-01-02')
  await expect(ranking.getByText('The hint for a carry gives the answer away')).toBeVisible()
  // The two accounts stand side by side, and one below the other where there is no room for that.
  const below = async () => {
    const [model, harness] = await Promise.all(['Model: 90 of 100', 'Harness: 96 of 100'].map((text) => ranking.getByText(text).boundingBox()))
    return harness!.y > model!.y
  }
  await ranking.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/09-book-ranking.png' })
  expect(await below()).toBe(false)
  await page.setViewportSize({ width: 760, height: 950 })
  await expect.poll(below).toBe(true)
  await page.setViewportSize({ width: 1500, height: 950 })
})

test("the book's figures run the app's own code, within the page's content policy", async () => {
  // What the policy refuses is an event in the page, even where the code that tried it goes on.
  const refused = await page.evaluateHandle<string[]>(`(() => {
    const seen = []
    document.addEventListener('securitypolicyviolation', (event) => seen.push(event.violatedDirective + ': ' + event.blockedURI))
    return seen
  })()`)
  await page.getByRole('button', { name: 'CTB Code Internal' }).click()
  const nav = page.locator('nav').last()

  // The check that a call goes through before it runs.
  await nav.getByRole('button', { name: /^\d+\s*Tools$/ }).click()
  const schemas = page.locator('[data-widget="tool-schemas"]')
  await expect(schemas.getByText(/^Invalid input for Edit: old_string: /)).toBeVisible()
  await schemas.getByRole('button', { name: 'An invented field' }).click()
  await expect(schemas.getByText('Edit has no field called “encoding”. It is left out, and nobody tells the model.')).toBeVisible()

  // The gate: a rule for the tests does not let in what comes after them.
  await nav.getByRole('button', { name: /^\d+\s*Permissions$/ }).click()
  const gate = page.locator('[data-widget="permission-gate"]')
  await gate.getByRole('button', { name: /^Always allow/ }).click()
  await expect(gate.getByText('It runs: rule Bash(npm test:*)')).toBeVisible()
  await gate.getByRole('button', { name: 'The tests, and more' }).click()
  await expect(gate.getByText('It waits for you: Run this command?')).toBeVisible()
  // And a command that looks does not let in one of the same name that deletes.
  await gate.getByRole('button', { name: 'List the branches' }).click()
  await expect(gate.getByText('It runs: read-only command')).toBeVisible()
  await gate.getByRole('button', { name: 'Delete one' }).click()
  await expect(gate.getByText('It waits for you: Run this command?')).toBeVisible()
  // Where edits run, one to git's own files waits all the same.
  await gate.getByRole('radio', { name: 'Auto-accept edits' }).click()
  await gate.getByRole('button', { name: 'Edit a file' }).click()
  await expect(gate.getByText('It runs: auto-accept edits')).toBeVisible()
  await gate.getByRole('button', { name: 'Edit git’s settings' }).click()
  await expect(gate.getByText('It waits for you: Edit .git/config? It can make git run a program.')).toBeVisible()
  await gate.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/10-book-permission-gate.png' })

  // How a test came out, where the exit code is that of another program.
  await nav.getByRole('button', { name: /Checking an agent’s work|Checking an agent's work/ }).click()
  const verdict = page.locator('[data-widget="test-verdict"]')
  await expect(verdict.getByText('Exit code 0: that of tail, the last program. It says nothing of the tests.')).toBeVisible()
  await expect(verdict.getByText('✗ failed')).toBeVisible()
  await verdict.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/11-book-test-verdict.png' })
  await verdict.getByRole('button', { name: 'GLM, mended' }).click()
  await expect(verdict.getByText('✓ passed')).toBeVisible()
  await verdict.getByRole('radio', { name: 'Exit code 1' }).click()
  await verdict.getByLabel('The command').fill('node --test test/daily.test.js')
  await expect(verdict.getByText('Exit code 1: that of the tests.')).toBeVisible()
  await expect(verdict.getByText('✗ failed')).toBeVisible()
  expect(await refused.jsonValue()).toEqual([])
})

// Last, since the app gives this answer from here on, whatever is asked.
test('the start page warns of a model that its host has trouble with', async () => {
  const warning = page.getByText('Kilo has trouble with this model now, so a lane may get no answer.', { exact: true })
  const answer = (troubled: string[]) =>
    app.evaluate(({ ipcMain }, troubled) => {
      ipcMain.removeHandler('settings:status')
      ipcMain.handle('settings:status', () => ({ statuses: [], ollamaModels: [], servers: [], troubled }))
    }, troubled)
  await answer(['kilo-nemotron-3.5-super-vl'])
  await page.getByRole('button', { name: 'New session' }).click()
  await expect(warning).toHaveCount(1)
  await warning.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/12-trouble.png' })
  await answer([])
  await page.evaluate("window.dispatchEvent(new Event('focus'))")
  await expect(warning).toHaveCount(0)
})
