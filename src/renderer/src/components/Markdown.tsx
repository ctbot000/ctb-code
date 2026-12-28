import type { Element, ElementContent } from 'hast'
import { memo, useEffect, useMemo, useRef, type ReactNode } from 'react'
import ReactMarkdown, { type Components, type Options } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'

// Models answer in Markdown; this renders it (GitHub flavour, highlighted code).
// Links open in your browser, or go to onLink when the caller handles them.
// A caller can draw a fenced block itself (block): the book draws its
// figures and tools from ```widget blocks this way. It can also ask for an id
// on every heading (headingIds), the one GitHub gives it, for links to go to.

/** Draws a fenced block, or returns null to show it as code. */
export type BlockRenderer = (lang: string, meta: string, text: string) => ReactNode | null

function textOf(node: Element | ElementContent): string {
  if (node.type === 'text') return node.value
  return 'children' in node ? node.children.map(textOf).join('') : ''
}

const HIGHLIGHT: NonNullable<Options['rehypePlugins']>[number] = [rehypeHighlight, { detect: false, plainText: ['widget'] }]

export const Markdown = memo(function Markdown({
  text,
  onLink,
  block,
  headingIds
}: {
  text: string
  onLink?: (href: string) => boolean
  block?: BlockRenderer
  headingIds?: boolean
}) {
  // The latest link handler, read when a link is clicked, so that a new
  // handler does not make new components: a figure drawn in a block would
  // start over every time its page drew again.
  const linkHandler = useRef(onLink)
  useEffect(() => {
    linkHandler.current = onLink
  })
  const components = useMemo<Components>(
    () => ({
      pre: ({ node, children, ...rest }) => {
        const code = node?.children.find((child): child is Element => child.type === 'element' && child.tagName === 'code')
        const lang = ((code?.properties?.className as string[] | undefined) ?? []).find((c) => c.startsWith('language-'))?.slice('language-'.length)
        if (block && code && lang) {
          const drawn = block(lang, String((code.data as { meta?: unknown } | undefined)?.meta ?? ''), textOf(code))
          if (drawn) return <>{drawn}</>
        }
        return <pre {...rest}>{children}</pre>
      },
      a: ({ href, children }) => (
        <a
          href={href}
          onClick={(event) => {
            event.preventDefault()
            if (!href) return
            if (linkHandler.current?.(href)) return
            if (/^https?:/.test(href)) void window.ctb.openExternal(href)
          }}
        >
          {children}
        </a>
      )
    }),
    [block]
  )
  return (
    <div className="prose-ctb">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={headingIds ? [HIGHLIGHT, rehypeSlug] : [HIGHLIGHT]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
})
