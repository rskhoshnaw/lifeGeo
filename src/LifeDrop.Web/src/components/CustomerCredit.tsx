import { useCallback, useState, type FormEvent } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { AdminApi, CustomerCredit } from '../api/admin.ts'
import { moneyProblemKey, parseMoney } from '../pages/moneyInput.ts'
import { t } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { money } from './money.ts'
import { ltr } from './purchaseParts.tsx'
import { useAction, useLoad } from './useLoad.ts'

/** The credit of a customer, or null while it loads, without a customer, or when this person may not see it: then nothing is warned. */
export function useCredit(admin: AdminApi, customerId: string | undefined, version = 0) {
  return useLoad(useCallback(async () => { void version; try { return customerId ? await admin.customerCredit(customerId) : null } catch { return null } }, [admin, customerId, version]))
}

/** What to warn of before an order: more than the limit (with `more` added), and late invoices. It stops nothing (owner decision 7). */
export function CreditWarning({ credit, currency, more = 0 }: { credit: CustomerCredit | null | undefined; currency?: string; more?: number }) {
  const lines = (credit?.currencies ?? []).flatMap((c) => {
    const owes = c.balance + c.openOrders + (c.currency === currency ? more : 0)
    return [
      ...(c.limit !== null && owes > c.limit && (!currency || c.currency === currency) ? [t('web.credit.over', { owes: money(owes, c.currency), limit: money(c.limit, c.currency) })] : []),
      ...(c.overdue > 0 ? [t('web.credit.late', { amount: money(c.overdue, c.currency), date: ltr(c.oldestDue ?? '') })] : []),
    ]
  })
  if (lines.length === 0) return null
  return (
    <div role="note" className="flex items-start gap-2.5 rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-800">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><div>{lines.map((l) => <p key={l}>{l}</p>)}</div>
    </div>
  )
}

/** Limit and payment days in the file of a customer, with what is used of them. */
export function CreditTerms({ admin, customerId, credit, mayChange, onChanged }: { admin: AdminApi; customerId: string; credit: CustomerCredit; mayChange: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const limits = credit.currencies.filter((c) => c.limit !== null)
  return (
    <div className="space-y-3 text-sm">
      <CreditWarning credit={credit} />
      <dl className="space-y-1.5">
        {limits.length === 0 && <div className="flex gap-3"><dt className="w-2/5 shrink-0 text-slate-600">{t('web.credit.limit')}</dt><dd>{t('web.credit.none')}</dd></div>}
        {limits.map((c) => (
          <div key={c.currency} className="flex gap-3">
            <dt className="w-2/5 shrink-0 text-slate-600">{t('web.credit.limit')} · {c.currency}</dt>
            <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"><strong>{money(c.limit!, c.currency)}</strong>
              {c.overLimit ? <Badge tone="warn">{t('web.credit.isOver')}</Badge> : <span className="text-slate-600">{t('web.credit.left', { amount: money(c.limit! - c.balance - c.openOrders, c.currency) })}</span>}</dd>
          </div>
        ))}
        {credit.currencies.filter((c) => c.openOrders > 0).map((c) => <div key={c.currency} className="flex gap-3"><dt className="w-2/5 shrink-0 text-slate-600">{t('web.credit.openOrders')}</dt><dd>{money(c.openOrders, c.currency)}</dd></div>)}
        <div className="flex gap-3"><dt className="w-2/5 shrink-0 text-slate-600">{t('web.credit.days')}</dt><dd>{credit.paymentDays === null ? t('web.credit.noDays') : t('web.credit.dayCount', { count: credit.paymentDays })}</dd></div>
      </dl>
      {mayChange && <button type="button" className="tool-button" onClick={() => setEditing(true)}>{t('web.credit.change')}</button>}
      {editing && <FormModal title={t('web.credit.change')} onClose={() => setEditing(false)}><CreditForm admin={admin} customerId={customerId} credit={credit} onDone={() => { setEditing(false); onChanged() }} /></FormModal>}
    </div>
  )
}

const limitOf = (text: string, currency: string) => (!text.trim() ? { value: null } : /^[0۰٠]+$/.test(text.trim()) ? { value: 0 } : parseMoney(text, currency))

function CreditForm({ admin, customerId, credit, onDone }: { admin: AdminApi; customerId: string; credit: CustomerCredit; onDone: () => void }) {
  const [value, setValue] = useState({ iqd: credit.limitIqd?.toString() ?? '', usd: credit.limitUsd?.toString() ?? '', days: credit.paymentDays?.toString() ?? '' })
  const action = useAction(onDone)
  const [iqd, usd] = [limitOf(value.iqd, 'IQD'), limitOf(value.usd, 'USD')]
  const problem = (x: ReturnType<typeof limitOf>, currency: string) => ('problem' in x && x.problem ? t(moneyProblemKey(x.problem), { currency }) : null)
  const days = value.days === '' ? null : Number(value.days)
  const daysRight = days === null || (Number.isInteger(days) && days >= 0 && days <= 365)
  function submit(e: FormEvent) {
    e.preventDefault()
    void action.run(() => admin.setCustomerCredit(customerId, { limitIqd: iqd.value ?? null, limitUsd: usd.value ?? null, paymentDays: days }))
  }
  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={submit}>
      <p className="text-slate-600 sm:col-span-2">{t('web.credit.hint')}</p>
      <Field problem={problem(iqd, 'IQD')}><input aria-label={`${t('web.credit.limit')} (IQD)`} inputMode="decimal" dir="ltr" value={value.iqd} onChange={(e) => setValue({ ...value, iqd: e.target.value })} /></Field>
      <Field problem={problem(usd, 'USD')}><input aria-label={`${t('web.credit.limit')} (USD)`} inputMode="decimal" dir="ltr" value={value.usd} onChange={(e) => setValue({ ...value, usd: e.target.value })} /></Field>
      <Field><input aria-label={t('web.credit.days')} type="number" min={0} max={365} step={1} value={value.days} onChange={(e) => setValue({ ...value, days: e.target.value })} /></Field>
      <div className="space-y-3 sm:col-span-2">
        {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
        <button className="tool-button bg-brand-700" disabled={action.busy || Boolean(problem(iqd, 'IQD') || problem(usd, 'USD')) || !daysRight}>{t('web.places.save')}</button>
      </div>
    </form>
  )
}
