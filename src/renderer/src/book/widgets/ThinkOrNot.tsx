import { Check, X } from 'lucide-react'
import { useState } from 'react'
import { THINKING, type Asked } from '../data'
import { fmt, Note, Segmented, Stat, Stats } from '../kit'

// The same 24 short questions, asked of ornith with its thinking off and on:
// what it answered, what that cost, and the thinking itself.

type Kind = (typeof THINKING.questions)[number]['kind']
const sum = (answers: Asked[], of: (a: Asked) => number) => answers.reduce((total, a) => total + of(a), 0)

export default function ThinkOrNot() {
  const [kind, setKind] = useState<Kind>('count')
  const [open, setOpen] = useState(6)
  const { items } = THINKING.questions.find((q) => q.kind === kind)!
  const item = items[open]!
  const [off, on] = [items.map((i) => i.off), items.map((i) => i.on)]
  const right = (answers: Asked[]) => `${answers.filter((a) => a.right).length} of ${answers.length}`
  const cost = (answers: Asked[]) => `${fmt.int(sum(answers, (a) => a.tokens))} tokens, ${fmt.seconds(sum(answers, (a) => a.ms))}`
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Kind of question"
        options={THINKING.questions.map((q) => ({ value: q.kind, label: q.title }))}
        value={kind}
        onChange={(value) => {
          setKind(value)
          setOpen(0)
        }}
      />
      <Stats>
        <Stat label="Right with thinking off" value={right(off)} hint={cost(off)} />
        <Stat label="Right with thinking on" value={right(on)} hint={cost(on)} />
      </Stats>
      <div className="overflow-auto rounded-lg border border-line">
        <table className="w-full border-collapse text-[12px]" style={{ display: 'table', margin: 0, overflowWrap: 'normal' }}>
          <thead className="bg-subtle">
            <tr>
              {['Question', 'Answer', 'Thinking off', 'Thinking on', 'Tokens'].map((column, i) => (
                <th key={column} className={`px-2.5 py-1.5 font-medium text-muted ${i === 0 ? 'text-left' : 'text-right'}`} style={{ border: 'none' }}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((q, i) => (
              <tr key={i} className="cursor-pointer border-t border-line hover:bg-hover" style={i === open ? { background: 'var(--c-hover)' } : undefined} onClick={() => setOpen(i)}>
                <td className="px-2.5 py-1 text-left" style={{ border: 'none' }}>
                  <button type="button" aria-pressed={i === open} onFocus={() => setOpen(i)} className="text-left text-ink">
                    {short(q.ask)}
                  </button>
                </td>
                <td className="px-2.5 py-1 text-right tabular-nums" style={{ border: 'none' }}>
                  {q.answer}
                </td>
                {[q.off, q.on].map((a, k) => (
                  <td key={k} className="px-2.5 py-1 text-right tabular-nums" style={{ border: 'none' }}>
                    <span className="inline-flex items-center gap-1">
                      {a.said}
                      {a.right ? <Check className="size-3.5 text-[var(--c-ok)]" aria-label="right" /> : <X className="size-3.5 text-[var(--c-bad)]" aria-label="wrong" />}
                    </span>
                  </td>
                ))}
                <td className="px-2.5 py-1 text-right whitespace-nowrap text-muted tabular-nums" style={{ border: 'none' }}>
                  {q.off.tokens} / {q.on.tokens}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex max-h-56 flex-col gap-1 overflow-auto rounded-lg border border-line bg-subtle px-3 py-2 text-[12px]">
        <div className="text-[11px] text-muted">It was asked</div>
        <div className="whitespace-pre-wrap text-ink">{item.ask}</div>
        <div className="mt-1 text-[11px] text-muted">It thought, for {fmt.seconds(item.on.ms)}</div>
        <div className="font-mono text-[11.5px] break-words whitespace-pre-wrap text-ink">{item.on.thinking}</div>
      </div>
      <Note>
        Asked of {THINKING.model} on {THINKING.captured.replace(' (KST)', '')}, one try each, with Ollama&apos;s default sampling and a fixed seed. Tokens are the whole
        answer&apos;s, with thinking off and on. Pick a question to read its thinking.
      </Note>
    </div>
  )
}

/** The part of a question that differs from the others of its kind. */
function short(ask: string): string {
  const [question, list] = ask.split('\n\n')
  if (list) return `${list.slice(0, 24)}…`
  return (/capital of (.+)\?/.exec(question!) ?? /What is (.+)\?/.exec(question!))![1]!
}
