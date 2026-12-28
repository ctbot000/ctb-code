// JSON laid out for reading: what is short stays on one line, and every line
// says which part of the whole it shows, so that a figure can light one up
// (Wire formats, Inside Claude Code).

export type Path = ReadonlyArray<string | number>

export interface JsonLine {
  text: string
  /** How deep it is indented. */
  depth: number
  path: Path
  /** Whether the line has all of what `path` leads to, and not just its first or last bracket. */
  whole: boolean
}

/** A value on one line, with a space inside its braces. */
function onOneLine(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(onOneLine).join(', ')}]`
  if (value && typeof value === 'object') {
    const fields = Object.entries(value).map(([key, field]) => `${JSON.stringify(key)}: ${onOneLine(field)}`)
    return fields.length ? `{ ${fields.join(', ')} }` : '{}'
  }
  return JSON.stringify(value)
}

/** The lines of a value, none longer than `width` where it can be broken. */
export function jsonLines(value: unknown, width = 80): JsonLine[] {
  const lines: JsonLine[] = []
  const write = (value: unknown, path: Path, depth: number, before: string, after: string): void => {
    const short = `${before}${onOneLine(value)}${after}`
    const items: Array<[string | number, unknown]> = Array.isArray(value) ? [...value.entries()] : value && typeof value === 'object' ? Object.entries(value) : []
    if (!items.length || depth * 2 + short.length <= width) {
      lines.push({ text: short, depth, path, whole: true })
      return
    }
    const [open, close] = Array.isArray(value) ? '[]' : '{}'
    lines.push({ text: `${before}${open}`, depth, path, whole: false })
    items.forEach(([key, item], i) => write(item, [...path, key], depth + 1, Array.isArray(value) ? '' : `${JSON.stringify(key)}: `, i < items.length - 1 ? ',' : ''))
    lines.push({ text: `${close}${after}`, depth, path, whole: false })
  }
  write(value, [], 0, '', '')
  return lines
}

const startsWith = (path: Path, start: Path) => start.every((step, i) => path[i] === step)

/** Whether a line shows any of what `part` leads to. */
export function shows(line: JsonLine, part: Path): boolean {
  return startsWith(line.path, part) || (line.whole && startsWith(part, line.path))
}

/** What a path leads to (undefined: nothing). */
export function at(value: unknown, path: Path): unknown {
  return path.reduce<unknown>((inner, step) => (inner as Record<string | number, unknown> | undefined)?.[step], value)
}
