import { useState, type FocusEvent, type FormEvent } from 'react'
import { t } from '../i18n.ts'

type Input = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
const isInput = (el: EventTarget): el is Input => el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement

/** What is wrong with a field by its own rules (required, type, minLength, pattern, min, max), in the language of the panel; null when nothing is. */
export function fieldProblem(el: Input): string | null {
  const v = el.validity
  if (v.valid || el.disabled) return null
  if (v.valueMissing) return t('web.field.required')
  if (v.typeMismatch && el.type === 'email') return t('web.field.email')
  if (v.tooShort) return t('web.field.tooShort', { min: (el as HTMLInputElement).minLength })
  return t('web.field.invalid')
}

/** Shows the browser's own check of a field under it instead of in the browser's bubble: after leaving the field, and when the form is sent.
 *  Going from the field to a button shows nothing yet, so "Close" does not move away under the pointer. */
export function useOwnCheck() {
  const [own, setOwn] = useState<string | null>(null)
  const check = (e: FormEvent) => isInput(e.target) && setOwn(fieldProblem(e.target))
  return {
    own,
    handlers: {
      onBlur: (e: FocusEvent) => { if (!(e.relatedTarget instanceof HTMLButtonElement)) check(e) },
      onChange: (e: FormEvent) => { if (own) check(e) },
      onInvalidCapture: (e: FormEvent) => {
        if (!isInput(e.target)) return
        e.preventDefault()
        check(e)
        if (e.target.form?.querySelector('input:invalid, select:invalid, textarea:invalid') === e.target) e.target.focus()   // without its bubble the browser does not go to the first wrong field
      },
    },
  }
}
