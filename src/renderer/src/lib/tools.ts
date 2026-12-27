import {
  AppWindow,
  Bot,
  FilePlus,
  FileText,
  Globe,
  ListTodo,
  Pencil,
  Search,
  SquareTerminal,
  Wrench,
  type LucideIcon
} from 'lucide-react'

// How tool calls look in the transcript. Both engines use Claude Code's tool
// names (Read, Edit, Bash…), so one table covers them.

const ICONS: Record<string, LucideIcon> = {
  Read: FileText,
  Write: FilePlus,
  Edit: Pencil,
  MultiEdit: Pencil,
  NotebookEdit: Pencil,
  Bash: SquareTerminal,
  BashOutput: SquareTerminal,
  Glob: Search,
  Grep: Search,
  OpenPage: AppWindow,
  TodoWrite: ListTodo,
  Task: Bot,
  Agent: Bot,
  WebFetch: Globe,
  WebSearch: Globe
}

export function toolIcon(name: string): LucideIcon {
  return ICONS[name] ?? Wrench
}

const SUMMARY_KEYS = ['command', 'file_path', 'path', 'notebook_path', 'pattern', 'url', 'query', 'description', 'prompt', 'plan']

/** Paths inside the lane's workspace are shown relative to it. */
export function shortenPath(text: string, workdir?: string): string {
  if (!workdir) return text
  for (const root of [workdir, '/private' + workdir]) {
    if (text === root) return '.'
    if (text.startsWith(root + '/')) return text.slice(root.length + 1)
  }
  return text
}

/** A one-line label for a call: the command, the file, the pattern… */
export function toolSummary(name: string, input: unknown, workdir?: string): string {
  if (!input || typeof input !== 'object') return ''
  const record = input as Record<string, unknown>
  if (name === 'TodoWrite' && Array.isArray(record['todos'])) {
    const todos = record['todos'] as { status?: string }[]
    return `${todos.filter((t) => t.status === 'completed').length}/${todos.length} done`
  }
  for (const key of SUMMARY_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return shortenPath(value.trim().split('\n')[0]!, workdir).slice(0, 160)
  }
  return ''
}
