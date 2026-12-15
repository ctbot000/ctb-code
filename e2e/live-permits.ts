// The live test answers its lanes' permission prompts itself, so it must not
// approve everything: real models wander. (Ornith 9B in the Claude Code
// harness once searched the home folder for math.js and edited a file in
// another project.) A prompt is allowed only when every path it names stays
// inside the test's temp folder, and a command only when each part of it
// starts with a program that reads or runs the test. This guards against a
// confused model, not a hostile one: it is not a sandbox.

const PROGRAMS = new Set(['cat', 'cd', 'diff', 'echo', 'find', 'git', 'grep', 'head', 'ls', 'node', 'pwd', 'rg', 'sed', 'sort', 'tail', 'wc'])

/** File contents an edit carries: code, not places the tool will touch. */
const CONTENT_KEYS = new Set(['old_string', 'new_string', 'content'])

export function permits(tool: string, input: unknown, roots: string[]): boolean {
  if (!strings(input).every((text) => staysInside(text, roots))) return false
  if (tool !== 'Bash') return true
  const command = String((input as { command?: unknown } | null)?.command ?? '')
  if (/\$\(|`|--global\b/.test(command)) return false
  return command
    .split(/&&|\|\||[;|\n]/)
    .map((part) => part.trim())
    .filter((part) => part !== '')
    // A bare `cd` goes to the home folder.
    .every((part) => part !== 'cd' && PROGRAMS.has(part.split(/\s+/)[0]!))
}

function staysInside(text: string, roots: string[]): boolean {
  // `..`, `~` and $HOME lead somewhere this check cannot see.
  if (/(^|[\s'"=:/])\.\.(\/|$|[\s'"])|(^|[\s'"=:])~|\$\{?HOME\b/.test(text)) return false
  const paths = text.match(/(?<=^|[\s'"`=:(<>])\/[^\s'"`;|&)<>]*/g) ?? []
  return paths.every((path) => path === '/dev/null' || roots.some((root) => path === root || path.startsWith(`${root}/`)))
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, v]) => (CONTENT_KEYS.has(key) ? [] : strings(v)))
  }
  return []
}
