import { bashTool } from './bash'
import { editTool, readTool, writeTool } from './files'
import { globTool, grepTool, todoTool } from './search'
import type { Tool } from './types'

/** The tools CTB Code's own loop offers every model, in the order they are listed. In the app, OpenPage joins them (engines/builtin.ts). */
export const TOOLS: Tool<any>[] = [readTool, globTool, grepTool, editTool, writeTool, bashTool, todoTool]
