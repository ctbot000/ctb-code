import { memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'

// Models answer in Markdown; this renders it (GitHub flavour, highlighted code).
// Links open in your browser, or go to onLink when the caller handles them.

export const Markdown = memo(function Markdown({ text, onLink }: { text: string; onLink?: (href: string) => boolean }) {
  const components: Components = {
    a: ({ href, children }) => (
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault()
          if (!href) return
          if (onLink?.(href)) return
          if (/^https?:/.test(href)) void window.ctb.openExternal(href)
        }}
      >
        {children}
      </a>
    )
  }
  return (
    <div className="prose-ctb">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: false }]]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
})
