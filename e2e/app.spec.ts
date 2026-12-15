import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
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
    env: { ...process.env, CTB_CODE_USER_DATA: join(root, 'user-data'), CTB_CODE_HOME: join(root, 'home') }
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

test('Learn shows every chapter and opens the real source behind a link', async () => {
  await page.getByText('Learn how it works').click()
  const nav = page.locator('nav').last()
  for (const title of ['What a coding agent is', 'The agent loop, step by step', 'Tools', 'Permissions', 'The context window', 'Wire formats', 'Inside Claude Code', 'Comparing models', 'How CTB Code is built', 'Scorecard']) {
    await expect(nav.getByRole('button', { name: title, exact: false }).first()).toBeVisible()
  }

  // A link into src/ opens the file and highlights the line it names.
  await nav.getByRole('button', { name: /Wire formats/ }).click()
  await page.getByRole('link', { name: 'ContentSplitter' }).click()
  await expect(page.getByText('src/main/providers/text-tool-calls.ts')).toBeVisible()
  await expect(page.locator('[data-line].bg-accent-soft')).toContainText('export class ContentSplitter')

  // Tests are part of the lesson too.
  await nav.getByRole('button', { name: /Permissions/ }).click()
  await page.getByRole('link', { name: 'permissions.test.ts' }).click()
  await expect(page.getByText('test/permissions.test.ts')).toBeVisible()
  await expect(page.locator('pre').last()).toContainText('PermissionGate')
  await page.screenshot({ path: 'test-results/04-learn.png' })
})
