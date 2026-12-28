import { cloneElement, type ReactElement } from 'react'
import type { BalanceItem, Customer } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { Badge, type Tone } from './Badge.tsx'
import { useOwnCheck } from './fieldCheck.ts'
import { approvalText, initials, money } from './customerText.ts'

const approvalTone: Record<string, Tone> = { approved: 'good', pending: 'warn', rejected: 'bad' }
export function ApprovalBadge({ status }: { status: string }) {
  return <Badge tone={approvalTone[status] ?? 'neutral'}>{approvalText(status)}</Badge>
}

export function PriorityBadge({ priority }: { priority: Customer['priority'] }) {
  return <Badge tone={priority === 'high' ? 'warn' : 'neutral'}>{t(`web.priority.${priority}` as TextKey)}</Badge>
}

/** The first letters of a name in a circle; decoration only, the name always stands beside it. */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full bg-brand-50 font-semibold text-brand-800 ${large ? 'size-14 text-lg' : 'size-9 text-xs'}`}>{initials(name)}</span>
}

/** What the customer owes (red) or has in credit (green), one line per currency; the word carries the meaning, not only the colour. */
export function BalanceLines({ items }: { items: BalanceItem[] }) {
  if (items.length === 0) return <span className="text-xl font-bold">{t('web.c360.balanceClear')}</span>
  return (
    <>
      {items.map((b) => (
        <span key={b.currency} className="flex flex-wrap items-baseline gap-x-2">
          <bdi className={`text-xl font-bold ${b.balance > 0 ? 'text-red-700' : b.balance < 0 ? 'text-green-700' : ''}`}>{money(Math.abs(b.balance))} <span className="text-sm font-medium">{b.currency}</span></bdi>
          <span className="text-xs text-slate-600">{t(b.balance > 0 ? 'web.c360.owes' : b.balance < 0 ? 'web.c360.inCredit' : 'web.c360.balanceClear')}</span>
        </span>
      ))}
    </>
  )
}

/** A label above its field, tied together for a screen reader; what is wrong with the field stands under it, as in Field.tsx. */
export function Field({ id, label, className = '', children }: { id: string; label: string; className?: string; children: ReactElement<{ 'aria-invalid'?: boolean; 'aria-describedby'?: string }> }) {
  const { own, handlers } = useOwnCheck()
  return (
    <div className={`field-named flex min-w-0 flex-col gap-1 ${className}`} {...handlers}>
      <label htmlFor={id} className="text-xs font-medium text-slate-600">{label}</label>
      {own ? cloneElement(children, { 'aria-invalid': true, 'aria-describedby': `${id}-problem` }) : children}
      {own && <span role="alert" id={`${id}-problem`} className="text-xs text-red-700">{own}</span>}
    </div>
  )
}
