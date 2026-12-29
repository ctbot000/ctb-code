import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clip } from '@shared/clip'
import { bashTool } from '../src/main/tools/bash'
import { readTool } from '../src/main/tools/files'
import { grepTool } from '../src/main/tools/search'
import { FileState, ToolError, type ToolContext } from '../src/main/tools/types'

// What a tool result says about itself has to be true: how much a cut left
// out, however often the result was cut, and that a file ended.

const NOTE = /\n\n… \[(\d+) characters omitted to save context\] …\n\n/

/** What the note says is missing, checked against what is: `original` characters less those kept. */
function saysWhatIsMissing(text: string, original: number): number {
  const note = NOTE.exec(text)!
  const missing = original - (text.length - note[0].length)
  expect(Number(note[1])).toBe(missing)
  expect(text.match(new RegExp(NOTE, 'g'))).toHaveLength(1)
  return missing
}

const lines = (n: number) => Array.from({ length: n }, (_, i) => `${i + 1}: some text on line ${i + 1}`).join('\n')

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ctb-clip-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const ctx = (maxResultChars: number, fileState = new FileState()): ToolContext => ({
  cwd: dir,
  signal: new AbortController().signal,
  fileState,
  maxResultChars,
  readChars: maxResultChars,
  env: process.env,
  setTodos: () => {}
})

describe('clip', () => {
  it('leaves a text that fits alone, and keeps both ends of one that does not', () => {
    expect(clip('short', 10)).toBe('short')
    const text = lines(2000)
    const cut = clip(text, 5000)
    expect(cut.length).toBeLessThanOrEqual(5000)
    expect(text.startsWith(cut.slice(0, 2500))).toBe(true)
    expect(text.endsWith(cut.slice(-1500))).toBe(true)
    saysWhatIsMissing(cut, text.length)
  })

  it('changes nothing when it cuts again at the same size', () => {
    // profile.js in the second scored run: the tool cut it, then the loop did.
    const text = lines(2000).slice(0, 35588)
    const once = clip(text, 17203)
    expect(saysWhatIsMissing(once, 35588)).toBe(18435)
    expect(clip(once, 17203)).toBe(once)
  })

  it('adds up what every cut took, at any sizes', () => {
    const text = lines(5000)
    let cut = text
    for (const max of [60_000, 17_203, 9175, 1000, 200, 60, 20]) {
      cut = clip(cut, max)
      saysWhatIsMissing(cut, text.length)
    }
  })

  it('keeps count while a text grows', () => {
    let kept = ''
    let length = 0
    for (let i = 0; i < 300; i++) {
      const more = `${i} ${'y'.repeat((i * 37) % 500)}\n`
      length += more.length
      kept += more
      if (kept.length > 4000) kept = clip(kept, 2000)
    }
    saysWhatIsMissing(clip(kept, 1000), length)
  })
})

describe('a long command output', () => {
  it('says how much of it is missing, not only of the part that was held', async () => {
    const result = await bashTool.run({ command: 'seq 1 60000; echo the end' }, ctx(3000))
    const whole = Array.from({ length: 60000 }, (_, i) => i + 1).join('\n') + '\nthe end'
    expect(result.content.length).toBeLessThanOrEqual(3000)
    expect(result.content.startsWith('1\n2\n3\n')).toBe(true)
    expect(result.content.endsWith('60000\nthe end')).toBe(true)
    expect(saysWhatIsMissing(result.content, whole.length)).toBeGreaterThan(300_000)
  })

  it('has every character whole, though one may arrive in two parts', async () => {
    const korean = Array.from({ length: 6000 }, (_, i) => `${i}점입니다. 다시 해 보세요!`)
    writeFileSync(join(dir, 'korean.txt'), korean.join('\n'))
    for (const command of ['cat korean.txt', 'cat korean.txt >&2']) expect((await bashTool.run({ command }, ctx(1e6))).content).toBe(korean.join('\n'))
    const found = await grepTool.run({ pattern: '점', path: 'korean.txt', output_mode: 'content', head_limit: 6000 }, ctx(1e6))
    expect(found.content).toBe(korean.map((line, i) => `korean.txt:${i + 1}:${line}`).join('\n'))
  })
})

describe('a Read past the end of a file', () => {
  it('says where the file ends, and does not count as having read it', async () => {
    const path = join(dir, 'profile.js')
    writeFileSync(path, lines(784) + '\n')
    const fileState = new FileState()
    const read = (offset: number) => readTool.run({ file_path: 'profile.js', offset, limit: 40 }, ctx(9175, fileState))
    await expect(read(2680)).rejects.toThrow(new ToolError('profile.js ends at line 784, so there is nothing at line 2680. Use an offset of 784 or less.'))
    await expect(read(785)).rejects.toThrow('nothing at line 785')
    expect(fileState.check(path, statSync(path).mtimeMs)).toBe('never-read')
    expect((await read(784)).content).toBe('   784\t784: some text on line 784')
    expect(fileState.check(path, statSync(path).mtimeMs)).toBe('ok')
  })

  it('still shows an empty file as empty', async () => {
    writeFileSync(join(dir, 'empty.txt'), '')
    expect((await readTool.run({ file_path: 'empty.txt' }, ctx(9175))).content).toBe('empty.txt is empty.')
  })
})
