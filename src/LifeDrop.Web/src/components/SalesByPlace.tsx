import { Field } from './Field.tsx'
import { Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AdminApi, errorMessage, type SalesReport, type SalesRow } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Card, Share } from './PageHead.tsx'
import { downloadText } from './download.ts'
import { csvCell } from './reportCsv.ts'

const money = (list?: { currency: string; total: number }[] | null) => (list ?? []).map((x) => `${x.total.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${x.currency}`).join(' · ') || '0'

// Sales per warehouse or per city of the customer (plan step 5.74): orders, approved returns and net sales (orders minus returns) per currency, for the day range and filters of the report above.
export function SalesByPlace({ admin, filter }: { admin: AdminApi; filter: { from: string; to: string; regionId: string; teamId: string; customerType: string } }) {
  const [by, setBy] = useState<'warehouse' | 'city' | 'province'>('warehouse')
  const [report, setReport] = useState<SalesReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [provinceOfCity, setProvinceOfCity] = useState<Record<string, string>>({})   // step 5.84: the rows by city say which province the city is in
  useEffect(() => {
    let active = true
    admin.salesReport(filter.from, filter.to, by, filter.regionId, filter.teamId, filter.customerType).then(
      (r) => active && (setReport(r), setError(null)),
      (e: unknown) => active && setError(errorMessage(e)),
    )
    return () => {
      active = false
    }
  }, [admin, by, filter.from, filter.to, filter.regionId, filter.teamId, filter.customerType])

  useEffect(() => {
    if (by !== 'city') return
    let active = true
    admin.places(null).then(
      (cities) => active && setProvinceOfCity(Object.fromEntries(cities.filter((c) => c.provinceName).map((c) => [c.id, c.provinceName!]))),
      () => undefined,   // without it the rows simply show no province
    )
    return () => {
      active = false
    }
  }, [admin, by])

  const name = (r: SalesRow) => r.name ?? t('web.reports.noPlace')
  // The bars compare one currency only (dinars when there are any): amounts of two currencies are never put on one scale.
  const currencies = report?.total.netSales.map((m) => m.currency) ?? []
  const barCurrency = currencies.includes('IQD') ? 'IQD' : currencies[0]
  const netOf = (r: SalesRow) => r.netSales.find((m) => m.currency === barCurrency)?.total ?? 0
  const most = Math.max(0, ...(report?.rows ?? []).map(netOf))
  const download = () => {
    if (!report) return
    const head = ['name', 'orders', 'orders delivered', 'order total', 'approved returns', 'returns total', 'net sales']
    const line = (r: SalesRow, label: string) => [label, r.orders, r.ordersDelivered, money(r.orderTotals), r.returnsApproved, money(r.returnTotals), money(r.netSales)].map(csvCell).join(',')
    downloadText(`sales-by-${by}-${report.from}-${report.to}.csv`, ['\ufeff' + head.map(csvCell).join(','), ...report.rows.map((r) => line(r, name(r))), line(report.total, 'TOTAL')].join('\r\n') + '\r\n', 'text/csv;charset=utf-8')
  }

  return (
    <Card
      title={t('web.reports.salesBy')}
      note={t('web.reports.netSalesNote')}
      actions={report && report.rows.length > 0 && (
        <button className="tool-button" onClick={download}>
          <Download className="size-4" aria-hidden="true" />{t('web.reports.download')}
        </button>
      )}
    >
      <div className="flex flex-wrap">
        <Field><select aria-label={t('web.reports.salesBy')} value={by} onChange={(e) => setBy(e.target.value as 'warehouse' | 'city' | 'province')}>
          <option value="warehouse">{t('web.reports.byWarehouse')}</option>
          <option value="city">{t('web.reports.byCity')}</option>
          <option value="province">{t('web.reports.byProvince')}</option>
        </select></Field>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {report && report.rows.length === 0 && <p className="text-slate-600">{t('web.reports.none')}</p>}
      {report && report.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t(by === 'warehouse' ? 'web.reports.byWarehouse' : by === 'city' ? 'web.reports.byCity' : 'web.reports.byProvince')}</th>
              <th>{t('web.reports.orders')}</th>
              <th>{t('web.reports.delivery')}</th>
              <th>{t('web.reports.returnsApproved')}</th>
              <th>{t('web.reports.netSales')}</th>
            </tr>
          </thead>
          <tbody>
            {[...report.rows, report.total].map((r, i) => {
              const last = i === report.rows.length
              return (
                <tr key={last ? 'total' : (r.id ?? 'none')} className={`border-b ${last ? 'font-semibold' : ''}`}>
                  <td className="py-2">{last ? t('web.reports.total') : name(r)}{!last && by === 'city' && r.id && provinceOfCity[r.id] && <span className="ms-2 text-slate-500">· {provinceOfCity[r.id]}</span>}</td>
                  <td>
                    {r.orders}<span className="block text-xs text-slate-600"><bdi dir="ltr">{money(r.orderTotals)}</bdi></span>
                  </td>
                  <td>
                    {r.ordersDelivered}/{r.orders}
                  </td>
                  <td>
                    {r.returnsApproved}{r.returnsApproved > 0 && <span className="block text-xs text-slate-600"><bdi dir="ltr">{money(r.returnTotals)}</bdi></span>}
                  </td>
                  <td><bdi dir="ltr">{money(r.netSales)}</bdi>{!last && barCurrency && <Share value={netOf(r)} of={most} />}</td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}
    </Card>
  )
}
