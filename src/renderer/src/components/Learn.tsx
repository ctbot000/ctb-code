import { BookOpen } from 'lucide-react'
import { guide } from '../lib/library'
import { useStore } from '../state/store'
import { PageButton, Reader } from './Reader'

// Learn: the guide's chapters in docs/, with links straight into the real
// source, and into the book (Book.tsx) where it goes further.

export function Learn() {
  const chapterSlug = useStore((s) => s.learnChapter)
  const openLearn = useStore((s) => s.openLearn)
  const index = Math.max(0, guide.findIndex((c) => c.slug === chapterSlug))
  const chapter = guide[index]
  if (!chapter) return <div className="p-8 text-muted">No chapters found in docs/.</div>
  const next = guide[index + 1]

  return (
    <Reader
      shelf="guide"
      icon={<BookOpen size={16} />}
      heading="Learn how a coding agent works"
      page={chapter}
      next={next && { title: next.title, open: () => openLearn(next.slug) }}
      nav={guide.map((c, i) => (
        <PageButton key={c.slug} number={i + 1} title={c.title} active={c.slug === chapter.slug} onClick={() => openLearn(c.slug)} />
      ))}
    />
  )
}
