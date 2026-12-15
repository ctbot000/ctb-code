import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect, test } from '@playwright/test'
import type { PermissionResponse } from '../src/shared/types'
import { permits } from './live-permits'

// A live run with real models: the default trio fixes a small bug side by
// side. It costs money (GLM, Claude) and needs Ollama, so it only runs with
// CTB_LIVE=1:  CTB_LIVE=1 npx playwright test e2e/live.spec.ts

test.skip(!process.env['CTB_LIVE'], 'set CTB_LIVE=1 to run against real models')
test.setTimeout(15 * 60_000)

test('three lanes fix the same bug', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ctb-live-'))
  const repo = join(root, 'calculator')
  mkdirSync(repo)
  writeFileSync(join(repo, 'math.js'), 'function add(a, b) {\n  return a - b\n}\n\nmodule.exports = { add }\n')
  writeFileSync(join(repo, 'test.js'), "const assert = require('assert')\nconst { add } = require('./math')\nassert.strictEqual(add(2, 3), 5)\nconsole.log('all tests passed')\n")
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-q', '-m', 'init']]) execFileSync('git', args, { cwd: repo, env })

  const app = await electron.launch({ args: ['.'], env: { ...process.env, CTB_CODE_USER_DATA: join(root, 'user-data'), CTB_CODE_HOME: join(root, 'home') } })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1700, height: 1000 })
  const profileIds = (process.env['CTB_LIVE_PROFILES'] ?? 'local-ornith-1.5,glm-5.4,claude-code-opus').split(',')
  const session = await page.evaluate(
    ([folder, ids]) => window.ctb.createSession({ folder: folder as string, title: 'Fix add()', profileIds: ids as string[], isolation: 'worktree', permissionMode: 'acceptEdits' }),
    [repo, profileIds] as const
  )
  await page.getByText('Fix add()').click()
  const composer = page.getByPlaceholder(/Ask (\d+ agents at once|the agent)…/)
  await composer.fill('The add() function in math.js is wrong. Fix it, then run `node test.js` to check.')
  await composer.press('Enter')

  // Answer permission prompts as they come, until every lane has finished its
  // turn: allow what stays inside the temp folder, deny the rest (live-permits.ts).
  const roots = [root, realpathSync(root)]
  const answered = new Set<string>()
  const denied: string[] = []
  const deadline = Date.now() + 12 * 60_000
  for (;;) {
    const snapshot = await page.evaluate((id) => window.ctb.openSession(id), session.id)
    for (const lane of snapshot.lanes) {
      for (const item of lane.items) {
        if (item.kind !== 'tool' || !item.permission || answered.has(item.permission.requestId)) continue
        const { requestId } = item.permission
        answered.add(requestId)
        const response: PermissionResponse = permits(item.name, item.input, roots)
          ? { requestId, decision: 'allow' }
          : { requestId, decision: 'deny', message: `This test only allows work inside ${lane.workdir}.` }
        if (response.decision === 'deny') denied.push(`${lane.profile.label}: ${item.name} ${JSON.stringify(item.input).slice(0, 200)}`)
        await page.evaluate(([sid, lid, r]) => window.ctb.respond(sid, lid, r), [session.id, lane.id, response] as const)
      }
    }
    const done = snapshot.lanes.every((lane) => lane.status === 'idle' && lane.items.some((item) => item.kind === 'turn'))
    if (done || Date.now() > deadline) break
    await page.waitForTimeout(1000)
  }
  if (denied.length) console.log(`denied ${denied.length} permission prompt(s):\n  ${denied.join('\n  ')}`)
  // Claude Code lanes measure their context after each turn; give that a moment.
  for (let i = 0; i < 30; i++) {
    const snapshot = await page.evaluate((id) => window.ctb.openSession(id), session.id)
    const waiting = snapshot.lanes.filter((l) => l.profile.engine === 'claude-agent-sdk' && !l.trace.some((t) => t.kind === 'context'))
    if (!waiting.length) break
    await page.waitForTimeout(1000)
  }
  await page.screenshot({ path: 'test-results/live-1-lanes.png' })

  const final = await page.evaluate((id) => window.ctb.openSession(id), session.id)
  for (const lane of final.lanes) {
    const diff = await page.evaluate(([sid, lid]) => window.ctb.diff(sid!, lid!), [session.id, lane.id])
    const notices = lane.items.filter((i) => i.kind === 'notice').map((i) => (i as { level: string; text: string }).level + ': ' + (i as { text: string }).text.slice(0, 300))
    const tools = lane.items.filter((i) => i.kind === 'tool').map((i) => `${(i as { name: string }).name}[${(i as { status: string }).status}]${(i as { recovered?: boolean }).recovered ? '(text)' : ''}`)
    const turn = lane.items.find((i) => i.kind === 'turn') as { stats: Record<string, unknown> } | undefined
    const context = lane.trace.filter((t) => t.kind === 'context').map((t) => `${t.title} — ${t.summary ?? ''}`)
    console.log(`context: ${context.join(' | ')}`)
    console.log(`\n=== ${lane.profile.label}\nstatus: ${lane.status}\ntools: ${tools.join(', ')}\nnotices:\n  ${notices.join('\n  ')}\nturn: ${JSON.stringify(turn?.stats)}\ndiff:\n${diff.patch}`)
  }

  for (const [i, lane] of final.lanes.entries()) {
    await page.getByTitle('Inspector: see inside this agent').nth(i).click()
    await page.getByRole('button', { name: /^Trace/ }).click()
    await page.screenshot({ path: `test-results/live-2-trace-${i}.png` })
    await page.getByRole('button', { name: 'Context', exact: true }).click()
    await page.screenshot({ path: `test-results/live-3-context-${i}.png` })
  }
  await app.close()
  expect(final.lanes.length).toBeGreaterThan(0)
})
