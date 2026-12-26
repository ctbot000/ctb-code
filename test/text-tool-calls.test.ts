import { describe, expect, it } from 'vitest'
import { announcesAction } from '../src/main/agent/loop'
import { ContentSplitter, parseArguments, recoverTextToolCalls } from '../src/main/providers/text-tool-calls'

// Small models write tool calls as text; these helpers find them, and only them.

const TOOLS = new Set(['Read', 'Edit', 'Bash'])

describe('recoverTextToolCalls', () => {
  it('finds a call written in prose and keeps the prose', () => {
    const text = 'I will read the file first.\n\n{"name": "Read", "arguments": {"file_path": "math.js"}}'
    const found = recoverTextToolCalls(text, TOOLS)
    expect(found.calls).toEqual([{ name: 'Read', input: { file_path: 'math.js' } }])
    expect(found.remainingText).toBe('I will read the file first.')
  })

  it('understands the common wrappers: <tool_call>, code fences, function objects, string arguments', () => {
    const text = '<tool_call>\n{"function": {"name": "Bash", "arguments": "{\\"command\\": \\"ls\\"}"}}\n</tool_call>\n```json\n{"name": "Read", "parameters": {"file_path": "a.ts"}}\n```'
    const found = recoverTextToolCalls(text, TOOLS)
    expect(found.calls).toEqual([
      { name: 'Bash', input: { command: 'ls' } },
      { name: 'Read', input: { file_path: 'a.ts' } }
    ])
    expect(found.remainingText).toBe('')
  })

  it('leaves ordinary JSON and unknown tools alone', () => {
    const text = 'The config is {"name": "demo", "version": 2} and {"name": "Delete", "arguments": {}}.'
    expect(recoverTextToolCalls(text, TOOLS).calls).toEqual([])
  })

  it('refuses malformed JSON instead of guessing', () => {
    const text = '{"name": "Edit", "arguments": {"file_path": "a.js", "old_string": "x" "new_string": "y"}}'
    expect(recoverTextToolCalls(text, TOOLS).calls).toEqual([])
  })
})

describe('parseArguments', () => {
  it('accepts objects, JSON strings, and JSON inside a fence', () => {
    expect(parseArguments({ a: 1 })).toEqual({ input: { a: 1 } })
    expect(parseArguments('{"a": 1}')).toEqual({ input: { a: 1 } })
    expect(parseArguments('```json\n{"a": 1}\n```')).toEqual({ input: { a: 1 } })
    expect(parseArguments('')).toEqual({ input: {} })
  })

  it('reports what is wrong otherwise', () => {
    expect(parseArguments('[1, 2]')).toEqual({ error: 'arguments are JSON but not an object' })
    expect(parseArguments('{"a": ')).toEqual({ error: 'arguments are not valid JSON' })
  })
})

describe('ContentSplitter', () => {
  it('separates <think> reasoning even when a tag is split across chunks', () => {
    const text: string[] = []
    const thinking: string[] = []
    const splitter = new ContentSplitter({ text: (t) => text.push(t), thinking: (t) => thinking.push(t) })
    for (const chunk of ['<thi', 'nk>Let me see', '.</th', 'ink>The answer', ' is 4.']) splitter.pushContent(chunk)
    splitter.flush()
    expect(splitter.thinkingText).toBe('Let me see.')
    expect(splitter.answerText).toBe('The answer is 4.')
    expect(thinking.join('')).toBe('Let me see.')
    expect(text.join('')).toBe('The answer is 4.')
  })

  it('holds back an answer that starts like a tool call', () => {
    const shown: string[] = []
    const splitter = new ContentSplitter({ text: (t) => shown.push(t), thinking: () => {} })
    splitter.pushContent('{"name": "Read", ')
    splitter.pushContent('"arguments": {}}')
    splitter.flush()
    expect(splitter.heldBack).toBe(true)
    expect(shown).toEqual([])
  })
})

describe('announcesAction', () => {
  it('spots a promise of action at the end of an answer', () => {
    expect(announcesAction('The bug is in add(). I will fix it now.')).toBe(true)
    expect(announcesAction("Found it. Let me update math.js.")).toBe(true)
  })

  it('ignores questions and finished summaries', () => {
    expect(announcesAction('I found the bug. Shall I fix it?')).toBe(false)
    expect(announcesAction('Fixed add() in math.js; the tests pass.')).toBe(false)
  })

  it('takes an offer for what it is', () => {
    expect(announcesAction("**What's left:** the unit tests. Let me know and I'll finish those on the next turn.")).toBe(false)
    expect(announcesAction("I'll add the tests now. Let me know what you think.")).toBe(true)
  })
})
