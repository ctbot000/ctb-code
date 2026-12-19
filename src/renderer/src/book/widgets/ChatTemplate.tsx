import { useState } from 'react'
import { Legend, Note, SERIES, Segmented, tint } from '../kit'

// What the agent holds, a list of messages, and what the model reads: one
// text, written out by ornith-1.5:9b's chat template (as `ollama show
// --template` prints it). Shortened where it says …; the answer and the
// file are from the run's first requests.

type From = 'system' | 'user' | 'answer' | 'tool' | 'open'
interface Piece {
  from: From
  text: string
  special?: boolean
}

const WHO: Record<From, { color: string; label: string }> = {
  system: { color: SERIES.other, label: 'Instructions and tool schemas' },
  user: { color: SERIES[1], label: 'The task' },
  answer: { color: SERIES[2], label: "The model's answer" },
  tool: { color: SERIES[3], label: 'A tool result' },
  open: { color: 'var(--c-accent)', label: 'Where the model writes on' }
}

const S = (from: From, text: string): Piece => ({ from, text, special: true })
const T = (from: From, text: string): Piece => ({ from, text })

const FIRST: Piece[] = [
  S('system', '<|im_start|>'),
  T('system', 'system\n# Tools\n\nYou have access to the following functions:\n\n<tools>\n{"type": "function", "function": {"name": "Read", "description": …}}\n…\n</tools>\n…\nYou are CTB Code, a coding agent working inside a desktop app. …'),
  S('system', '<|im_end|>'),
  T('system', '\n'),
  S('user', '<|im_start|>'),
  T('user', 'user\nProvide a daily reward.'),
  S('user', '<|im_end|>'),
  T('user', '\n'),
  S('open', '<|im_start|>'),
  T('open', 'assistant\n<think>\n')
]

const THINKING = 'There is no existing "daily reward" feature in this codebase. …\n'
const SAID = 'Let me understand the reward system and conventions thoroughly before implementing.'
const CALL = '<tool_call>\n<function=Read>\n<parameter=file_path>\npublic/js/shared/stickers.js\n</parameter>\n</function>\n</tool_call>'

const ANSWER: Piece[] = [T('answer', THINKING), T('answer', '</think>\n\n'), T('answer', `${SAID}\n`), T('answer', CALL), S('answer', '<|im_end|>')]

/** The next request: the answer as CTB Code sends it back, without its thinking, then the result. */
const NEXT: Piece[] = [
  ...FIRST.slice(0, 8),
  S('answer', '<|im_start|>'),
  T('answer', `assistant\n<think>\n\n</think>\n\n${SAID}\n\n${CALL}`),
  S('answer', '<|im_end|>'),
  T('answer', '\n'),
  S('tool', '<|im_start|>'),
  T('tool', 'user\n<tool_response>\n     1\t// The stickers you earn for what you do, and the things the game counts\n     2\t// that earn them. …\n</tool_response>'),
  S('tool', '<|im_end|>'),
  T('tool', '\n'),
  S('open', '<|im_start|>'),
  T('open', 'assistant\n<think>\n')
]

const STAGES = {
  first: { label: '1 · The first request', pieces: FIRST },
  answer: { label: '2 · The answer', pieces: [...FIRST, ...ANSWER] },
  next: { label: '3 · The next request', pieces: NEXT }
} as const

const MESSAGES: Record<keyof typeof STAGES, Array<{ from: From; role: string; body: string }>> = {
  first: [
    { from: 'system', role: 'system', body: 'CTB Code’s instructions, and 7 tool schemas' },
    { from: 'user', role: 'user', body: 'Provide a daily reward.' }
  ],
  answer: [
    { from: 'system', role: 'system', body: 'CTB Code’s instructions, and 7 tool schemas' },
    { from: 'user', role: 'user', body: 'Provide a daily reward.' },
    { from: 'answer', role: 'assistant', body: 'thinking, a sentence, a call to Read' }
  ],
  next: [
    { from: 'system', role: 'system', body: 'CTB Code’s instructions, and 7 tool schemas' },
    { from: 'user', role: 'user', body: 'Provide a daily reward.' },
    { from: 'answer', role: 'assistant', body: 'a sentence, a call to Read (no thinking)' },
    { from: 'tool', role: 'tool', body: 'public/js/shared/stickers.js, lines 1–…' }
  ]
}

export default function ChatTemplate() {
  const [stage, setStage] = useState<keyof typeof STAGES>('first')
  const [hover, setHover] = useState<From | null>(null)
  const pieces = STAGES[stage].pieces
  const dim = (from: From) => hover != null && hover !== from && !(hover === 'open' && from === 'open')
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label="Stage"
        options={(Object.keys(STAGES) as Array<keyof typeof STAGES>).map((key) => ({ value: key, label: STAGES[key].label }))}
        value={stage}
        onChange={setStage}
      />
      <div className="grid gap-3 md:grid-cols-[13rem_1fr]">
        <div className="flex flex-col gap-1.5">
          <div className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">The agent holds</div>
          {MESSAGES[stage].map((m) => (
            <div
              key={m.role + m.body}
              onMouseEnter={() => setHover(m.from)}
              onMouseLeave={() => setHover(null)}
              className="rounded-lg border px-2.5 py-1.5 text-[12px]"
              style={{ borderColor: WHO[m.from].color, background: hover === m.from ? tint(WHO[m.from].color, 18) : undefined }}
            >
              <div className="font-mono text-[11px] text-muted">{`{ role: "${m.role}" }`}</div>
              <div className="text-ink">{m.body}</div>
            </div>
          ))}
        </div>
        <div className="min-w-0">
          <div className="mb-1.5 text-[11.5px] font-semibold tracking-wide text-muted uppercase">The model reads</div>
          <pre className="m-0 max-h-80 overflow-auto rounded-lg border border-line bg-subtle p-2.5 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap">
            {pieces.map((piece, i) => (
              <span
                key={i}
                onMouseEnter={() => setHover(piece.from)}
                onMouseLeave={() => setHover(null)}
                className={piece.special ? 'rounded-[3px] font-semibold' : undefined}
                style={{
                  color: 'var(--c-text)',
                  background: tint(WHO[piece.from].color, piece.special ? 34 : 14),
                  opacity: dim(piece.from) ? 0.35 : 1,
                  outline: piece.special ? `1px dashed ${WHO[piece.from].color}` : undefined
                }}
              >
                {piece.text}
              </span>
            ))}
            {stage !== 'answer' && <span className="animate-pulse text-[var(--c-accent)]">▍</span>}
          </pre>
        </div>
      </div>
      <Legend items={(Object.keys(WHO) as From[]).map((from) => ({ color: WHO[from].color, label: WHO[from].label }))} />
      <Note>
        Bold pieces in dashed boxes are special tokens, one token each. Hover a message or a piece of text to see which is which. In stage 3 the
        answer comes back with an empty <code>&lt;think&gt;</code>: CTB Code does not send a local model its thinking again, so the template
        writes none.
      </Note>
    </div>
  )
}
