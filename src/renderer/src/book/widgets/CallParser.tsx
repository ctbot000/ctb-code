import { useMemo, useState } from 'react'
import { recoverTextToolCalls } from '../../../../main/providers/text-tool-calls'
import { parseXmlCalls } from '../logic/xml-calls'
import { Note, SERIES, tint } from '../kit'

// Text in, calls out. The first parser reads ornith's own format, as a
// server would; the second is CTB Code's own fallback
// (recoverTextToolCalls, src/main/providers/text-tool-calls.ts), which looks
// for a call written as JSON in an answer that had none, for a tool the
// request offered.

const TOOLS = new Set(['Read', 'Grep', 'Glob', 'Bash', 'Edit', 'Write', 'OpenPage', 'TodoWrite'])

const EXAMPLES = [
  {
    label: "ornith's call",
    text: 'Let me understand the reward system and conventions thoroughly before implementing.\n<tool_call>\n<function=Read>\n<parameter=file_path>\npublic/js/shared/stickers.js\n</parameter>\n</function>\n</tool_call>'
  },
  {
    label: 'Two calls',
    text: '<tool_call>\n<function=Read>\n<parameter=file_path>\npublic/js/profile.js\n</parameter>\n<parameter=limit>\n120\n</parameter>\n</function>\n</tool_call>\n<tool_call>\n<function=Grep>\n<parameter=pattern>\ndaily|streak\n</parameter>\n</function>\n</tool_call>'
  },
  { label: 'A tag left open', text: 'I will read it now.\n<tool_call>\n<function=Read>\n<parameter=file_path>\npublic/js/profile.js\n</parameter>' },
  { label: 'JSON instead', text: 'I will look at the file first.\n{"name": "Read", "arguments": {"file_path": "public/js/profile.js"}}' },
  { label: 'JSON, no such tool', text: 'Here is the config I suggest: {"name": "Deploy", "arguments": {"target": "prod"}}' },
  { label: 'Broken JSON', text: '{"name": "Bash", "arguments": {"command": "npm test"' }
] as const

export default function CallParser() {
  const [text, setText] = useState<string>(EXAMPLES[0].text)
  const xml = useMemo(() => parseXmlCalls(text), [text])
  const recovered = useMemo(() => (xml.calls.length ? null : recoverTextToolCalls(text, TOOLS)), [text, xml.calls.length])
  const calls = xml.calls.length ? xml.calls.map((c) => ({ name: c.name, input: c.arguments })) : (recovered?.calls ?? [])
  const verdict = xml.calls.length
    ? `The server finds ${xml.calls.length === 1 ? 'a call' : `${xml.calls.length} calls`} in ornith's format.`
    : recovered?.calls.length
      ? 'The server finds no call, so the answer arrives as text. CTB Code finds a call written as JSON in it, for a tool it offered, and recovers it.'
      : 'No call. The answer arrives as plain text, and an agent loop would take it as the model being done.'
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {EXAMPLES.map((e) => (
          <button
            key={e.label}
            type="button"
            onClick={() => setText(e.text)}
            aria-pressed={text === e.text}
            className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink aria-pressed:border-[var(--c-accent)] aria-pressed:text-ink"
          >
            {e.label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">What the model wrote</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={10}
            spellCheck={false}
            aria-label="The model's answer"
            className="w-full flex-1 resize-y rounded-lg border border-line bg-panel p-2.5 font-mono text-[12px] text-ink outline-none focus:border-[var(--c-accent)]"
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[11.5px] font-semibold tracking-wide text-muted uppercase">What the harness gets</span>
          <div className="flex flex-1 flex-col gap-2 rounded-lg border border-line bg-subtle p-2.5 text-[12px]">
            <div className="text-ink">{verdict}</div>
            {calls.map((call, i) => (
              <pre
                key={i}
                className="m-0 overflow-x-auto rounded-md p-2 font-mono text-[11.5px] whitespace-pre-wrap text-ink"
                style={{ background: tint(SERIES[3], 16), boxShadow: `inset 3px 0 0 ${SERIES[3]}` }}
              >
                {JSON.stringify({ function: { name: call.name, arguments: call.input } }, null, 1)}
              </pre>
            ))}
            {xml.problems.map((p) => (
              <div key={p} className="text-bad">
                {p}
              </div>
            ))}
            {(xml.calls.length ? xml.text : (recovered?.remainingText ?? text)).trim() && (
              <div>
                <div className="text-[11px] text-muted">Shown as the answer’s text:</div>
                <div className="whitespace-pre-wrap text-ink">{(xml.calls.length ? xml.text : (recovered?.remainingText ?? text)).trim()}</div>
              </div>
            )}
          </div>
        </div>
      </div>
      <Note>
        Edit the text to see what each parser makes of it. The offered tools are CTB Code&apos;s eight: Read, Grep, Glob, Bash, Edit, Write,
        OpenPage and TodoWrite. JSON that names another tool is left alone, and JSON that does not parse is refused rather than guessed at.
      </Note>
    </div>
  )
}
