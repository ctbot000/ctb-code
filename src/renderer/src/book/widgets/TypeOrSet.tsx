import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import { isRight, qwenConverter, rightFor, type Name } from '../logic/converter'
import { Button, DataTable, Note } from '../kit'

// The converter that Qwen wrote, run by its own code: two fields that hear
// this page's keys. Beside typing into it, the reader can do what the model's
// script did, which set the value in one go.

const FIELDS = { celsius: { label: 'Celsius', unit: '°C', other: 'fahrenheit' }, fahrenheit: { label: 'Fahrenheit', unit: '°F', other: 'celsius' } } as const

interface Step {
  name: Name
  value: string
  /** What the other field shows. */
  shown: string
  /** Set by the button, in place of keys. */
  inOneGo: boolean
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Keys for a field that somebody comes to anew: the text it holds after each one. */
async function enter(field: HTMLInputElement, texts: string[]) {
  // Its code waits for the field to be left, and a window without the focus never says so by itself.
  field.dispatchEvent(new FocusEvent('blur'))
  field.focus()
  field.value = ''
  for (const text of texts) {
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    if (texts.length > 1) await wait(350)
  }
}

function Converter({ onStep }: { onStep: (step: Step) => void }) {
  const fields = useRef<Partial<Record<Name, HTMLInputElement | null>>>({})
  const running = useRef(false)
  const inOneGo = useRef(false)
  useEffect(() => {
    // Once for each pair of fields: its code listens for as long as they are there.
    if (running.current) return
    running.current = true
    const page = fields.current as Record<Name, HTMLInputElement>
    qwenConverter({ getElementById: (id) => page[id as Name] })
    // Its code was first, so by now it has done what it does.
    for (const name of ['celsius', 'fahrenheit'] as const) {
      page[name].addEventListener('input', () => {
        const { value } = page[name]
        onStep({ name, value, shown: page[FIELDS[name].other].value, inOneGo: inOneGo.current })
      })
    }
  }, [onStep])
  const celsius = () => fields.current.celsius!
  const set = (value: string) => {
    inOneGo.current = true
    void enter(celsius(), [value])
    inOneGo.current = false
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-4">
        {(['celsius', 'fahrenheit'] as const).map((name) => (
          <label key={name} className="flex w-40 flex-col gap-1 text-[12px] text-muted">
            {FIELDS[name].label} ({FIELDS[name].unit})
            <input
              ref={(node) => {
                fields.current[name] = node
              }}
              type="number"
              step="any"
              className="rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[15px] text-ink tabular-nums outline-none focus:border-[var(--c-accent)]"
            />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button primary onClick={() => void enter(celsius(), ['1', '10', '100'])}>
          Type 100 in Celsius, key by key
        </Button>
        <Button onClick={() => set('100')}>Set it to 100, as its script did</Button>
      </div>
    </div>
  )
}

export default function TypeOrSet() {
  const [steps, setSteps] = useState<Step[]>([])
  const add = useRef((step: Step) => setSteps((all) => [...all, step].slice(-6))).current
  const rows = steps.map(({ name, value, shown, inOneGo }) => {
    const { unit, other } = FIELDS[name]
    const right = rightFor(name, value)
    const ok = isRight(shown, right)
    return [
      `${value || '(nothing)'} ${unit}${inOneGo ? ', in one go' : ''}`,
      <span key="shown" className={clsx('font-semibold', ok ? 'text-ok' : 'text-bad')}>
        {ok ? '✓' : '✗'} {shown || '(nothing)'} {FIELDS[other].unit}
      </span>,
      `${right || '(nothing)'} ${FIELDS[other].unit}`
    ]
  })
  return (
    <div className="flex flex-col gap-4">
      <Converter onStep={add} />
      <div className="overflow-x-auto rounded-lg border border-line" aria-live="polite">
        <DataTable columns={['The field holds', 'The other one shows', 'It should show']} rows={rows.length ? rows : [['Type something above.', '', '']]} />
      </div>
      <Note>This is Qwen&apos;s own code, running on this page. Leave a field and come back to it, and it takes one more key.</Note>
    </div>
  )
}
