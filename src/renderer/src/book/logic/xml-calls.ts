// Tool calls in the format ornith-1.5:9b's chat template teaches it:
//
//   <tool_call>
//   <function=Read>
//   <parameter=file_path>
//   public/js/shared/stickers.js
//   </parameter>
//   </function>
//   </tool_call>
//
// A parser written for the book, to show what a server's parser does with
// the text; Ollama's own is in Go. A value that reads as JSON (a number, a
// list) becomes that; anything else stays a string, as the template wrote
// it with `| string`.

export interface ParsedCall {
  name: string
  arguments: Record<string, unknown>
}

export interface XmlResult {
  calls: ParsedCall[]
  /** The text outside any call: what the user would read. */
  text: string
  /** A call that was opened and not closed, or not well formed. */
  problems: string[]
}

const CALL = /<tool_call>([\s\S]*?)(<\/tool_call>|$)/g
const FUNCTION = /^\s*<function=([^>\s]+)>([\s\S]*?)<\/function>\s*$/
const PARAMETER = /<parameter=([^>\s]+)>\n?([\s\S]*?)\n?<\/parameter>/g

function valueOf(raw: string): unknown {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'string') return parsed
  } catch {
    /* not JSON: a string, as written */
  }
  return raw
}

export function parseXmlCalls(text: string): XmlResult {
  const calls: ParsedCall[] = []
  const problems: string[] = []
  let outside = ''
  let last = 0
  for (const match of text.matchAll(CALL)) {
    outside += text.slice(last, match.index)
    last = match.index + match[0].length
    if (!match[2]) {
      problems.push('A <tool_call> is opened and never closed.')
      continue
    }
    const fn = FUNCTION.exec(match[1]!)
    if (!fn) {
      problems.push('A <tool_call> holds no well-formed <function=…>…</function>.')
      continue
    }
    const args: Record<string, unknown> = {}
    for (const p of fn[2]!.matchAll(PARAMETER)) args[p[1]!] = valueOf(p[2]!)
    calls.push({ name: fn[1]!, arguments: args })
  }
  outside += text.slice(last)
  return { calls, text: outside.trim(), problems }
}
