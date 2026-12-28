import { useCallback, useMemo } from 'react'
import { can, Permissions, type AdminApi, type CustomerReturn, type Me, type Order, type Payment } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { CustomerLocationMap } from './CustomerLocationMap.tsx'
import { Card, Status } from './PageHead.tsx'
import { amount } from './money.ts'
import { LoadFailed, Skeleton } from './states.tsx'
import { useLoad } from './useLoad.ts'

const paymentsRead = 100
const returnsRead = 50
const noMove = () => {}

// What belongs to an order (design guide 4.22): its invoice, payments and returns, and where the customer is. The server lists payments and returns by customer, so those of this order are
// picked out here; when the customer has more than one page of them, the card says that older ones may be missing.
export function OrderRelated({ admin, me, order: o }: { admin: AdminApi; me: Me; order: Order }) {
  const seesPayments = can(me, ...Permissions.payments)
  const seesReturns = can(me, ...Permissions.returns)
  const papers = useLoad(useCallback(async () => {
    const [payments, returns] = await Promise.all([
      seesPayments ? admin.customerPayments(o.customerId) : Promise.resolve([] as Payment[]),
      seesReturns ? admin.returns('', o.customerId) : Promise.resolve([] as CustomerReturn[]),
    ])
    return { payments: payments.filter((p) => p.orderId === o.id), returns: returns.filter((r) => r.orderId === o.id), more: payments.length >= paymentsRead || returns.length >= returnsRead }
  }, [admin, o.customerId, o.id, seesPayments, seesReturns]))
  const { latitude, longitude, address, phone } = o.delivery ?? {}
  const position = useMemo(() => (latitude != null && longitude != null ? { latitude, longitude } : null), [latitude, longitude])   // the map moves only when the place does
  const row = (key: string, name: string, number: string, value: string, status: string, statusText: string) => (
    <li key={key} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span>{name} <bdi className="font-semibold">{number}</bdi></span>
      <span className="flex items-center gap-2">{value && <bdi dir="ltr">{value}</bdi>}{status && <Status value={status}>{statusText}</Status>}</span>
    </li>
  )
  const money = (value: number, currency: string) => (o.pricesHidden ? '' : `${amount(value)} ${currency}`)
  const none = o.invoiceNumber == null && papers.data?.payments.length === 0 && papers.data.returns.length === 0
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <Card title={t('web.orders.related')}>
        {papers.error ? <LoadFailed message={papers.error} onRetry={papers.reload} /> : !papers.data && <Skeleton rows={2} />}
        {none && <p className="text-slate-600">{t('web.orders.relatedNone')}</p>}
        <ul className="divide-y">
          {o.invoiceNumber != null && row('invoice', t('web.statement.kind.invoice'), `${o.invoiceNumber} / ${o.invoiceYear ?? ''}`, money(o.total, o.currency), o.paymentStatus ?? '', o.paymentStatus ? t(`web.invoice.status.${o.paymentStatus}` as TextKey) : '')}
          {papers.data?.payments.map((p) => row(p.id, t('web.orders.relatedPayment'), p.number, `${p.direction === 'out' ? '−' : ''}${amount(p.amount)} ${p.currency}`, p.status, t(`web.payments.status.${p.status}` as TextKey)))}
          {papers.data?.returns.map((r) => row(r.id, t('web.orders.relatedReturn'), r.number, r.pricesHidden ? '' : `${amount(r.total)} ${r.currency}`, r.status, t(`web.returns.status.${r.status}` as TextKey)))}
        </ul>
        {papers.data?.more && <p className="text-xs text-slate-600">{t('web.orders.relatedMore')}</p>}
      </Card>
      <Card title={t('web.orders.customerPlace')} note={[address, phone].filter(Boolean).join(' · ') || undefined}>
        {position ? <CustomerLocationMap position={position} canMove={false} onPick={noMove} /> : <p className="text-slate-600">{t('web.orders.noPlace')}</p>}
      </Card>
    </div>
  )
}
