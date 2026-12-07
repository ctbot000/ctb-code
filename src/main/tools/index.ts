import { bashTool } from './bash'
import { editTool, readTool, writeTool } from './files'
import { globTool, grepTool, todoTool } from './search'
import type { Tool } from './types'

/** The tools CTB Code's own loop offers every model, in the order they are listed. */
export const TOOLS: Tool<any>[] = [readTool, globTool, grepTool, editTool, writeTool, bashTool, todoTool]

export function findTool(name: string): Tool<any> | undefined {
  return TOOLS.find((tool) => tool.name === name) ?? TOOLS.find((tool) => tool.name.toLowerCase() === name.toLowerCase())
}
