import clsx from 'clsx'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CHECKS, look, qwenGame, type Ask, type Game } from '../logic/feedback'
import { Button, Controls, DataTable, Note, Segmented } from '../kit'

// The game that Qwen wrote, run by its own code: it takes an answer, puts up
// a message and hides it again before the browser draws. Below it, what the
// model's scripts asked of the page, with the answers it gives right now.

const ASKS: Record<Ask, string> = {
  seen: 'Can the message be seen?',
  says: 'Does its text say right or wrong, as it should?',
  score: 'Does the score fit?'
}

interface Seen {
  answers: Record<Ask, boolean>
  text: string
  /** How long the message was up, in milliseconds (null: it still is). */
  up: number | null
}

export default function HiddenMessage() {
  const [keep, setKeep] = useState(false)
  const [seen, setSeen] = useState<Seen | null>(null)
  const prompt = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const score = useRef<HTMLSpanElement>(null)
  const streak = useRef<HTMLSpanElement>(null)
  const game = useRef<Game | null>(null)
  const byHand = useRef(false)
  const times = useRef({ shown: 0, hidden: null as number | null })

  useEffect(() => {
    const line = result.current!
    const field = input.current!
    game.current = qwenGame(
      {
        prompt: prompt.current!,
        input: {
          get value() {
            return field.value
          },
          set value(text) {
            field.value = text
          },
          // Its code brings the cursor back to the field. A page of the book must not jump there by itself.
          focus: () => {
            if (byHand.current) field.focus()
          }
        },
        result: {
          get textContent() {
            return line.textContent
          },
          set textContent(text) {
            line.textContent = text
          },
          get className() {
            return line.dataset.type ?? ''
          },
          set className(type) {
            line.dataset.type = type
          },
          get hidden() {
            return line.hidden
          },
          set hidden(hidden) {
            line.hidden = hidden
            if (hidden) times.current.hidden = performance.now()
            else times.current = { shown: performance.now(), hidden: null }
          }
        },
        score: score.current!,
        streak: streak.current!
      },
      { keep }
    )
    setSeen(null)
  }, [keep])

  const submit = useCallback((value?: number) => {
    const field = input.current!
    if (value !== undefined) field.value = String(value)
    const typed = parseInt(field.value, 10)
    if (Number.isNaN(typed)) return
    const given = { right: typed === game.current!.question().ans, scoreBefore: Number(score.current!.textContent) }
    game.current!.answer()
    const { shown, hidden } = times.current
    setSeen({
      answers: look({ result: result.current!, score: score.current! }, given),
      text: result.current!.textContent ?? '',
      up: hidden === null ? null : hidden - shown
    })
  }, [])

  const mark = (ok: boolean) => <span className={clsx('font-semibold', ok ? 'text-ok' : 'text-bad')}>{ok ? '✓ yes' : '✗ no'}</span>
  const verdict = (asks: readonly Ask[]) => {
    if (!seen) return '–'
    const failed = asks.some((ask) => !seen.answers[ask])
    return <span className={clsx('font-semibold', failed ? 'text-bad' : 'text-ok')}>{failed ? 'an error' : 'ALL CHECKS PASSED'}</span>
  }
  return (
    <div className="flex flex-col gap-4">
      <Controls>
        <Segmented
          label="The game's code"
          options={[
            { value: 'as-is', label: 'As Qwen wrote it' },
            { value: 'keep', label: 'Without the call that hides it' }
          ]}
          value={keep ? 'keep' : 'as-is'}
          onChange={(next) => setKeep(next === 'keep')}
        />
      </Controls>
      <form
        className="flex flex-col items-center gap-2 rounded-lg border border-line bg-subtle px-3 py-3"
        onSubmit={(event) => {
          event.preventDefault()
          byHand.current = true
          submit()
          byHand.current = false
        }}
      >
        <div className="text-[12px] text-muted">
          Score <span ref={score} className="font-semibold text-ink tabular-nums" /> · in a row <span ref={streak} className="font-semibold text-ink tabular-nums" />
        </div>
        <div ref={prompt} className="text-[26px] leading-tight font-semibold text-ink tabular-nums" />
        <div className="flex gap-2">
          <input
            ref={input}
            type="number"
            aria-label="Your answer"
            className="w-24 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-center text-[15px] text-ink tabular-nums outline-none focus:border-[var(--c-accent)]"
          />
          <button type="submit" className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12.5px] font-medium text-ink hover:bg-hover">
            Enter
          </button>
        </div>
        <div className="flex h-6 items-center text-[14px] font-semibold text-ink">
          <div ref={result} />
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        <Button primary onClick={() => submit(game.current!.question().ans)}>
          Give the right answer
        </Button>
        <Button onClick={() => submit(game.current!.question().ans + 1)}>Give a wrong one</Button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-line" aria-live="polite">
        <DataTable
          columns={["What Qwen's scripts asked", 'Now', CHECKS.first.title, CHECKS.last.title]}
          rows={[
            ...CHECKS.first.asks.map((ask) => [
              ASKS[ask],
              seen ? mark(seen.answers[ask]) : '–',
              'asked',
              (CHECKS.last.asks as readonly Ask[]).includes(ask) ? 'asked' : <span className="font-semibold text-bad">not asked</span>
            ]),
            ['So the script says', '', verdict(CHECKS.first.asks), verdict(CHECKS.last.asks)]
          ]}
        />
      </div>
      <div className="min-h-9 text-[12px] text-ink">
        {seen &&
          (seen.up === null
            ? `“${seen.text}” stays until the next answer.`
            : `“${seen.text}” was there for ${seen.up < 0.1 ? 'less than 0.1' : seen.up.toFixed(1)} ms. A screen that draws 60 pictures a second needs 16.7 ms for the next one.`)}
      </div>
      <Note>The functions are Qwen&apos;s own, running on this page. 정답 means right, and 오답 wrong.</Note>
    </div>
  )
}
