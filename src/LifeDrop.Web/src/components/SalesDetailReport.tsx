import { useCallback, useState } from 'react'
import { Download } from 'lucide-react'
import type { AdminApi, SalesPart } from '../api/admin.ts'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { Card, Share } from './PageHead.tsx'
import { LoadState } from './states.tsx'
import { useLoad } from './useLoad.ts'

const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

// Sales day by day, the products and customers that bought the most, and the invoices (plan step 5.174), for the days and filters above. One currency at a time.
export function SalesDetailReport({ admin, filter }: { admin: AdminApi; filter: { from: string; to: string; regionId: string; teamId: string; customerType: string } }) {
  const [currency, setCurrency] = useState<'IQD' | 'USD'>('IQD')
  const [productId, setProductId] = useState('')
  const products = useLoad(useCallback(() => admin.products(false, '').catch(() => []), [admin]))   // without the right to read them there is no product filter
  const { from, to, regionId, teamId, customerType } = filter
  const report = useLoad(useCallback(() => admin.salesDetail({ from, to, regionId, teamId, customerType, currency, productId }), [admin, from, to, regionId, teamId, customerType, currency, productId]))
  const r = report.data
  const most = Math.max(0, ...(r?.days ?? []).map((d) => d.amount))
  const total = (r?.days ?? []).reduce((sum, d) => sum + d.amount, 0)
  const parts = (title: string, name: string, rows: SalesPart[]) => rows.length > 0 && (
    <div className="space-y-2">
      <h4 className="font-semibold">{title}</h4>
      <div className="table-scroll"><table aria-label={title} className="w-full text-start text-sm">
        <thead><tr className="border-b"><th className="py-2">{name}</th><th>{t('web.orders.quantity')}</th><th>{t('web.reports.orders')}</th><th>{t('web.salesDetail.amount')}</th></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={p.id} className="border-b"><td className="py-2"><div className="font-medium"><bdi>{p.name}</bdi></div><div className="text-xs text-slate-600"><bdi>{p.code}</bdi></div></td><td>{number(p.quantity)}</td><td>{p.orders}</td><td><bdi dir="ltr">{number(p.amount)}</bdi><Share value={p.amount} of={rows[0]!.amount} /></td></tr>
        ))}</tbody>
      </table></div>
    </div>
  )
  return (
    <Card title={t('web.salesDetail.title')} note={t('web.salesDetail.note')} actions={r && r.days.length > 0 && (
      <button className="tool-button" onClick={() => downloadCsv(`sales-${currency}-${from}-${to}.csv`, [['invoice', 'order', 'date', 'customer', 'seller', 'total', 'currency'], ...r.invoices.map((i) => [i.invoice, i.orderNumber, i.day, i.customerName, i.seller, i.total, currency])])}>
        <Download className="size-4" aria-hidden="true" />{t('web.salesDetail.exportInvoices')}
      </button>
    )}>
      <div className="flex flex-wrap items-end gap-3">
        <Field><select aria-label={t('web.catalog.currency')} value={currency} onChange={(e) => setCurrency(e.target.value as 'IQD' | 'USD')}><option value="IQD">IQD</option><option value="USD">USD</option></select></Field>
        {(products.data?.length ?? 0) > 0 && (
          <Field><select aria-label={t('web.orders.product')} value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">{t('web.reports.all')}</option>
            {products.data!.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select></Field>
        )}
      </div>
      <LoadState load={report} />
      {r && r.days.length === 0 && <p className="text-slate-600">{t('web.reports.none')}</p>}
      {r && r.days.length > 0 && (
        <div className="space-y-6">
          <div className="space-y-2">
            <h4 className="font-semibold">{t('web.salesDetail.byDay')}</h4>
            <div className="table-scroll max-h-96 overflow-y-auto" tabIndex={0} role="region" aria-label={t('web.salesDetail.byDay')}><table className="w-full text-start text-sm">
              <thead><tr className="border-b"><th className="py-2">{t('web.orders.date')}</th><th>{t('web.reports.orders')}</th><th>{t('web.salesDetail.amount')}</th></tr></thead>
              <tbody>
                {r.days.map((d) => <tr key={d.day} className="border-b"><td className="py-2 whitespace-nowrap"><bdi>{d.day}</bdi></td><td>{d.orders}</td><td className="min-w-40"><bdi dir="ltr">{number(d.amount)}</bdi><Share value={d.amount} of={most} /></td></tr>)}
                <tr className="font-semibold"><td className="py-2">{t('web.reports.total')}</td><td>{r.days.reduce((sum, d) => sum + d.orders, 0)}</td><td><bdi dir="ltr">{number(total)} {currency}</bdi></td></tr>
              </tbody>
            </table></div>
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            {parts(t('web.salesDetail.topProducts'), t('web.orders.product'), r.products)}
            {parts(t('web.salesDetail.topCustomers'), t('web.orders.customer'), r.customers)}
          </div>
          {r.invoices.length > 0 && (
            <div className="space-y-2">
              <h4 className="font-semibold">{t('web.salesDetail.invoices')}</h4>
              <div className="table-scroll max-h-96 overflow-y-auto" tabIndex={0} role="region" aria-label={t('web.salesDetail.invoices')}><table className="w-full text-start text-sm">
                <thead><tr className="border-b"><th className="py-2">{t('web.salesDetail.invoice')}</th><th>{t('web.orders.date')}</th><th>{t('web.orders.customer')}</th><th>{t('web.soon.seller')}</th><th>{t('web.orders.total')}</th></tr></thead>
                <tbody>{r.invoices.map((i) => <tr key={i.orderId} className="border-b"><td className="py-2 whitespace-nowrap"><bdi>{i.invoice}</bdi><div className="text-xs text-slate-600"><bdi>{i.orderNumber}</bdi></div></td><td className="whitespace-nowrap"><bdi>{i.day}</bdi></td><td><bdi>{i.customerName}</bdi></td><td>{i.seller ?? '—'}</td><td className="whitespace-nowrap"><bdi dir="ltr">{number(i.total)} {currency}</bdi></td></tr>)}</tbody>
              </table></div>
              {r.invoices.length >= 200 && <p className="text-xs text-slate-600">{t('web.salesDetail.last200')}</p>}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
