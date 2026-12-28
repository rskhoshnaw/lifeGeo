import { useCallback, useState } from 'react'
import { Boxes, ChartPie, Download, Printer, TrendingUp, Wallet } from 'lucide-react'
import { iraqToday, type AdminApi, type SalesReport } from '../api/admin.ts'
import { Aging } from '../components/Aging.tsx'
import { CurrencySwitch } from '../components/CurrencySwitch.tsx'
import { rangeOf, sumMoney, type Period } from '../components/dashboardData.ts'
import { DeliveryIssues } from '../components/DeliveryIssues.tsx'
import { downloadText } from '../components/download.ts'
import { ExpiringStock } from '../components/ExpiringStock.tsx'
import { inCurrency, number, printPaper, tableCsv, word } from '../components/figures.ts'
import { Field } from '../components/Field.tsx'
import { KpiCard, MoneyValue, SoonKpi } from '../components/KpiCard.tsx'
import { Block, DataTable, SoonHead, SoonTable } from '../components/Planned.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

type Cell = string | number | null
interface Table { heads: string[]; rows: Cell[][] }
const tabs = ['sales', 'aging', 'stock', 'expiry', 'reps', 'delivery', 'profit']
const text = (id: string) => t(`web.advanced.${id}` as TextKey)
const show = (table: Table) => table.rows.map((r) => r.map((c) => (typeof c === 'number' ? <bdi key="n">{number(c)}</bdi> : c)))
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : null)

// Advanced reports (design guide 4.27). Real: sales, stock counts, expiry, the field team and delivery, from the reports that exist. A column that the server does not
// give (money collected per city, debts by age, the money value of the stock, margin) is a dash.
export function AdvancedReportsPage({ admin }: { admin: AdminApi }) {
  const [tab, setTab] = useState('sales')
  const [period, setPeriod] = useState<Period>('month')
  const [currency, setCurrency] = useState('IQD')
  const range = rangeOf(period, iraqToday()).now
  const kpis = useLoad(useCallback(() => admin.kpis(range.from, range.to, '', '', ''), [admin, range.from, range.to]))
  const cities = useLoad(useCallback(() => admin.salesReport(range.from, range.to, 'city', '', '', ''), [admin, range.from, range.to]))
  const warehouses = useLoad(useCallback(async () => (tab === 'delivery' ? admin.salesReport(range.from, range.to, 'warehouse', '', '', '') : null), [admin, tab, range.from, range.to]))
  const stock = useLoad(useCallback(async () => (tab === 'stock' ? admin.warehouseStock() : null), [admin, tab]))

  const place = (r: SalesReport['rows'][number]) => r.name ?? t('web.reports.noPlace')
  const tables: Record<string, { table: Table | null; error: string | null }> = {
    sales: { error: cities.error, table: cities.data && { heads: ['territory', 'orders', 'invoiced', 'returns', 'net', 'collected', 'left', 'margin'].map(word), rows: cities.data.rows.map((r) => [place(r), r.orders, inCurrency(r.orderTotals, currency), inCurrency(r.returnTotals, currency), inCurrency(r.netSales, currency), null, null, null]) } },
    stock: { error: stock.error, table: stock.data && { heads: ['warehouse', 'products', 'units', 'low', 'empty', 'damaged', 'value'].map(word), rows: [...new Set(stock.data.map((r) => r.warehouseId))].map((id) => {
      const rows = stock.data!.filter((r) => r.warehouseId === id)
      const counted = rows.filter((r) => r.counted)
      return [`${rows[0]!.warehouseCode} · ${rows[0]!.warehouseName}`, counted.length, counted.reduce((s, r) => s + r.quantity, 0), counted.filter((r) => r.minStock != null && r.quantity <= r.minStock).length, counted.filter((r) => r.quantity <= 0).length, rows.reduce((s, r) => s + (r.damaged ?? 0), 0), null]
    }) } },
    reps: { error: kpis.error, table: kpis.data && { heads: ['seller', 'team', 'visits', 'done', 'orders', 'invoiced', 'collected', 'returns'].map(word), rows: kpis.data.users.map((u) => [u.email ?? u.userId, u.teamName, u.counts.visitsCompleted, u.rates.visitCompletion === null ? null : `${u.rates.visitCompletion}%`, u.counts.orders, inCurrency(u.counts.orderTotals, currency), inCurrency(u.counts.paymentsConfirmed, currency), inCurrency(u.counts.returnTotals, currency)]) } },
    delivery: { error: warehouses.error, table: warehouses.data && { heads: ['warehouse', 'orders', 'delivered', 'deliveredShare', 'onTime'].map(word), rows: warehouses.data.rows.map((r) => [place(r), r.orders, r.ordersDelivered, percent(r.ordersDelivered, r.orders), null]) } },
  }
  const now = tables[tab]
  const table = (id: string) => (
    <Block title={text(id)} hint={text(`${id}Hint`)}>
      {tables[id]!.error && <p role="alert" className="mb-3 text-sm text-red-700">{tables[id]!.error}</p>}
      <DataTable label={text(id)} heads={tables[id]!.table?.heads ?? []} rows={tables[id]!.table ? show(tables[id]!.table) : []} empty={tables[id]!.table ? t('web.reports.none') : '…'} />
    </Block>
  )

  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.advancedReports')} hint={text('hint')} missing={text('missing')}>
        <button className="tool-button" disabled={!now?.table?.rows.length} onClick={() => now?.table && downloadText(`${tab}-${range.from}-${range.to}.csv`, tableCsv(now.table.heads, now.table.rows), 'text/csv;charset=utf-8')}><Download className="size-4" aria-hidden="true" />{t('web.planned.excel')}</button>
        <button className="tool-button" disabled={!now?.table?.rows.length} onClick={printPaper}><Printer className="size-4" aria-hidden="true" />{t('web.wholesaler.print')}</button>
      </SoonHead>
      <div className="toolbar no-print">
        <Field><select aria-label={t('web.dash.period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>{(['today', 'week', 'month', 'quarter'] as const).map((p) => <option key={p} value={p}>{t(`web.dash.period.${p}`)}</option>)}</select></Field>
        <CurrencySwitch value={currency} onChange={setCurrency} />
        <p className="text-sm text-slate-600"><bdi dir="ltr">{range.from} – {range.to}</bdi></p>
      </div>
      <div className="no-print grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label={t('web.dash.kpiSales')} icon={TrendingUp} tone="brand" error={kpis.error} value={kpis.data ? <MoneyValue list={sumMoney(kpis.data.total.counts.orderTotals)} /> : '…'} />
        <KpiCard label={t('web.dash.kpiReceived')} icon={Wallet} tone="good" error={kpis.error} value={kpis.data ? <MoneyValue list={sumMoney(kpis.data.total.counts.paymentsConfirmed)} /> : '…'} start={t('web.payments.status.confirmed')} />
        <SoonKpi label={text('stockValue')} icon={Boxes} />
        <SoonKpi label={text('margin')} icon={ChartPie} />
      </div>
      <div className="no-print"><Tabs name="advanced" label={t('web.tab.advancedReports')} value={tab} onChange={setTab} items={tabs.map((id) => ({ id, label: text(id) }))} /></div>
      {tabs.map((id) => (
        <TabPanel key={id} name="advanced" id={id} active={tab === id} className="space-y-6">
          {tab === id && (
            <>
              {tables[id] && <div className="paper">{table(id)}</div>}
              {id === 'aging' && <><Aging /><SoonTable label={text('aging')} heads={['party', 'days30', 'days60', 'days90', 'total', 'lastPayment'].map(word)} /></>}
              {id === 'expiry' && <Block title={text('expiry')} hint={text('expiryHint')}><ExpiringStock admin={admin} /></Block>}
              {id === 'delivery' && <div className="no-print"><DeliveryIssues admin={admin} /></div>}
              {id === 'profit' && <Block title={text('profit')} hint={text('profitHint')}><SoonTable label={text('profit')} heads={['product', 'quantity', 'invoiced', 'cost', 'margin', 'marginShare'].map(word)} /></Block>}
            </>
          )}
        </TabPanel>
      ))}
    </section>
  )
}
