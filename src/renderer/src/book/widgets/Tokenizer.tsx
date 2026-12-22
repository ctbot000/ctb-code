import { useEffect, useMemo, useState } from 'react'
import { CHARS_PER_TOKEN } from '@shared/loop-limits'
import { Controls, Note, SERIES, Segmented, showToken, Stat, Stats, tint } from '../kit'

// Type anything and watch it come apart into tokens. ornith's vocabulary
// ships in its model file with no license to copy it, so the page counts
// with two published ones, OpenAI's o200k_base and cl100k_base (through the
// gpt-tokenizer package); for the chapter's own examples it also shows
// ornith's count, as Ollama gave it.

type Encoding = 'o200k_base' | 'cl100k_base'
interface Coder {
  encode: (text: string) => number[]
  decode: (tokens: number[]) => string
}

const LOAD: Record<Encoding, () => Promise<Coder>> = {
  o200k_base: () => import('gpt-tokenizer/encoding/o200k_base'),
  cl100k_base: () => import('gpt-tokenizer/encoding/cl100k_base')
}

/** The chapter's examples, with ornith-1.5:9b's counts from Ollama. */
const EXAMPLES = [
  { label: 'Prose', text: 'The cat sat on the mat.', ornith: 7 },
  { label: 'Korean', text: '고양이가 매트 위에 앉았다.', ornith: 8 },
  { label: 'A folder', text: 'node_modules', ornith: 2 },
  { label: 'A command', text: 'npm ci --no-audit --no-fund', ornith: 10 },
  { label: 'An emoji', text: '🎁', ornith: 3 },
  { label: 'strawberry', text: 'strawberry', ornith: 3 },
  { label: '·strawberry', text: ' strawberry', ornith: 1 }
] as const

const TINTS = [SERIES[1], SERIES[2], SERIES[3]]

/** Tokens grouped so each group decodes to whole characters: an emoji's bytes can span three tokens. */
function groupsOf(coder: Coder, tokens: number[]): Array<{ ids: number[]; text: string }> {
  const groups: Array<{ ids: number[]; text: string }> = []
  let pending: number[] = []
  for (const id of tokens) {
    pending.push(id)
    const text = coder.decode(pending)
    if (!text.includes('�') || pending.length >= 4) {
      groups.push({ ids: pending, text })
      pending = []
    }
  }
  if (pending.length) groups.push({ ids: pending, text: coder.decode(pending) })
  return groups
}

export default function Tokenizer() {
  const [text, setText] = useState<string>(EXAMPLES[3].text)
  const [encoding, setEncoding] = useState<Encoding>('o200k_base')
  const [coder, setCoder] = useState<{ encoding: Encoding; coder: Coder } | null>(null)

  useEffect(() => {
    let live = true
    void LOAD[encoding]().then((coder) => live && setCoder({ encoding, coder }))
    return () => {
      live = false
    }
  }, [encoding])

  const ready = coder?.encoding === encoding ? coder.coder : null
  const tokens = useMemo(() => (ready ? ready.encode(text) : []), [ready, text])
  const groups = useMemo(() => (ready ? groupsOf(ready, tokens) : []), [ready, tokens])
  const characters = [...text].length
  const example = EXAMPLES.find((e) => e.text === text)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {EXAMPLES.map((e) => (
          <button
            key={e.label}
            type="button"
            onClick={() => setText(e.text)}
            className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-ink aria-pressed:border-[var(--c-accent)] aria-pressed:text-ink"
            aria-pressed={text === e.text}
          >
            {e.label}
          </button>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={3}
        spellCheck={false}
        aria-label="Text to cut into tokens"
        className="w-full resize-y rounded-lg border border-line bg-panel p-2.5 font-mono text-[12.5px] text-ink outline-none focus:border-[var(--c-accent)]"
      />
      <Controls>
        <Segmented
          label="Vocabulary"
          options={[
            { value: 'o200k_base', label: 'o200k_base' },
            { value: 'cl100k_base', label: 'cl100k_base' }
          ]}
          value={encoding}
          onChange={setEncoding}
        />
      </Controls>
      <div className="min-h-12 rounded-lg border border-line bg-subtle p-2.5 font-mono text-[12.5px] leading-[2]">
        {!ready && <span className="text-faint">Loading the vocabulary…</span>}
        {ready &&
          groups.map((group, i) => (
            <span
              key={i}
              className="mr-[2px] rounded-[4px] px-[3px] py-[2px] whitespace-pre-wrap text-ink"
              style={{ background: tint(TINTS[i % 3]!, 20), boxShadow: `inset 0 -2px 0 ${TINTS[i % 3]}` }}
              title={group.ids.length > 1 ? `${group.ids.length} tokens (${group.ids.join(', ')}): one character, split across its bytes` : `token ${group.ids[0]}`}
            >
              {showToken(group.text)}
              {group.ids.length > 1 && <sup className="ml-0.5 text-[9.5px] text-muted">×{group.ids.length}</sup>}
            </span>
          ))}
      </div>
      <Stats>
        <Stat label={`Tokens, ${encoding}`} value={ready ? tokens.length : '…'} />
        <Stat label="Characters" value={characters} />
        <Stat label="Characters a token" value={ready && tokens.length ? (characters / tokens.length).toFixed(1) : '–'} />
        <Stat label="CTB Code’s guess" value={Math.ceil(text.length / CHARS_PER_TOKEN)} hint={`${CHARS_PER_TOKEN} characters a token`} />
        {example && <Stat label="ornith-1.5:9b" value={example.ornith} hint="counted by Ollama" />}
      </Stats>
      <Note>
        Each colored piece is one token; hover one for its number in the vocabulary. A piece marked ×3 is one character whose bytes took three
        tokens. These are OpenAI&apos;s vocabularies: ornith&apos;s is not published with a license to copy it, so its counts appear only for the
        chapter&apos;s examples.
      </Note>
    </div>
  )
}
