import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Book } from './components/Book'
import { bookContents } from './lib/library'
import { useStore } from './state/store'
import type { CtbApi } from '@shared/api'
import './styles.css'

// The book, CTB Code Internal, as a web page on the site: the app's own
// reader, figures and all. Each chapter is a page of its own
// (book/<slug>.html, written by scripts/build-pages.mjs), and moving
// between chapters changes the address without loading a page. A heading in
// the address (scorecard.html#adding-a-run) is where the page opens.

const media = window.matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => document.documentElement.classList.toggle('dark', media.matches)
applyTheme()
media.addEventListener('change', applyTheme)

/** The chapter an address names: book/<slug>.html, or none for the contents. */
function chapterAt(path: string): string | null {
  const slug = /\/([\w-]+)\.html$/.exec(path)?.[1]
  return slug && bookContents.chapters.some((c) => c.slug === slug) ? slug : null
}

/** The heading an address names, after its #. */
function headingAt(hash: string): { id: string } | null {
  return hash.length > 1 ? { id: decodeURIComponent(hash.slice(1)) } : null
}

function titleOf(chapter: string | null): string {
  const found = bookContents.chapters.find((c) => c.slug === chapter)
  return found ? `${found.title} · ${bookContents.title}` : bookContents.title
}

// A page has no app around it: it can open a link, and nothing else.
const open = async (url: string) => void window.open(url, '_blank', 'noopener,noreferrer')
window.ctb = new Proxy({ openExternal: open } as Partial<CtbApi>, {
  get: (target, key) =>
    key in target ? target[key as keyof CtbApi] : () => Promise.reject(new Error(`${String(key)} is only in the app`))
}) as CtbApi

useStore.setState({
  view: 'book',
  bookChapter: chapterAt(location.pathname),
  bookHeading: headingAt(location.hash),
  openBook(chapter, heading) {
    useStore.setState({ view: 'book', bookChapter: chapter, bookHeading: heading ? { id: heading } : null })
    history.pushState(null, '', (chapter ? `${chapter}.html` : './') + (heading ? `#${encodeURIComponent(heading)}` : ''))
    document.title = titleOf(chapter)
  }
})
window.addEventListener('popstate', () => {
  const chapter = chapterAt(location.pathname)
  useStore.setState({ bookChapter: chapter, bookHeading: headingAt(location.hash) })
  document.title = titleOf(chapter)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="h-dvh bg-canvas text-ink">
      <Book
        actions={
          <>
            <a href="../#recorded-sessions" className="hover:text-ink">
              Recorded sessions
            </a>
            <a href="https://github.com/ctbot000/ctb-code" className="hover:text-ink">
              GitHub
            </a>
          </>
        }
      />
    </div>
  </StrictMode>
)
