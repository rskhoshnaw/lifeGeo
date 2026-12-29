import type { ReactNode } from 'react'
import { iraqToday, type ReverseInput } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge } from './Badge.tsx'
import { LoadMore } from './PageHead.tsx'
import type { usePages } from './usePages.ts'

export const ltr = (text: string) => `\u2066${text}\u2069`

/** The number of a document with its day below; the number opens it. */
export function DocNumber({ number, date, onOpen }: { number: string; date: string; onOpen?: () => void }) {
  const name = <bdi dir="ltr">{number}</bdi>
  return (
    <>
      {onOpen ? <button className="font-semibold whitespace-nowrap text-brand-800 underline" onClick={onOpen}>{name}</button> : <span className="font-semibold whitespace-nowrap">{name}</span>}
      <span className="block whitespace-nowrap text-slate-600"><bdi dir="ltr">{date}</bdi></span>
    </>
  )
}

/** Says that a document was taken back, or is what takes another one back. */
export function BackBadge({ of }: { of: { reversesId: string | null; reversedById: string | null } }) {
  if (!of.reversesId && !of.reversedById) return null
  return <Badge tone={of.reversedById ? 'warn' : 'info'}>{t(of.reversedById ? 'web.buy.takenBack' : 'web.buy.isBack')}</Badge>
}

export function MoreRows({ list }: { list: Pick<ReturnType<typeof usePages>, 'rows' | 'more' | 'busy' | 'error' | 'next'> }) {
  return (
    <>
      {list.error && <p role="alert" className="text-sm text-red-700">{list.error}</p>}
      {list.more && <LoadMore count={list.rows.length} busy={list.busy} onClick={() => void list.next()} />}
    </>
  )
}

/** Asks for the day and the reason of a reversal. Null when the person went back. */
export async function askReverse(of: { number: string; date: string }, text: ReactNode = t('web.buy.reverseText')): Promise<ReverseInput | null> {
  const today = iraqToday()
  const values = await ask({
    title: t('web.buy.reverseOf', { number: ltr(of.number) }), text, confirm: t('web.gl.reverse'), danger: true,
    fields: [
      { label: t('web.gl.reverseDate'), type: 'date', required: true, initial: today, check: (day) => (day < of.date || day > today ? t('web.gl.reverseEarly') : null) },
      { label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 },
    ],
  })
  return values && { id: crypto.randomUUID(), date: values[0]!, reason: values[1]! }
}
