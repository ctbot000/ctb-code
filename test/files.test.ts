import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editTool, readTool, writeTool } from '../src/main/tools/files'
import { grepTool } from '../src/main/tools/search'
import { FileState, type ToolContext } from '../src/main/tools/types'

// What the file tools ask of the agent before they change a file, and what a
// search shows it.

let ctx: ToolContext
beforeEach(() => {
  const cwd = mkdtempSync(join(tmpdir(), 'ctb-files-'))
  ctx = { cwd, signal: new AbortController().signal, fileState: new FileState(), maxResultChars: 5000, readChars: 5000, env: process.env, setTodos: () => {} }
  writeFileSync(join(cwd, 'style.css'), CSS)
})
afterEach(() => rmSync(ctx.cwd, { recursive: true, force: true }))

const CSS = 'body { margin: 0; }\n.logo-a { color: teal; }\n.logo-b { color: navy; }\nfooter { margin: 0; }\n'
const now = () => readFileSync(join(ctx.cwd, 'style.css'), 'utf8')
const edit = (old_string: string, new_string: string, replace_all?: boolean) => editTool.run({ file_path: 'style.css', old_string, new_string, replace_all }, ctx)

describe('a file the agent has not read', () => {
  it('takes an edit of a text that a search has shown', async () => {
    // As in the fifth scored run, where it was refused.
    const { content } = await grepTool.run({ path: 'style.css', pattern: 'logo-b', output_mode: 'content' }, ctx)
    expect(content).toBe('style.css:3:.logo-b { color: navy; }')
    const line = '.logo-b { color: navy; }'
    expect((await edit(line, `${line}\n.logo-c { color: plum; }`)).content).toContain('     4\t.logo-c { color: plum; }')
    expect(now()).toBe(CSS.replace(line, `${line}\n.logo-c { color: plum; }`))
  })

  it('takes none of a text it does not have, and no new contents, not even after an edit', async () => {
    await expect(edit('.logo-b { color: blue; }', 'x')).rejects.toThrow('old_string is not in style.css word for word, and you have not read that file yet. Read it first, then edit it.')
    await expect(edit('margin: 0;', 'margin: 1px;')).rejects.toThrow('occurs 2 times')
    await edit('teal', 'olive')
    await expect(writeTool.run({ file_path: 'style.css', content: '' }, ctx)).rejects.toThrow('style.css already exists. Read it first, then edit it.')
    await readTool.run({ file_path: 'style.css' }, ctx)
    await edit('olive', 'teal')
    await writeTool.run({ file_path: 'style.css', content: 'a {}\n' }, ctx)
    expect(now()).toBe('a {}\n')
  })
})

describe('a file that changed since the agent read it', () => {
  it('takes no edit until it is read again', async () => {
    await readTool.run({ file_path: 'style.css' }, ctx)
    ctx.fileState.record(join(ctx.cwd, 'style.css'), 1)
    await expect(edit('teal', 'olive')).rejects.toThrow('changed on disk since you read it. Read it again')
    await expect(writeTool.run({ file_path: 'style.css', content: '' }, ctx)).rejects.toThrow('changed on disk')
    expect(now()).toBe(CSS)
  })
})

describe('Grep', () => {
  it('shows the lines around a match when asked for them, whether or not it is told to show lines', async () => {
    const search = async (more: object) => (await grepTool.run({ path: 'style.css', pattern: 'logo-a', ...more }, ctx)).content
    const around = 'style.css-1-body { margin: 0; }\nstyle.css:2:.logo-a { color: teal; }\nstyle.css-3-.logo-b { color: navy; }'
    expect(await search({ context: 1 })).toBe(around)
    expect(await search({ context: 1, output_mode: 'content' })).toBe(around)
    expect(await search({})).toBe('style.css')
    expect(await search({ context: 1, output_mode: 'count' })).toBe('style.css:1')
  })
})
