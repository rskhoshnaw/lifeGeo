import { useState } from 'react'
import { iraqToday } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'

export interface Dates { from: string; to: string }
/** The whole time a report of the books is about, from the first day of this year at first. */
export const thisYear = (): Dates => ({ from: `${iraqToday().slice(0, 4)}-01-01`, to: iraqToday() })

/** From and to; `onChange` gets only a time that can be asked for: both days, in their order. */
export function BookDates({ value, onChange }: { value: Dates; onChange: (value: Dates) => void }) {
  const [typed, setTyped] = useState(value)
  const change = (next: Dates) => { setTyped(next); if (next.from && next.to && next.from <= next.to) onChange(next) }
  const wrong = typed.from !== '' && typed.to !== '' && typed.from > typed.to
  return (
    <>
      <Field><input type="date" aria-label={t('web.acc.from')} value={typed.from} onChange={(e) => change({ ...typed, from: e.target.value })} /></Field>
      <Field problem={wrong ? t('web.audit.dateOrder') : null}><input type="date" aria-label={t('web.acc.to')} value={typed.to} onChange={(e) => change({ ...typed, to: e.target.value })} /></Field>
    </>
  )
}
