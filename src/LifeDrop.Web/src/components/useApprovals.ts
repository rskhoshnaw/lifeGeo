import { useCallback } from 'react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { t } from '../i18n.ts'
import type { Money } from './dashboardData.ts'
import { useLoad } from './useLoad.ts'

export interface ApprovalItem { key: string; page: 'customers' | 'returns' | 'payments'; title: string; detail: string; at: string; by: string | null; money: Money | null; approve?: () => Promise<unknown> }

const pageSize = 50   // the lists give 50 at a time: a full page means "50 or more"

// What waits for this user's decision, with the permissions of the pages themselves (the server checks them again). Used by the dashboard and the approvals page.
export function useApprovals(admin: AdminApi, me: Me, pages: string[], version: number) {
  const customers = pages.includes('customers') && can(me, ...Permissions.approveCustomers)
  const returns = pages.includes('returns') && can(me, ...Permissions.approveReturns)
  const payments = pages.includes('payments') && can(me, ...Permissions.managePayments)
  const load = useLoad(useCallback(async () => {
    void version
    const [c, r, p] = await Promise.all([customers ? admin.customerApprovals() : [], returns ? admin.returns('requested') : [], payments ? admin.payments('collected') : []])
    const money = (total: number, currency: string) => `\u2066${total.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${currency}\u2069`
    const kinds: ApprovalItem[][] = [
      p.map((x): ApprovalItem => ({ key: `p${x.id}`, page: 'payments', at: x.createdAt, by: x.receivedByEmail, money: { currency: x.currency, total: x.amount }, title: `${x.number} · ${x.customerName}`, detail: `${t('web.dash.waitingPayment')} · ${money(x.amount, x.currency)}`, approve: () => admin.confirmPayment(x.id) })),
      r.map((x): ApprovalItem => ({ key: `r${x.id}`, page: 'returns', at: x.createdAt, by: x.createdByEmail, money: x.pricesHidden ? null : { currency: x.currency, total: x.total }, title: `${x.number} · ${x.customerName}`, detail: x.pricesHidden ? t('web.dash.waitingReturn') : `${t('web.dash.waitingReturn')} · ${money(x.total, x.currency)}` })),
      c.map((x): ApprovalItem => ({ key: `c${x.id}`, page: 'customers', at: x.createdAt, by: x.createdByEmail ?? null, money: null, title: `${x.code} · ${x.name}`, detail: t('web.dash.waitingCustomer'), approve: () => admin.decideCustomer(x.id, 'approve', '') })),
    ]
    // One of each kind in turn, so many payments do not hide a return or a new customer.
    const items = Array.from({ length: Math.max(...kinds.map((k) => k.length)) }, (_, i) => kinds.flatMap((k) => k.slice(i, i + 1))).flat()
    return { items, more: r.length >= pageSize || p.length >= pageSize }
  }, [admin, customers, returns, payments, version]))
  return { load, allowed: customers || returns || payments }
}
