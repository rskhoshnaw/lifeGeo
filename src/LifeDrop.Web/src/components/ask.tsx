import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { CircleAlert, TriangleAlert } from 'lucide-react'
import { t } from '../i18n.ts'
import { Modal } from './Modal.tsx'

// The panel's own confirmation window (plan step 5.144, design guide 4.24) in place of window.confirm and window.prompt: the browser's boxes cannot say why a reason is
// needed, look foreign in a right-to-left page and can be switched off by the user. It is a function, so a page only awaits the answer.

export interface AskField {
  label: string
  initial?: string
  /** An empty answer is not accepted; the message stands under the field. */
  required?: boolean
  type?: 'text' | 'date'
  multiline?: boolean
  maxLength?: number
  /** A message when the value cannot be used. */
  check?: (value: string) => string | null
}
interface AskOptions {
  title: string
  text?: ReactNode
  fields?: AskField[]
  confirm: string
  danger?: boolean
}

let dismiss: (() => void) | null = null
/** Closes an open question without an answer (the session ended). */
export const dismissAsk = () => dismiss?.()

/** Asks and gives the trimmed values of the fields, or null when the person went back. */
export function ask(options: AskOptions): Promise<string[] | null> {
  dismiss?.()
  return new Promise((resolve) => {
    const before = document.activeElement
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    const done = (values: string[] | null) => {
      if (dismiss !== close) return
      dismiss = null
      root.unmount()
      host.remove()
      if (before instanceof HTMLElement && before.isConnected) before.focus()
      resolve(values)
    }
    const close = () => done(null)
    dismiss = close
    root.render(<AskWindow options={options} onDone={done} />)
  })
}

export const confirmAction = async (options: Omit<AskOptions, 'fields'>) => (await ask(options)) !== null

/** Asks for a reason, which must be written unless it is optional. `title` says what happens, `question` stands above the box. */
export async function askReason(title: string, question: string, options: { optional?: boolean; danger?: boolean; confirm?: string } = {}): Promise<string | null> {
  const values = await ask({
    title, confirm: options.confirm ?? title, danger: options.danger ?? true,
    fields: [{ label: question, required: !options.optional, multiline: true, maxLength: 500 }],
  })
  return values ? values[0]! : null
}

function AskWindow({ options, onDone }: { options: AskOptions; onDone: (values: string[] | null) => void }) {
  const fields = options.fields ?? []
  const id = useId()
  const [values, setValues] = useState(() => fields.map((f) => f.initial ?? ''))
  const [tried, setTried] = useState(false)
  const problems = fields.map((f, i) => {
    const value = values[i]!.trim()
    if (value === '') return f.required ? t('web.ask.required') : null
    return f.check?.(value) ?? null
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setTried(true)
    const wrong = problems.findIndex((p) => p !== null)
    if (wrong >= 0) document.getElementById(`${id}-${wrong}`)?.focus()
    else onDone(values.map((v) => v.trim()))
  }

  return (
    <Modal label={options.title} form onClose={() => onDone(null)}>
      <form data-ask="" noValidate className="space-y-4 p-5" onSubmit={submit}>
        <div className="flex items-start gap-3">
          {options.danger && <span className="grid size-10 shrink-0 place-items-center rounded-full bg-red-100 text-red-700"><TriangleAlert className="size-5" aria-hidden="true" /></span>}
          <div className="min-w-0 space-y-1.5">
            <h2 className="text-lg font-semibold">{options.title}</h2>
            {options.text && <div className="max-h-[40vh] overflow-y-auto text-sm text-slate-700">{options.text}</div>}
          </div>
        </div>
        {fields.map((f, i) => {
          const problem = tried ? problems[i] : null
          const props = {
            id: `${id}-${i}`, autoFocus: i === 0, value: values[i], maxLength: f.maxLength, required: f.required, className: 'w-full',
            'aria-invalid': !!problem, 'aria-describedby': problem ? `${id}-${i}-problem` : undefined,
            onChange: (e: { target: { value: string } }) => setValues(values.map((v, j) => (j === i ? e.target.value : v))),
          }
          return (
            <div key={i} className="space-y-1.5 text-sm">
              <label htmlFor={props.id} className="block font-medium text-slate-700">{f.label}</label>
              {f.multiline ? <textarea rows={3} {...props} /> : <input type={f.type ?? 'text'} {...props} />}
              {problem && <p id={`${id}-${i}-problem`} role="alert" className="flex items-center gap-1.5 text-red-700"><CircleAlert className="size-4 shrink-0" aria-hidden="true" />{problem}</p>}
            </div>
          )
        })}
        <div className="flex flex-wrap justify-end gap-2 border-t pt-4 text-sm">
          <button type="button" className="tool-button" onClick={() => onDone(null)}>{t('web.ask.back')}</button>
          <button type="submit" autoFocus={fields.length === 0 && !options.danger} className={`tool-button ${options.danger ? 'danger-button' : 'bg-brand-700'}`}>{options.confirm}</button>
        </div>
      </form>
    </Modal>
  )
}
