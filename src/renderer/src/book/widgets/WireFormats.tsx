import { useEffect, useMemo, useRef, useState } from 'react'
import { WIRE } from '../data'
import { jsonLines, shows } from '../logic/json-lines'
import { FORMATS, PARTS, PLACES, type Format, type Part } from '../logic/wire'
import { Controls, Note, Segmented, SERIES, tint } from '../kit'

// One exchange, as the loop keeps it and as each adapter sends it. A part
// that is picked stays lit from one format to the next.

const TITLES: Record<Format, string> = { neutral: 'The loop’s own', anthropic: 'Anthropic', openai: 'OpenAI, for GLM', ollama: 'Ollama' }
const LABELS: Record<Part, string> = {
  instructions: 'Instructions',
  tools: 'Tools',
  task: 'Your message',
  thinking: 'Thinking',
  call: 'The call',
  result: 'Its result',
  settings: 'Settings'
}
const LIT = SERIES[1]

export default function WireFormats() {
  const [format, setFormat] = useState<Format>('neutral')
  const [part, setPart] = useState<Part>('call')
  const { endpoint, body } = WIRE[format]
  const lines = useMemo(() => jsonLines(body, 104), [body])
  const place = PLACES[format][part]
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const first = box.current?.querySelector<HTMLElement>('[data-lit]')
    if (first) box.current!.scrollTop = first.offsetTop - 60
  }, [format, part])
  return (
    <div className="flex flex-col gap-3">
      <Controls>
        <Segmented label="Format" options={FORMATS.map((value) => ({ value, label: TITLES[value] }))} value={format} onChange={setFormat} />
      </Controls>
      <div role="radiogroup" aria-label="Part to light up" className="flex flex-wrap gap-1.5">
        {PARTS.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={value === part}
            onClick={() => setPart(value)}
            className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink aria-checked:border-[var(--c-accent)] aria-checked:text-ink"
          >
            {LABELS[value]}
          </button>
        ))}
      </div>
      <div className="min-h-10 text-[13px] text-ink" aria-live="polite">
        <span className="font-medium">{LABELS[part]}:</span> {place.says}
      </div>
      <div ref={box} className="relative max-h-[30rem] overflow-auto rounded-lg border border-line bg-subtle py-2 font-mono text-[11.5px] leading-[1.65]" tabIndex={0} aria-label="The request in this format">
        <div className="px-3 pb-1 text-muted">{endpoint}</div>
        {lines.map((line, i) => {
          const lit = place.paths.some((path) => shows(line, path))
          return (
            <div key={i} data-lit={lit || undefined} className="px-3 whitespace-pre-wrap text-ink" style={lit ? { background: tint(LIT, 16), boxShadow: `inset 3px 0 0 ${LIT}` } : undefined}>
              <span className="block break-words" style={{ paddingLeft: `${line.depth * 1.2 + 1.2}em`, textIndent: '-1.2em' }}>
                {line.text}
              </span>
            </div>
          )
        })}
      </div>
      <Note>
        Made by CTB Code&apos;s own adapters from one conversation: you ask, the model thinks and calls Read, and the file comes back. The instructions and the tool are shortened here, and the rest is as a lane
        sends it with the profile that comes with the app.
      </Note>
    </div>
  )
}
