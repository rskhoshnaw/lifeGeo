import { useCallback, useState } from 'react'
import { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { Skeleton } from './States.tsx'
import { useAction, useLoad } from './useLoad.ts'

const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'short' })

// Products that visitors found out of stock at customers (plan step 5.94): per product how many open reports and customers, then the reports one by one, each can be marked as solved.
export function StockShortages({ admin }: { admin: AdminApi }) {
  const [days, setDays] = useState(30)
  const list = useLoad(useCallback(() => admin.shortages(days), [admin, days]))
  const action = useAction(list.reload)
  const summary = list.data
  return (
    <section className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 text-lg font-semibold">{t('web.shortages.title')}</h3>
        <Field><select aria-label={t('web.shortages.days')} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 30, 90, 180].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select></Field>
      </div>
      {list.error && <p className="text-slate-600">{t('web.shortages.failed')}</p>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      {summary && summary.open.length === 0 && <p className="panel p-8 text-center text-slate-600">{t('web.shortages.none')}</p>}
      {!summary && !list.error && <Skeleton />}
      {summary && summary.products.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr className="border-b">
              <th className="py-1">{t('web.orders.product')}</th>
              <th>{t('web.shortages.reports')}</th>
              <th>{t('web.shortages.customers')}</th>
              <th>{t('web.shortages.last')}</th>
            </tr>
          </thead>
          <tbody>
            {summary.products.map((p) => (
              <tr key={p.productId} className="border-b">
                <td className="py-1">
                  {p.code} · {p.name}
                </td>
                <td>{p.reports}</td>
                <td>{p.customers}</td>
                <td>{day.format(new Date(p.lastReportedAt))}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {summary && summary.open.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr className="border-b">
              <th className="py-1">{t('web.shortages.customer')}</th>
              <th>{t('web.orders.product')}</th>
              <th>{t('web.shortages.note')}</th>
              <th>{t('web.shortages.by')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {summary.open.map((s) => (
              <tr key={s.id} className="border-b">
                <td className="py-1">
                  {s.customerCode} · {s.customerName}
                </td>
                <td>{s.productCode}</td>
                <td>{s.note ?? ''}</td>
                <td>{s.reportedByEmail ?? '—'}</td>
                <td className="text-end">
                  <button className="rounded border px-2 py-1" disabled={action.busy} aria-label={t('web.shortages.solve', { code: s.productCode, customer: s.customerCode })} onClick={() => void action.run(() => admin.resolveShortage(s.id))}>
                    {t('web.shortages.solved')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  )
}
