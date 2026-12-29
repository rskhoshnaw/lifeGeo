import { useCallback, useEffect, useState } from 'react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { sumMoney, type Money } from './dashboardData.ts'
import { Modal } from './Modal.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { workDetail } from './WorkApprovals.tsx'

interface Item { key: string; page: 'customers' | 'returns' | 'payments' | 'purchasing' | 'approvals'; title: string; detail: string; value?: Money; approve?: () => Promise<unknown> }

export interface Waiting { count: number; more: boolean; value: Money[] }

const shownItems = 5
const pageSize = 50   // the lists give 50 at a time: a full page means "50 or more"

// What waits for this manager's decision. A payment, a purchase order, money for a supplier and a new customer are approved here, after a confirmation; a return is decided on its page,
// because it needs the lines and where the goods go. The same permissions as on those pages; the server checks them again.
// `full` (the approvals page): every waiting item, and next to "approve" the way to the page where it can also be refused. `onLoaded` tells that page the numbers.
export function ApprovalQueue({ admin, me, pages, version, onOpen, full = false, onLoaded }: { admin: AdminApi; me: Me; pages: string[]; version: number; onOpen: (id: string) => void; full?: boolean; onLoaded?: (waiting: Waiting) => void }) {
  const customers = pages.includes('customers') && can(me, ...Permissions.approveCustomers)
  const returns = pages.includes('returns') && can(me, ...Permissions.approveReturns)
  const payments = pages.includes('payments') && can(me, ...Permissions.managePayments)
  const purchasing = pages.includes('purchasing') && can(me, ...Permissions.approveFinance)
  const work = (me.approves ?? []).some((kind) => kind !== 'accounting_start')
  const load = useLoad(useCallback(async () => {
    void version
    const [c, r, p, b, w] = await Promise.all([customers ? admin.customerApprovals() : [], returns ? admin.returns('requested') : [], payments ? admin.payments('collected') : [], purchasing ? admin.approvals({ status: 'submitted' }) : [], work ? admin.workApprovals({ status: 'submitted' }) : []])
    const money = (total: number, currency: string) => `\u2066${total.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${currency}\u2069`
    const kinds: Item[][] = [
      p.map((x): Item => ({ key: `p${x.id}`, page: 'payments', title: `${x.number} · ${x.customerName}`, detail: `${t('web.dash.waitingPayment')} · ${money(x.amount, x.currency)}`, value: { currency: x.currency, total: x.amount }, approve: () => admin.confirmPayment(x.id) })),
      r.map((x): Item => ({ key: `r${x.id}`, page: 'returns', title: `${x.number} · ${x.customerName}`, detail: x.pricesHidden ? t('web.dash.waitingReturn') : `${t('web.dash.waitingReturn')} · ${money(x.total, x.currency)}`, ...(x.pricesHidden ? {} : { value: { currency: x.currency, total: x.total } }) })),
      b.filter((x) => !x.approvedByMe).map((x): Item => ({ key: `b${x.id}`, page: 'purchasing', title: `${x.number} · ${x.supplierName}`, detail: `${t(`web.approve.waiting.${x.kind}`)} · ${money(x.amount, x.currency)}`, value: { currency: x.currency, total: x.amount }, approve: () => admin.decideApproval(x.id, 'approved', null) })),
      w.filter((x) => x.mayDecide).map((x): Item => ({ key: `w${x.id}`, page: 'approvals', title: x.title, detail: `${t(`web.work.kind.${x.kind}`)} · ${workDetail(x)}`, ...(x.amount !== null && x.currency ? { value: { currency: x.currency, total: x.amount } } : {}), approve: () => admin.decideWorkApproval(x.id, 'approved', null) })),
      c.map((x): Item => ({ key: `c${x.id}`, page: 'customers', title: `${x.code} · ${x.name}`, detail: t('web.dash.waitingCustomer'), approve: () => admin.decideCustomer(x.id, 'approve', '') })),
    ]
    // One of each kind in turn, so many payments do not hide a return or a new customer.
    const items = Array.from({ length: Math.max(...kinds.map((k) => k.length)) }, (_, i) => kinds.flatMap((k) => k.slice(i, i + 1))).flat()
    return { items, more: r.length >= pageSize || p.length >= pageSize || b.length >= pageSize || w.length >= pageSize }
  }, [admin, customers, returns, payments, purchasing, work, version]))
  const { data } = load
  useEffect(() => {
    if (data) onLoaded?.({ count: data.items.length, more: data.more, value: sumMoney(data.items.flatMap((i) => i.value ?? [])) })
  }, [data, onLoaded])
  const [asking, setAsking] = useState<Item | null>(null)
  const action = useAction(() => {
    setAsking(null)
    load.reload()
  })
  if (!customers && !returns && !payments && !purchasing && !work) return null
  const items = load.data?.items ?? []
  return (
    <article className="panel flex flex-col gap-4 p-6" aria-label={t('web.dash.approvals')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{t('web.dash.approvals')}</h3>
          <p className="text-sm text-slate-600">{t('web.dash.approvalsHint')}</p>
        </div>
        {items.length > 0 && <Badge tone="warn">{items.length}{load.data?.more ? '+' : ''}</Badge>}
      </div>
      {load.error && <p role="alert" className="text-sm text-red-700">{load.error}</p>}
      {load.data && items.length === 0 && <p className="text-sm text-slate-600">{t('web.dash.nothingWaits')}</p>}
      <ul className="space-y-2">
        {items.slice(0, full ? undefined : shownItems).map((item) => (
          <li key={item.key} className="tile flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate font-semibold"><bdi>{item.title}</bdi></div>
              <div className="truncate text-xs text-slate-600">{item.detail}</div>
            </div>
            {item.approve && full && item.page !== 'approvals' && <button className="ms-auto shrink-0 border px-3 py-1 text-sm" aria-label={`${t('web.dash.review')}: ${item.title}`} onClick={() => onOpen(item.page)}>{t('web.dash.review')}</button>}
            {item.approve
              ? <button className="shrink-0 bg-brand-700 px-3 py-1 text-sm text-white" aria-label={`${t('web.action.approve')}: ${item.title}`} onClick={() => setAsking(item)}>{t('web.action.approve')}</button>
              : <button className="shrink-0 border px-3 py-1 text-sm" aria-label={`${t('web.dash.review')}: ${item.title}`} onClick={() => onOpen(item.page)}>{t('web.dash.review')}</button>}
          </li>
        ))}
      </ul>
      {!full && items.length > shownItems && (
        <div className="flex flex-wrap gap-4 text-sm">
          {[...new Set(items.map((i) => i.page))].map((page) => <button key={page} className="text-brand-700 underline underline-offset-4" onClick={() => onOpen(page)}>{t(`web.tab.${page}`)}</button>)}
        </div>
      )}
      {asking && (
        <Modal label={t('web.dash.confirmApprove')} onClose={() => setAsking(null)}>
          <div className="space-y-4 p-6">
            <h2>{t('web.dash.confirmApprove')}</h2>
            <div className="tile"><div className="font-semibold"><bdi>{asking.title}</bdi></div><div className="text-sm text-slate-600">{asking.detail}</div></div>
            {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
            <div className="flex justify-end gap-2">
              <button className="border px-4 py-2" onClick={() => setAsking(null)}>{t('web.dash.cancel')}</button>
              <button className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy} onClick={() => void action.run(asking.approve!)}>{t('web.action.approve')}</button>
            </div>
          </div>
        </Modal>
      )}
    </article>
  )
}
