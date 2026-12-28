import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createTwoFilesPatch } from 'diff'
import { z } from 'zod'
import { editMiss, strayNote, withoutStraySpaces } from '@shared/closest-text'
import type { ToolDisplay } from '@shared/types'
import { displayPath, resolveForEdit, resolveInside } from './paths'
import { clip, ToolError, type Tool, type ToolContext } from './types'

// Read, Write and Edit: the three file tools, modelled on Claude Code's.
//
// Two rules keep the agent from clobbering work:
//  1. Write refuses to replace an existing file the agent has not Read in this
//     session (it would be overwriting text it never saw). Edit replaces only
//     the text it is given. Where the file has that word for word, the model
//     has seen it, if only in a search, so Edit asks for a Read only when it
//     is not there.
//  2. Both refuse if the file changed on disk since that Read (you, or another
//     process, edited it meanwhile).
//
// And Edit never guesses: a text that is not there word for word is not
// replaced. The model is shown the closest text instead, to try again with.
// The one slip it lets pass is a wrong space or line break around the text,
// where the text itself is there, and there only once.
//
// Nor do Write and Edit take a stub for text. In a long conversation the loop
// shortens old calls (trimFileWrites in loop.ts), and a model that sees its
// own earlier call end in such a stub may write the next one that way.

const MAX_LINES = 2000
const MAX_LINE_LENGTH = 2000
/** Room for the line that says where a read stopped and how to go on. */
const WHERE_NEXT = 200
/** A read that cannot take the rest of a file may give up this share of its lines, to end in a better place. */
const GIVE_UP = 0.2

function diffDisplay(path: string, before: string, after: string): ToolDisplay {
  const patch = createTwoFilesPatch(path, path, before, after, '', '', { context: 3 })
  let added = 0
  let removed = 0
  for (const line of patch.split('\n').slice(2)) {
    if (line.startsWith('+') && !line.startsWith('+++')) added++
    else if (line.startsWith('-') && !line.startsWith('---')) removed++
  }
  return { kind: 'diff', path, patch, added, removed }
}

async function mtimeOf(path: string): Promise<number | null> {
  try {
    return (await stat(path)).mtimeMs
  } catch {
    return null
  }
}

/** Whether the agent has read the file. Refuses one that changed on disk since then. */
function wasRead(ctx: ToolContext, path: string, shown: string, mtime: number): boolean {
  const state = ctx.fileState.check(path, mtime)
  if (state === 'changed') throw new ToolError(`${shown} changed on disk since you read it. Read it again before editing.`)
  return state === 'ok'
}

/** What stands in an old call for the file's text that it had. */
export function leftOut(text: string): string {
  const lines = text.split('\n').length
  return `[CTB Code: ${lines.toLocaleString('en-US')} ${lines === 1 ? 'line was' : 'lines were'} left out here, to save context. Read the file to see what it holds now.]`
}
const LEFT_OUT = /^[ \t]*\[CTB Code: [\d,]+ lines? (?:was|were) left out here.*/m

/** Refuses such a stub in a text to write, unless the file has that line already. */
function requireRealText(shown: string, before: string, text: string): void {
  const stub = LEFT_OUT.exec(text)?.[0].trim()
  if (!stub || before.includes(stub)) return
  throw new ToolError(
    `Nothing was written: your text for ${shown} has a note of CTB Code's in it, "${stub}". That note only stands in your older calls, where their text was removed to save context. ` +
      'Send the real text, whole. If you do not know it any more, Read the file first.'
  )
}

/** Lines numbered like `cat -n`, so the model can cite and target lines. */
function numbered(lines: string[], startLine: number): string {
  return lines
    .map((line, i) => {
      const text = line.length > MAX_LINE_LENGTH ? line.slice(0, MAX_LINE_LENGTH) + ' … [line truncated]' : line
      return `${String(startLine + i).padStart(6)}\t${text}`
    })
    .join('\n')
}

const ReadInput = z.object({
  file_path: z.string().describe('Path of the file to read, absolute or relative to the working directory.'),
  offset: z.number().int().min(1).optional().describe('Line number to start from (1-based). Only for large files.'),
  limit: z.number().int().min(1).optional().describe(`How many lines to read (default ${MAX_LINES}).`)
})

/**
 * How many of `lines` fit in `budget` characters once numbered (at least
 * one, so a single long line still shows).
 */
export function linesThatFit(lines: string[], budget: number): number {
  let used = 0
  let count = 0
  for (const line of lines) {
    // A line costs its text (cut at MAX_LINE_LENGTH), its number and a tab, and a newline.
    const cost = Math.min(line.length, MAX_LINE_LENGTH + 20) + 8
    if (count > 0 && used + cost > budget) break
    used += cost
    count++
  }
  return count
}

/**
 * Where to end a read that cannot take all of `lines`, though `fit` of them
 * fit: how many to return.
 *
 * One that ends inside a function shows the model half of it, and a small
 * model makes up the other half (book/context-for-a-long-task.md). So it ends
 * before the least indented line of its last fifth, after a blank line where
 * there is a choice. In nearly every language that is between two functions,
 * and between two paragraphs in a text. On 1,700 files of JavaScript,
 * TypeScript and Python, with a window of 64K, 60 reads in 100 ended inside a
 * function that would have fit whole, and 7 do now, for 2 more reads in 100.
 */
export function endOfRead(lines: string[], fit: number): number {
  let end = fit
  let least = Infinity
  let apart = false
  for (let n = Math.max(1, Math.ceil(fit * (1 - GIVE_UP))); n <= fit; n++) {
    const next = lines[n]
    // At the end of the file. Or before a line that belongs to what is above it.
    if (next === undefined) return fit
    if (!next.trim() || /^\s*([)\]}>]|\/>|<\/)/.test(next)) continue
    const indent = next.replaceAll('\t', '    ').search(/\S/)
    const afterBlank = !lines[n - 1]!.trim()
    if (indent < least || (indent === least && (afterBlank || !apart))) {
      end = n
      least = indent
      apart = afterBlank
    }
  }
  return end
}

export const readTool: Tool<z.infer<typeof ReadInput>> = {
  name: 'Read',
  kind: 'read',
  description:
    'Read a text file from the working directory. Returns its lines numbered like `cat -n`. ' +
    'Call this before editing a file, and whenever you need to see code instead of guessing. ' +
    `Reads up to ${MAX_LINES} lines, fewer when the context window is small (the result then says where to go on); ` +
    'use offset and limit for longer files.',
  schema: ReadInput,
  summarize: (input) => input.file_path,
  async run(input, ctx) {
    const path = resolveInside(ctx.cwd, input.file_path)
    const shown = displayPath(ctx.cwd, path)
    let info
    try {
      info = await stat(path)
    } catch {
      throw new ToolError(`${shown} does not exist. Use Glob to find files.`)
    }
    if (info.isDirectory()) throw new ToolError(`${shown} is a directory. Use Glob or Bash (ls) to list it.`)
    const buffer = await readFile(path)
    if (buffer.subarray(0, 8000).includes(0)) throw new ToolError(`${shown} is a binary file and cannot be shown as text.`)
    const text = buffer.toString('utf8')
    const all = text.split('\n')
    if (all.at(-1) === '') all.pop()
    const start = (input.offset ?? 1) - 1
    if (start > 0 && start >= all.length) {
      // Nothing was shown, so it does not count as a read of the file.
      throw new ToolError(`${shown} ends at line ${all.length}, so there is nothing at line ${start + 1}. Use an offset of ${all.length} or less.`)
    }
    ctx.fileState.record(path, info.mtimeMs)
    if (text.length === 0) return { content: `${shown} is empty.`, display: { kind: 'file', path: shown, lines: 0, startLine: 1 } }
    // Whole lines, as many as the window allows: a small window gets a short
    // read it can continue, rather than a long one cut in the middle. The
    // lines the model asked for are its own choice; any other end is ours.
    const rest = all.slice(start)
    const wanted = Math.min(rest.length, input.limit ?? Infinity)
    const fit = linesThatFit(rest.slice(0, Math.min(wanted, MAX_LINES)), Math.min(ctx.readChars, ctx.maxResultChars - WHERE_NEXT))
    const slice = rest.slice(0, fit < wanted ? endOfRead(rest, fit) : fit)
    let content = numbered(slice, start + 1)
    const end = start + slice.length
    if (slice.length < wanted) {
      content += `\n\n(${all.length} lines in total; showing ${start + 1}-${end}, as many as fit in one read here. Read on with offset ${end + 1}.)`
    } else if (end < all.length) {
      content += `\n\n(${all.length} lines in total; showing ${start + 1}-${end}. Use offset/limit to read more.)`
    }
    return {
      content: clip(content, ctx.maxResultChars),
      display: { kind: 'file', path: shown, lines: slice.length, startLine: start + 1 }
    }
  }
}

const WriteInput = z.object({
  file_path: z.string().describe('Path of the file to write, absolute or relative to the working directory.'),
  content: z.string().describe('The complete new contents of the file.')
})

export const writeTool: Tool<z.infer<typeof WriteInput>> = {
  name: 'Write',
  kind: 'edit',
  description:
    'Create a new file, or replace a whole file. For an existing file you must Read it first. ' +
    'Prefer Edit for changing part of a file: it is safer and cheaper.',
  schema: WriteInput,
  summarize: (input) => input.file_path,
  permissionTarget: (input) => input.file_path,
  fileText: ['content'],
  async run(input, ctx) {
    const path = resolveForEdit(ctx.cwd, input.file_path)
    const shown = displayPath(ctx.cwd, path)
    const mtime = await mtimeOf(path)
    if (mtime !== null && !wasRead(ctx, path, shown, mtime)) throw new ToolError(`${shown} already exists. Read it first, then edit it.`)
    let before = ''
    try {
      before = await readFile(path, 'utf8')
    } catch {
      /* a new file */
    }
    requireRealText(shown, before, input.content)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, input.content, 'utf8')
    ctx.fileState.record(path, (await stat(path)).mtimeMs)
    const lines = input.content.split('\n').length
    return {
      content: `${before ? 'Updated' : 'Created'} ${shown} (${lines} lines).`,
      display: diffDisplay(shown, before, input.content)
    }
  }
}

const EditInput = z.object({
  file_path: z.string().describe('Path of the file to change.'),
  old_string: z.string().describe('The exact text to replace, copied from the file (including indentation).'),
  new_string: z.string().describe('The text to put in its place.'),
  replace_all: z.boolean().optional().describe('Replace every occurrence instead of exactly one.')
})

export const editTool: Tool<z.infer<typeof EditInput>> = {
  name: 'Edit',
  kind: 'edit',
  description:
    'Replace exact text in a file, as Read or Grep has shown it. old_string must match the file exactly (whitespace too) ' +
    'and be unique, unless replace_all is true. Include enough surrounding lines to make it unique.',
  schema: EditInput,
  summarize: (input) => input.file_path,
  permissionTarget: (input) => input.file_path,
  fileText: ['old_string', 'new_string'],
  async run(input, ctx) {
    const path = resolveForEdit(ctx.cwd, input.file_path)
    const shown = displayPath(ctx.cwd, path)
    const mtime = await mtimeOf(path)
    if (mtime === null) throw new ToolError(`${shown} does not exist. Use Write to create it.`)
    const read = wasRead(ctx, path, shown, mtime)
    if (input.old_string === input.new_string) throw new ToolError('old_string and new_string are the same; nothing to change.')
    if (input.old_string === '') throw new ToolError('old_string is empty. Use Write to create or replace a whole file.')
    const before = await readFile(path, 'utf8')
    requireRealText(shown, before, `${input.old_string}\n${input.new_string}`)
    const count = before.split(input.old_string).length - 1
    const fixed = count === 0 ? withoutStraySpaces(before, input.old_string, input.new_string) : null
    if (count === 0 && !fixed) throw new ToolError(read ? editMiss(shown, before, input.old_string) : `old_string is not in ${shown} word for word, and you have not read that file yet. Read it first, then edit it.`)
    const { oldText, newText } = fixed ?? { oldText: input.old_string, newText: input.new_string }
    if (count > 1 && !input.replace_all) {
      throw new ToolError(`old_string occurs ${count} times in ${shown}. Add surrounding lines to make it unique, or set replace_all.`)
    }
    const after = input.replace_all ? before.split(oldText).join(newText) : before.replace(oldText, () => newText)
    await writeFile(path, after, 'utf8')
    // An edit is no Read: Write may still not replace a file that only a search has shown.
    if (read) ctx.fileState.record(path, (await stat(path)).mtimeMs)

    // Show the model the edited region, so it can check the result without a Read.
    const firstLine = before.slice(0, before.indexOf(oldText)).split('\n').length
    const lines = after.split('\n')
    const from = Math.max(1, firstLine - 3)
    const to = Math.min(lines.length, firstLine + newText.split('\n').length + 2)
    const snippet = numbered(lines.slice(from - 1, to), from)
    return {
      content: `Edited ${shown} (${count > 1 ? `${count} occurrences` : '1 occurrence'}).${fixed ? ` ${strayNote(fixed)}` : ''} The changed region now reads:\n${snippet}`,
      display: diffDisplay(shown, before, after)
    }
  }
}
