import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closestText, editMiss, withoutStraySpaces } from '@shared/closest-text'
import { MISSES, PARTS } from '../src/renderer/src/book/logic/misses'
import { editTool, readTool } from '../src/main/tools/files'
import { FileState, type ToolContext } from '../src/main/tools/types'

// An Edit whose old_string is not in the file. If only the spaces around it
// are wrong, it goes in without them. Otherwise it fails, and shows the closest
// text as the file has it, so that the next try can copy it.

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ctb-closest-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** The closest part of `text` to `wanted`, itself. */
const closest = (text: string, wanted: string) => {
  const found = closestText(text, wanted)
  return found && text.slice(found.start, found.end)
}
/** What a miss offers to copy: all that comes after the first paragraph. */
const offered = (message: string) => message.slice(message.indexOf('\n\n') + 2)

/** A file the agent has read, and Edit on it. */
async function opened(name: string, text: string) {
  const path = join(dir, name)
  writeFileSync(path, text)
  const ctx: ToolContext = { cwd: dir, signal: new AbortController().signal, fileState: new FileState(), maxResultChars: 17203, readChars: 9175, env: process.env, setTodos: () => {} }
  await readTool.run({ file_path: path }, ctx)
  return {
    now: () => readFileSync(path, 'utf8'),
    /** What the tool answers, or its error. */
    edit: (old_string: string, new_string: string): Promise<string> =>
      editTool.run({ file_path: path, old_string, new_string }, ctx).then(
        (result) => result.content,
        (error: Error) => error.message
      )
  }
}

describe('the edits that failed for real', () => {
  it('are the ones the scored run’s session has', () => {
    const { session } = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-22-streak-stickers.json'), 'utf8'))
    const failed: Array<{ n: number; wanted: string; changed: string }> = []
    let n = 0
    for (const item of session.lanes[0].items) {
      if (item.kind === 'step') n = item.step
      if (item.kind === 'tool' && item.name === 'Edit' && item.isError) failed.push({ n, wanted: item.input.old_string, changed: item.input.new_string })
    }
    expect(failed).toEqual(MISSES.filter((m) => m.by === 'the run').map(({ n, wanted, changed }) => ({ n, wanted, changed })))
  })

  const name = (m: (typeof MISSES)[number]) => (m.by === 'try 1' && m.n === 7 ? `${m.by} ${m.n} ${m.part}` : `${m.by} ${m.n}`)
  const [goIn, fail] = [MISSES.filter((m) => m.changed), MISSES.filter((m) => !m.changed)]

  it.each(goIn.map((m) => [name(m), m] as const))('go in at once where only the spaces around the text were wrong: %s', async (key, miss) => {
    const { text } = PARTS[miss.part]
    const file = await opened(`${key}.js`, text + '\n')
    const told = await file.edit(miss.wanted, miss.changed!)
    expect(told).toContain('Edited')
    expect(told).toContain('old_string had spaces or line breaks before the text that the file does not have there, so the edit was made without them.')
    // Two new names in the middle of the list, with one space between them as in the rest of it.
    expect(file.now()).toBe(text.replace(miss.wanted.trim(), miss.changed!.trim()) + '\n')
    const names = (list: string) => [...list.matchAll(/'(\w+)'/g)].map((m) => m[1]!)
    expect(names(file.now()).filter((n) => !names(text).includes(n))).toEqual(['dailies', 'dailybest'])
    expect(file.now()).not.toMatch(/,\S|\s\s/)
  })

  const keys = 'in the middle of line 195, which is one line of 1,455 characters'
  const dots = `because of the "..." before it. The text is ${keys}.`
  const expected: Record<string, { why: string; text: string }> = {
    // A line made up from two real ones: the closer of them.
    'try 1 7 stickers': { why: '. The closest text is line 168.', text: PARTS.stickers.text.split('\n')[3]! },
    'try 1 7 keys': { why: dots, text: "'bounces', 'ropejumps', 'ropebest', 'campouts'," },
    'try 1 9': { why: dots, text: "'bounces', 'ropejumps', 'ropebest', 'campouts'," },
    'try 2 26': { why: 'because of its spaces or line breaks. The text is lines 14-15.', text: PARTS.daily.text.split('\n').slice(1).join('\n') }
  }

  it.each(fail.map((m) => [name(m), m] as const))('or are shown the text they meant, which then works: %s', async (key, miss) => {
    const part = PARTS[miss.part]
    const { why, text } = expected[key]!
    const message = editMiss(part.file, part.text, miss.wanted, part.firstLine)
    expect(message.replace(' .', '.')).toContain(`old_string was not found in ${part.file} ${why}`.replace(' .', '.'))
    expect(offered(message)).toBe(text)

    // Through the tool: the first try fails, and one with what it showed goes in.
    const file = await opened(`${key}.js`, part.text + '\n')
    const told = await file.edit(miss.wanted, 'CHANGED')
    expect(file.now()).toBe(part.text + '\n')
    await file.edit(offered(told), 'CHANGED')
    expect(file.now()).toBe(part.text.replace(text, 'CHANGED') + '\n')
  })
})

describe('withoutStraySpaces', () => {
  const code = ['function claim(now) {', '  const got = take(now)', '  if (!got) return null', '  return got', '}', ''].join('\n')
  const fix = (oldText: string, newText: string, text = code) => {
    const fixed = withoutStraySpaces(text, oldText, newText)
    return fixed && [fixed.oldText, fixed.newText]
  }

  it('leaves out only the spaces and line breaks that the file does not have', () => {
    expect(fix('    const got = take(now)', '    const got = claimed(now)')).toEqual(['  const got = take(now)', '  const got = claimed(now)'])
    expect(fix('\n\n  return got\n}\n\n', '\n\n  return [got]\n}\n\n')).toEqual(['\n  return got\n}\n', '\n  return [got]\n}\n'])
    expect(fix('\n\nfunction claim(now) {', '\n\nfunction claim(today) {')).toEqual(['function claim(now) {', 'function claim(today) {'])
    expect(fix('\tif (!got) return null  ', '\tif (!got) return false  ')).toEqual(['if (!got) return null', 'if (!got) return false'])
    // Nothing takes the text's place, so there is nothing to leave out of it.
    expect(fix('    return got\n', '')).toEqual(['  return got\n', ''])
  })

  it('says where they were', () => {
    expect(withoutStraySpaces(code, '    return got\n}\n\n', '    return 1\n}\n\n')).toMatchObject({ strayBefore: '  ', strayAfter: '\n' })
    expect(withoutStraySpaces(code, '  return got  ', '  return 1  ')).toMatchObject({ strayBefore: '', strayAfter: '  ' })
  })

  it('does not choose between two places, or take a part of a word', () => {
    expect(fix('    return null', '    return 0', code + code)).toBeNull()
    expect(fix('  id', '  name', "const width = 'wide'")).toBeNull()
    expect(fix('id  ', 'name  ', "const ideal = 'wide'")).toBeNull()
    expect(fix('  id', '  name', "const size = { id: 1 }".replace(' id', '\tid'))).toEqual(['id', 'name'])
  })

  it('takes a line break at its word: the line has to end there in the file too', () => {
    expect(fix('  return x\n', '  return y\n', 'return x + 1\n')).toBeNull()
    expect(fix('\n  foo()', '\n  bar()', 'const a = b.foo()\n')).toBeNull()
    // Spaces at the end of the file's line, and no break at the end of the file, are only spaces.
    expect(fix('  return x\n', '  return y\n', 'return x  \n')).toEqual(['return x', 'return y'])
    expect(fix('return x\n', 'return y\n', 'f()\nreturn x')).toEqual(['return x', 'return y'])
  })

  it('leaves an edit alone that may be about the spaces', () => {
    expect(fix('    return got', '  return 1')).toBeNull()
    expect(fix('    return got', 'return 1')).toBeNull()
    // One line break is real here and one is not. Which of them did the new text drop?
    expect(fix('  return got\n\n', '  return got\n  // The end.\n')).toBeNull()
  })

  it('does not indent several new lines by a wrong guess', () => {
    expect(fix('    const got = take(now)', '    const day = dayOf(now)\n    const got = take(day)')).toBeNull()
    // In the middle of a line there is no indentation to get wrong…
    expect(fix('  return null', '  {\n    return null\n  }')).toEqual(['return null', '{\n    return null\n  }'].map((t) => ` ${t}`))
    // …and with several old lines, only the first one's was.
    expect(fix('    const got = take(now)\n  if (!got) return null', '    const got = take(now)\n  if (!got) return 0\n  got.n++')).toEqual([
      '  const got = take(now)\n  if (!got) return null',
      '  const got = take(now)\n  if (!got) return 0\n  got.n++'
    ])
  })

  it('is no help when anything else is wrong', () => {
    expect(fix('  if (!got)  return null', '  if (!got) return 0')).toBeNull()
    expect(fix('  ... return got', '  ... return 1')).toBeNull()
    expect(fix('  \n', '  x\n')).toBeNull()
  })
})

describe('what an Edit shows of its change', () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)

  it('is the place it changed, also when it took text out', async () => {
    const file = await opened('lines.txt', lines.join('\n') + '\n')
    expect(await file.edit('line 20\n', '')).toBe(
      'Edited lines.txt (1 occurrence). The changed region now reads:\n' + [17, 18, 19, 21, 22, 23, 24].map((n, i) => `${String(17 + i).padStart(6)}\tline ${n}`).join('\n')
    )
  })

  it('or puts in text that the file has further up', async () => {
    const file = await opened('twice.txt', lines.join('\n') + '\n')
    expect(await file.edit('line 20\n', 'line 1\n')).toContain('    20\tline 1\n')
  })
})

describe('closestText', () => {
  const code = ['function claim(now) {', '  const got = take(this.daily, now)', '  if (!got) return null', '  this.earn(got.coins)', '  return got', '}'].join('\n')

  it('looks past spaces and line breaks', () => {
    expect(closest(code, 'if(!got)\n    return null')).toBe('if (!got) return null')
    expect(closestText(code, 'if(!got)\n    return null')!.same).toBe(true)
    expect(closestText(code, '... if(!got)\n    return null')!.same).toBe(true)
    expect(closestText(code, 'if(!gotten)\n    return null')!.same).toBe(false)
    expect(closest('a\tb\r\nc d', 'a b\nc  d')).toBe('a\tb\r\nc d')
  })

  it('finds a text with a word or two wrong, whole words only', () => {
    expect(closest(code, 'this.addCoins(got.coins)\nreturn got')).toBe('this.earn(got.coins)\n  return got')
    expect(closest(code, 'const gotten = take(this.daily, now)')).toBe('const got = take(this.daily, now)')
    expect(closest('let everything = countAll(items)', 'everythin = countAll(item')).toBe('everything = countAll(items')
  })

  it('leaves out what the text wanted has extra at its ends, and says what', () => {
    expect(closest(code, '... if (!got) return null ...')).toBe('if (!got) return null')
    const wanted = '// Nothing yet:\n  this.earn(got.coins)\n  return got'
    expect(closest(code, wanted)).toBe('  this.earn(got.coins)\n  return got')
    expect(closestText(code, wanted)).toMatchObject({ extraBefore: '// Nothing yet:', extraAfter: '' })
    expect(closestText(code, `${code.split('\n').slice(3).join('\n')}\n\n// The end.`)).toMatchObject({ extraBefore: '', extraAfter: '// The end.' })
  })

  it('takes the whole line where its first or last word is wrong, not missing', () => {
    expect(closest(code, 'self.earn(got.coins)\n  return got')).toBe('this.earn(got.coins)\n  return got')
    expect(closest(code, '  self.earn(got.coins)\n  return got')).toBe('  this.earn(got.coins)\n  return got')
    expect(closest(code, 'if (!got) return undefined')).toBe('if (!got) return null')
    // In a long line, the same first word is one too many.
    const list = `const KEYS = [${Array.from({ length: 40 }, (_, i) => `'key${i}'`).join(', ')}]`
    expect(closest(list, "KEYS 'key20', 'key21', 'key22', 'key23',")).toBe("'key20', 'key21', 'key22', 'key23',")
  })

  it('keeps a line’s indentation when the text wanted has some, and not when it has none', () => {
    expect(closest(code, '  this.earn(got.coin)')).toBe('  this.earn(got.coins)')
    expect(closest(code, 'this.earn(got.coin)')).toBe('this.earn(got.coins)')
  })

  it('does not cut an emoji in half', () => {
    const stickers = "{ icon: '🏅', name: 'Champ' }"
    expect(closest(stickers, "🎁', name: 'Champ' }")).toBe("🏅', name: 'Champ' }")
  })

  it('finds nothing where nothing is close', () => {
    expect(closestText(code, 'socket.emit("streak", { days })')).toBeNull()
    expect(closestText(code, '   \n')).toBeNull()
    expect(closestText('', 'anything')).toBeNull()
    // Too short to be sure of: close to many things.
    expect(closestText(code, 'gut')).toBeNull()
  })
})

describe('editMiss', () => {
  it('says so when nothing is close', () => {
    expect(editMiss('a.js', 'const a = 1\n', 'socket.emit("streak", { days })')).toBe(
      'old_string was not found in a.js, and nothing there is close to it. Read the file again and copy the text exactly.'
    )
  })

  it('says what is wrong when the rest is right, and gives the text to copy last', () => {
    const line = "const KEYS = ['a', 'b', 'bounces', 'ropejumps', 'ropebest', 'z']"
    expect(editMiss('a.js', `${line}\n`, "  'bounces', 'ropejumps', 'ropebest',")).toBe(
      'old_string was not found in a.js because of the spaces around it. The text is in the middle of line 1. ' +
        "Send the edit again with old_string exactly as below, starting at its first character, without spaces before it, and change new_string to match:\n\n'bounces', 'ropejumps', 'ropebest',"
    )
    expect(editMiss('a.js', `${line}\n`, "  ... 'bounces', 'ropejumps', 'ropebest',")).toBe(
      'old_string was not found in a.js because of the "..." before it. The text is in the middle of line 1. ' +
        'Send the edit again with old_string exactly as below, starting at its first character, without "..." or spaces before it, and change new_string to match:\n\n\'bounces\', \'ropejumps\', \'ropebest\','
    )
    expect(editMiss('a.js', 'one\n  two(2, 3)\n', '  two(2,3)')).toBe(
      'old_string was not found in a.js because of its spaces or line breaks. The text is line 2. Send the edit again with old_string exactly as below, and change new_string to match:\n\n  two(2, 3)'
    )
  })

  it('leaves it open whether a text that is only close is the one meant', () => {
    expect(editMiss('a.js', 'one\n  two(2, 3)\n', '  too(2, 3)')).toBe(
      'old_string was not found in a.js. The closest text is line 2. If that is the text you meant, send the edit again with old_string exactly as below, and change new_string to match:\n\n  two(2, 3)'
    )
  })

  it('warns that the text is there more than once', () => {
    expect(editMiss('a.js', '  return null;\n'.repeat(3), 'return  null;')).toContain('exactly as below, and more of the text around it, since it occurs 3 times, and change new_string')
  })

  it('shows only the lines that differ of a long text', () => {
    const lines = Array.from({ length: 80 }, (_, i) => `  const value${i} = compute(${i}, 'some text on line ${i + 1}')`)
    const wanted = lines.slice(10, 70).map((l, i) => (i === 5 || i === 30 ? l.replace('compute', 'calculate') : l)).join('\n')
    expect(editMiss('a.js', lines.join('\n'), wanted)).toBe(
      'old_string was not found in a.js. The closest text is lines 11-70. If that is the text you meant, correct these lines of old_string, as the file has them, and send the edit again:\n\n' +
        `    16\t${lines[15]}\n    41\t${lines[40]}`
    )
    const allWrong = lines.map((l) => l.replace('compute', 'calculate')).join('\n')
    const long = editMiss('a.js', lines.join('\n'), allWrong)
    expect(long).toMatch(/\n\(and \d+ more lines\)$/)
    expect(long.length).toBeLessThan(2400)
  })
})
