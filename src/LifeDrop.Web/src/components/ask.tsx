import { useId, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { t, type TextKey } from '../i18n.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'

// The panel's own question windows instead of the browser's prompt and confirm (plan step 5.144). They are called like a function and give the answer back, so a page keeps
// no state for them. A reason that the audit needs cannot be left empty: the button stays off and the window says why.
interface Question {
  text: string
  kind: 'sure' | 'reason' | 'note' | 'value' | 'date'
  value?: string
  optional?: boolean
  danger?: boolean
  check?: (value: string) => string | null
}

function Asked({ q, onDone }: { q: Question; onDone: (answer: string | null) => void }) {
  const [value, setValue] = useState(q.value ?? '')
  const [wrong, setWrong] = useState<string | null>(null)
  const needed = useId()
  const missing = q.kind !== 'sure' && !q.optional && !value.trim()
  const label = t(`web.ask.${q.kind === 'sure' ? 'title' : q.kind}` as TextKey)

  function submit(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    const problem = q.check?.(value) ?? null
    setWrong(problem)
    if (!missing && !problem) onDone(value)
  }

  return (
    <FormModal title={q.kind === 'sure' ? t('web.ask.title') : q.text} onClose={() => onDone(null)}>
      <form onSubmit={submit} className="space-y-4">
        {q.kind === 'sure' && <p className="whitespace-pre-line">{q.text}</p>}
        {(q.kind === 'reason' || q.kind === 'note') && <Field wide><textarea autoFocus aria-label={label} aria-describedby={missing ? needed : undefined} rows={3} maxLength={300} value={value} onChange={(e) => setValue(e.target.value)} /></Field>}
        {(q.kind === 'value' || q.kind === 'date') && <Field wide><input autoFocus aria-label={label} aria-describedby={missing ? needed : undefined} type={q.kind === 'date' ? 'date' : 'text'} aria-invalid={wrong !== null} value={value} onChange={(e) => setValue(e.target.value)} /></Field>}
        {wrong && <p role="alert" className="text-sm text-red-700">{wrong}</p>}
        {missing && <p id={needed} className="text-sm text-slate-600">{t(q.kind === 'reason' ? 'web.ask.reasonNeeded' : 'web.ask.needed')}</p>}
        <div className="flex justify-end gap-2 text-sm">
          <button type="button" className="border px-4 py-2" onClick={() => onDone(null)}>{t('web.ask.cancel')}</button>
          <button type="submit" autoFocus={q.kind === 'sure'} className={`px-4 py-2 text-white ${q.danger ? 'bg-red-700' : 'bg-brand-700'}`} disabled={missing}>{t('web.ask.ok')}</button>
        </div>
      </form>
    </FormModal>
  )
}

function show(q: Question): Promise<string | null> {
  const back = document.activeElement
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  return new Promise((resolve) => {
    root.render(<Asked q={q} onDone={(answer) => {
      resolve(answer)
      setTimeout(() => {   // not while React is still handling the click
        root.unmount()
        host.remove()
        if (back instanceof HTMLElement && back.isConnected) back.focus()
      })
    }} />)
  })
}

/** "Are you sure?" */
export const askSure = async (text: string, danger = true): Promise<boolean> => (await show({ text, kind: 'sure', danger })) !== null

/** A reason that must be given; null when the user goes back. */
export const askReason = async (text: string, danger = true): Promise<string | null> => (await show({ text, kind: 'reason', danger }))?.trim() || null

/** A note that may stay empty; null when the user goes back. */
export const askNote = async (text: string): Promise<string | null> => (await show({ text, kind: 'note', optional: true }))?.trim() ?? null

/** One value; `check` gives the text of what is wrong with it, and the window then stays open. */
export const askValue = async (text: string, value = '', { optional = false, check }: { optional?: boolean; check?: (value: string) => string | null } = {}): Promise<string | null> => (await show({ text, kind: 'value', value, optional, check }))?.trim() ?? null
/** One day (YYYY-MM-DD). */
export const askDay = async (text: string): Promise<string | null> => show({ text, kind: 'date' })
