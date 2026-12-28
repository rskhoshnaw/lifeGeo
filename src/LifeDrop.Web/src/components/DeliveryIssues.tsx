import { useCallback, useState } from 'react'
import type { AdminApi, Order } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useLoad } from './useLoad.ts'

const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

// Plan step 5.104: what the driver did not deliver (short lines, or a delivery that failed) so the warehouse officer and the sales manager can follow it up.
export function DeliveryIssues({ admin }: { admin: AdminApi }) {
  const [days, setDays] = useState(30)
  const list = useLoad(useCallback(() => admin.deliveryIssues(days), [admin, days]))
  return (
    <section className="space-y-3" aria-label={t('web.issues.title')}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-lg font-semibold">{t('web.issues.title')}</h3>
        <label className="flex items-center gap-2 text-sm">
          {t('web.issues.days')}
          <select className="rounded border px-2 py-1" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 30, 90, 365].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>
      {list.error && <p role="alert" className="text-sm text-red-700">{list.error}</p>}
      {list.data?.length === 0 && <p className="text-slate-600">{t('web.issues.none')}</p>}
      {list.data?.map((o) => <IssueCard key={o.id} order={o} />)}
    </section>
  )
}

function IssueCard({ order }: { order: Order }) {
  const short = order.items.filter((l) => l.deliveredQuantity != null && l.deliveredQuantity < (l.preparedQuantity ?? l.quantity))
  return (
    <article className="rounded border p-3 text-sm">
      <p className="font-medium">
        #{order.number} · {order.customerCode} · {order.customerName} · {order.warehouseName}
        {order.driverEmail ? ` · ${order.driverEmail}` : ''}
      </p>
      {order.status === 'delivery_failed' && (
        <p className="text-red-700">{t('web.issues.failed', { reason: order.delivery?.failureReason ?? '' })}</p>
      )}
      {short.length > 0 && (
        <div className="table-scroll"><table className="mt-2 w-full text-start">
          <thead>
            <tr className="border-b">
              <th>{t('web.orders.product')}</th>
              <th>{t('web.orders.prepared')}</th>
              <th>{t('web.orders.deliveredQuantity')}</th>
              <th>{t('web.issues.reason')}</th>
            </tr>
          </thead>
          <tbody>
            {short.map((l) => (
              <tr key={l.lineNo} className="border-b">
                <td>{l.productCode} · {l.productName}</td>
                <td>{money(l.preparedQuantity ?? l.quantity)}</td>
                <td>{money(l.deliveredQuantity ?? 0)}</td>
                <td>{l.deliveryReason ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {order.delivery?.deliveryNote && <p className="text-slate-600">{order.delivery.deliveryNote}</p>}
    </article>
  )
}
