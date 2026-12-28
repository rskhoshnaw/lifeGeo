import { useCallback, type ReactNode } from 'react'
import type { AdminApi, Customer } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { ApprovalBadge, Avatar, BalanceLines, PriorityBadge } from './customerParts.tsx'
import { money, newestOrders, placeText, typeLabel, when } from './customerText.ts'
import { CustomerPosition } from './CustomerPosition.tsx'
import { CreditWarning, useCredit } from './CustomerCredit.tsx'
import { Modal } from './Modal.tsx'
import { WhatsAppButton } from './WhatsAppButton.tsx'
import { useLoad } from './useLoad.ts'

export type CustomerPanel = 'edit' | 'profile' | 'hours' | 'history' | 'order' | 'payment'

function Block({ title, error, children }: { title: string; error: string | null; children: ReactNode }) {
  return (
    <section className="panel p-4">
      <h3 className="mb-2 font-semibold">{title}</h3>
      {error ? <p className="text-sm text-slate-500">{t('web.c360.noAccess')}</p> : children}
    </section>
  )
}

// One customer beside the list, without leaving it (design guide 4.6): the balance, who and where, the last orders and payments, the position, and the doors to everything else.
// Each part is read alone, so a part this reader may not see says so and the rest still shows. The credit limit is shown as a warning when it is passed (step 5.164).
export function CustomerQuickView({ admin, customer: c, fileHref, canMove, actions, onAction, onClose }: {
  admin: AdminApi; customer: Customer; fileHref: string; canMove: boolean; actions: CustomerPanel[]; onAction: (panel: CustomerPanel) => void; onClose: () => void
}) {
  const balance = useLoad(useCallback(() => admin.customerBalance(c.id), [admin, c.id]))
  const credit = useCredit(admin, c.id)
  const history = useLoad(useCallback(() => admin.customerHistory(c.id), [admin, c.id]))
  const payments = useLoad(useCallback(() => admin.customerPayments(c.id), [admin, c.id]))
  const orders = newestOrders(history.data?.orders).slice(0, 3)
  const paid = [...(payments.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3)
  const labels: Record<CustomerPanel, TextKey> = { edit: 'web.customers.edit', profile: 'web.customers.profile', hours: 'web.customers.visitHours', history: 'web.customers.history', order: 'web.c360.newOrder', payment: 'web.c360.newPayment' }
  const button = (id: CustomerPanel) => actions.includes(id) && (
    <button key={id} className={id === 'order' ? 'bg-brand-700 px-4 py-2 text-white' : 'border px-3 py-2'} onClick={() => onAction(id)}>{t(labels[id])}</button>
  )
  const rows: [TextKey, string | null | undefined][] = [
    ['web.customers.owner', c.ownerEmail], ['web.customers.place', placeText(c)], ['web.customers.address', c.address], ['web.customers.contactName', c.contactName], ['web.customers.phone', c.phone], ['web.customers.phone2', c.phone2], ['web.customers.notes', c.notes],
  ]
  return (
    <Modal
      side
      label={t('web.customers.cardTitle', { customer: c.name })}
      onClose={onClose}
      title={(
        <div className="flex items-center gap-3">
          <Avatar name={c.name} />
          <div className="min-w-0">
            <div className="truncate"><bdi>{c.name}</bdi></div>
            <div className="text-xs font-normal text-slate-600"><bdi>{c.code}</bdi> · {typeLabel(c.type)}</div>
          </div>
        </div>
      )}
    >
      <div className="dash space-y-4 p-5 text-sm">
        <div className="flex flex-wrap gap-2"><ApprovalBadge status={c.approvalStatus} /><PriorityBadge priority={c.priority} /></div>
        <Block title={t('web.payments.balance')} error={balance.error}>{balance.data ? <BalanceLines items={balance.data.items} /> : '…'}<CreditWarning credit={credit.data} /></Block>
        <Block title={t('web.c360.info')} error={null}>
          <dl className="space-y-1.5">
            {rows.filter(([, value]) => value).map(([label, value]) => (
              <div key={label} className="flex gap-3">
                <dt className="w-2/5 shrink-0 text-slate-600">{t(label)}</dt>
                <dd className="min-w-0 break-words"><bdi>{value}</bdi>{(label === 'web.customers.phone' || label === 'web.customers.phone2') && <WhatsAppButton phone={value} who={c.name} />}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">{button('profile')}{button('hours')}{button('history')}</div>
        </Block>
        <Block title={t('web.c360.recentOrders')} error={history.error}>
          {history.data?.orders === null && <p className="text-slate-600">{t('web.history.ordersHidden')}</p>}
          {history.data?.orders && orders.length === 0 && <p className="text-slate-600">{t('web.history.none')}</p>}
          <ul className="divide-y">
            {orders.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                <span><strong><bdi>{o.number}</bdi></strong><span className="block text-xs text-slate-600">{when(o.createdAt)}</span></span>
                <span className="text-end">{o.pricesHidden ? '—' : <bdi className="font-semibold">{money(o.total)} {o.currency}</bdi>}<span className="block text-xs text-slate-600">{t(`web.orders.status.${o.status}` as TextKey)}</span></span>
              </li>
            ))}
          </ul>
        </Block>
        <Block title={t('web.c360.recentPayments')} error={payments.error}>
          {payments.data && paid.length === 0 && <p className="text-slate-600">{t('web.history.none')}</p>}
          <ul className="divide-y">
            {paid.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span><strong><bdi>{p.number}</bdi></strong><span className="block text-xs text-slate-600">{when(p.createdAt)} · {t(`web.payments.method.${p.method}` as TextKey)}</span></span>
                <span className="text-end"><bdi className="font-semibold">{p.direction === 'out' ? '−' : ''}{money(p.amount)} {p.currency}</bdi><span className="block text-xs text-slate-600">{t(`web.payments.status.${p.status}` as TextKey)}</span></span>
              </li>
            ))}
          </ul>
        </Block>
        <Block title={t('web.customers.locationTitle')} error={null}><CustomerPosition admin={admin} customerId={c.id} canMove={canMove} /></Block>
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-white px-5 py-3 text-sm">
        <a className="me-auto text-brand-700 underline" href={fileHref} target="_blank" rel="opener">{t('web.c360.wholeFile')}</a>
        {button('edit')}{button('payment')}{button('order')}
      </div>
    </Modal>
  )
}
