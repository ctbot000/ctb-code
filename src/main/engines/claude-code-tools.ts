import { createSdkMcpServer, tool, type Options } from '@anthropic-ai/claude-agent-sdk'
import { maxResultChars } from '@shared/loop-limits'
import type { ToolDisplay } from '@shared/types'
import { openPageTool, type OpenPage } from '../tools/page'

// What CTB Code adds to Claude Code's own tools: OpenPage.
//
// Claude Code comes without a browser. A model that builds a page there has to
// find one by itself, and Haiku missed the one that was installed, twice, and
// left its game unplayed (book/checking-the-work.md). So a lane gets the tool
// that CTB Code's own loop has. It runs here, in this process: the SDK passes
// the calls on over the connection that it has to Claude Code anyway, as an
// MCP server would get them.

const SERVER = 'ctb-code'
/** What Claude Code puts before the names of such a server's tools. */
const PREFIX = `mcp__${SERVER}__`

/** Where a result carries what the transcript shows of it. Claude Code hands that back to us, and not to the model. */
const DISPLAY = `${SERVER}/display`

/** Claude Code saves a longer result to a file, and shows the model its first 2,000 characters. */
const LONGEST_RESULT = 40_000

export function pageTool(open: OpenPage, cwd: string, contextWindow: number) {
  const page = openPageTool(open)
  return tool(
    page.name,
    page.description,
    page.schema.shape,
    async (input, extra) => {
      const { signal } = extra as { signal: AbortSignal }
      const { content, display } = await page.run(input, { cwd, signal, maxResultChars: Math.min(LONGEST_RESULT, maxResultChars(contextWindow)) })
      return { content: [{ type: 'text', text: content }], _meta: { [DISPLAY]: display } }
    },
    { annotations: { readOnlyHint: true } }
  )
}

/** The options that give a lane this tool. It only looks, so it needs no permission, as in CTB Code's own loop. */
export function laneTools(open: OpenPage, cwd: string, contextWindow: number): Pick<Options, 'mcpServers' | 'allowedTools'> {
  const page = pageTool(open, cwd, contextWindow)
  return {
    // alwaysLoad: else the model would first have to search for it.
    mcpServers: { [SERVER]: createSdkMcpServer({ name: SERVER, alwaysLoad: true, tools: [page] }) },
    allowedTools: [PREFIX + page.name]
  }
}

/** A tool's name without that prefix: OpenPage has the same one in every lane's transcript. */
export const plainName = (name: string): string => (name.startsWith(PREFIX) ? name.slice(PREFIX.length) : name)

/** What the transcript shows of a result from here. */
export function displayIn(structured: unknown): ToolDisplay | undefined {
  return (structured as { _meta?: Record<string, ToolDisplay | undefined> } | null)?._meta?.[DISPLAY]
}
