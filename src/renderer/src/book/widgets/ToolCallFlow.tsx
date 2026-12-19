import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Note, SERIES, tint } from '../kit'

// One tool call from the run, from offer to result: the schema in every
// request, the text ornith wrote, the JSON Ollama made of it, what CTB Code
// did with it, and the result as the model read it next.

const STEPS = [
  {
    title: 'Offered',
    who: 'CTB Code',
    color: SERIES.other,
    say: 'Every request carries the schemas of the seven tools. This is Read’s, as the run sent it.',
    text: `{
 "type": "function",
 "function": {
  "name": "Read",
  "description": "Read a text file from the working directory. Returns its lines numbered like \`cat -n\`. …",
  "parameters": {
   "type": "object",
   "properties": {
    "file_path": { "type": "string", "description": "Path of the file to read, …" },
    "offset": { "type": "integer", "description": "Line number to start from (1-based). …" },
    "limit": { "type": "integer", "description": "How many lines to read (default 2000)." }
   },
   "required": ["file_path"]
  }
 }
}`
  },
  {
    title: 'Written',
    who: 'the model',
    color: SERIES[2],
    say: 'The model writes the call as text, in the format its template taught it, after a sentence for the user.',
    text: `Let me understand the reward system and conventions thoroughly before implementing.
<tool_call>
<function=Read>
<parameter=file_path>
public/js/shared/stickers.js
</parameter>
</function>
</tool_call>`
  },
  {
    title: 'Parsed',
    who: 'Ollama',
    color: SERIES[1],
    say: 'The server finds the call in the text and sends it on as data. Nothing has happened yet: this is a request.',
    text: `{ "function": { "name": "Read", "arguments": { "file_path": "public/js/shared/stickers.js" } } }`
  },
  {
    title: 'Carried out',
    who: 'CTB Code',
    color: SERIES.other,
    say: 'The harness checks the input against the schema, asks whether it is allowed, and runs it. In the run, every call was allowed without asking: the lanes ran in bypass mode.',
    text: `Read  public/js/shared/stickers.js
  input      matches the schema
  permission allowed (bypass mode)
  ran in     3 ms`
  },
  {
    title: 'Returned',
    who: 'CTB Code',
    color: SERIES[3],
    say: 'The result goes back at the end of the conversation, and the model reads it at the start of its next request.',
    text: `<|im_start|>user
<tool_response>
     1	// The stickers you earn for what you do, and the things the game counts
     2	// that earn them. Shared, so the keeper can tell real stickers from made-up
     3	// ones when it ranks players (see ranking.js).
     4	import { FISH_KINDS } from './fishing.js';
     …
</tool_response><|im_end|>`
  }
] as const

export default function ToolCallFlow() {
  const [at, setAt] = useState(0)
  const step = STEPS[at]!
  return (
    <div className="flex flex-col gap-3">
      <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setAt(i)}
              aria-current={i === at ? 'step' : undefined}
              className="rounded-lg border px-2.5 py-1 text-left"
              style={{ borderColor: i === at ? s.color : 'var(--c-border)', background: i === at ? tint(s.color, 18) : undefined }}
            >
              <div className="text-[12.5px] font-medium text-ink">
                {i + 1}. {s.title}
              </div>
              <div className="text-[11px] text-muted">by {s.who}</div>
            </button>
            {i < STEPS.length - 1 && <ChevronRight size={14} className="text-faint" />}
          </li>
        ))}
      </ol>
      <div className="text-[13px] text-ink">{step.say}</div>
      <pre
        className="m-0 max-h-72 overflow-auto rounded-lg p-2.5 font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap text-ink"
        style={{ background: tint(step.color, 12), boxShadow: `inset 3px 0 0 ${step.color}` }}
      >
        {step.text}
      </pre>
      <Note>Click a step, or read them in order: only the first and the last two are CTB Code&apos;s; the model only ever writes text.</Note>
    </div>
  )
}
