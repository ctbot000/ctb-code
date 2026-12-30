import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { displayIn, laneTools, pageTool, plainName } from '../src/main/engines/claude-code-tools'
import { openPageTool, type OpenPage } from '../src/main/tools/page'

// OpenPage as Claude Code gets it: the tool of CTB Code's own loop, behind the
// Agent SDK. What Claude Code makes of it was tried with Claude Code 2.1.358.

let cwd: string
beforeAll(() => {
  cwd = mkdtempSync(join(tmpdir(), 'ctb-page-'))
  writeFileSync(join(cwd, 'game.html'), '')
})
afterAll(() => rmSync(cwd, { recursive: true, force: true }))

const asked: { page: string; script?: string; signal: AbortSignal }[] = []
const open: OpenPage = async (_root, page, { script, signal }) => {
  asked.push({ page, script, signal })
  return { errors: ['Uncaught ReferenceError: x is not defined (game.html:3)'], messages: [], missing: [], outside: [], files: [page], then: [], script: { returned: '5' }, at: page, shown: 'All of it. '.repeat(9000) }
}

it('is the same tool, always at hand, and needs no permission', () => {
  const [ours, theirs] = [openPageTool(open), pageTool(open, cwd, 200_000)]
  expect(theirs).toMatchObject({ name: 'OpenPage', description: ours.description, annotations: { readOnlyHint: true } })
  expect(theirs.inputSchema).toBe(ours.schema.shape)
  const { mcpServers, allowedTools } = laneTools(open, cwd, 200_000)
  expect(allowedTools).toEqual(['mcp__ctb-code__OpenPage'])
  expect(mcpServers).toMatchObject({ 'ctb-code': { type: 'sdk', name: 'ctb-code' } })
  expect(['mcp__ctb-code__OpenPage', 'mcp__github__OpenPage', 'Bash'].map(plainName)).toEqual(['OpenPage', 'mcp__github__OpenPage', 'Bash'])
})

it('says what the page shows, within what Claude Code hands on, and carries what the transcript shows', async () => {
  const { signal } = new AbortController()
  const call = (contextWindow: number) => pageTool(open, cwd, contextWindow).handler({ file_path: 'game.html', script: 'return 5' }, { signal })
  const textOf = ({ content }: Awaited<ReturnType<typeof call>>) => content.map((part) => (part.type === 'text' ? part.text : '')).join()
  const large = await call(1_000_000)
  expect(asked.at(-1)).toEqual({ page: 'game.html', script: 'return 5', signal })
  const text = textOf(large)
  expect(text).toMatch(/^Opened game\.html\. 1 error:\n- Uncaught ReferenceError: x is not defined/)
  expect(text).toContain('The script returned: 5')
  // It saves 50,000 characters or more to a file, and shows the model the beginning.
  expect(text.length).toBeGreaterThan(35_000)
  expect(text.length).toBeLessThanOrEqual(40_000)
  expect(displayIn(large)).toMatchObject({ kind: 'page', path: 'game.html', errors: 1 })
  // A small window gets less.
  expect(textOf(await call(32_768)).length).toBeLessThan(18_000)
})

it('tells the model what is wrong with a call', async () => {
  const call = (file_path: string) => pageTool(open, cwd, 200_000).handler({ file_path, script: undefined }, { signal: new AbortController().signal })
  await expect(call('nowhere.html')).rejects.toThrow('nowhere.html does not exist.')
  await expect(call('../game.html')).rejects.toThrow('outside the working directory')
  // Results of other tools carry nothing for the transcript.
  expect([null, undefined, 'text', [{ type: 'text' }], { filePath: 'a' }].map(displayIn)).toEqual(Array(5).fill(undefined))
})
