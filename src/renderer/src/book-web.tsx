import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Book } from './components/Book'
import { bookContents } from './lib/library'
import { useStore } from './state/store'
import type { CtbApi } from '@shared/api'
import './styles.css'

// The book, CTB Code Internal, as a web page on the tutorials site: the
// app's own reader, figures and all. Each chapter is a page of its own
// (book/<slug>.html, written by scripts/build-pages.mjs), and moving
// between chapters changes the address without loading a page. Links to
// the guide go to its pages on the same site.

const media = window.matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => document.documentElement.classList.toggle('dark', media.matches)
applyTheme()
media.addEventListener('change', applyTheme)

/** The chapter an address names: book/<slug>.html, or none for the contents. */
function chapterAt(path: string): string | null {
  const slug = /\/([\w-]+)\.html$/.exec(path)?.[1]
  return slug && bookContents.chapters.some((c) => c.slug === slug) ? slug : null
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
  openBook(chapter) {
    useStore.setState({ view: 'book', bookChapter: chapter })
    history.pushState(null, '', chapter ? `${chapter}.html` : './')
    document.title = titleOf(chapter)
  },
  openLearn(chapter) {
    location.href = chapter ? `../${chapter}.html` : '../'
  }
})
window.addEventListener('popstate', () => {
  const chapter = chapterAt(location.pathname)
  useStore.setState({ bookChapter: chapter })
  document.title = titleOf(chapter)
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="h-dvh bg-canvas text-ink">
      <Book
        actions={
          <>
            <a href="../" className="hover:text-ink">
              The guide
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
