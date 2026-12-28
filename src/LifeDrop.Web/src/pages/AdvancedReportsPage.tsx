import { useCallback, useState } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type KpiReport, type Me } from '../api/admin.ts'
import { ageing } from '../components/accountingData.ts'
import { changePercent, rangeOf, sumMoney, type Period } from '../components/dashboardData.ts'
import { DeliveryIssues } from '../components/DeliveryIssues.tsx'
import { ExpiringStock } from '../components/ExpiringStock.tsx'
import { amount, moneyList } from '../components/money.ts'
import { Block, DashTable, EmptyTable, Figures, NotYet, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { SalesByPlace } from '../components/SalesByPlace.tsx'
import { TeamScoreboard } from '../components/TeamScoreboard.tsx'
import { scoreVisitors } from '../components/teamScore.ts'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { unitLabel } from './productView.ts'

const periods: Period[] = ['today', 'week', 'month', 'quarter']

// The advanced reports (design guide 4.27). Sales, stock counts, expiry, the team and delivery come from the existing reports; ageing, the value of the stock and profit need cost prices and a ledger.
export function AdvancedReportsPage({ admin, me, pages }: { admin: AdminApi; me: Me; pages: string[] }) {
  const [tab, setTab] = useState('sales')
  const [period, setPeriod] = useState<Period>('month')
  const range = rangeOf(period, iraqToday())
  const { from, to } = range.now
  const issues = pages.includes('orders') || can(me, ...Permissions.warehouseWork)
  const tabs: [string, TextKey][] = [['sales', 'web.soon.repSales'], ['ageing', 'web.soon.ageing'], ['value', 'web.soon.repValue'], ['expiry', 'web.soon.repExpiry'], ['team', 'web.soon.repTeam'], ...(issues ? [['delivery', 'web.soon.repDelivery'] as [string, TextKey]] : []), ['profit', 'web.soon.repProfit']]
  const usesPeriod = ['sales', 'team', 'delivery'].includes(tab)
  const kpis = useLoad(useCallback(async () => {
    const [now, before] = await Promise.all([admin.kpis(from, to, '', '', ''), admin.kpis(range.before.from, range.before.to, '', '', '')])
    return { from, to, now, before }
  }, [admin, from, to, range.before.from, range.before.to]))
  const report = kpis.data?.from === from && kpis.data.to === to ? kpis.data : null
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.advancedReports')} missing={t('web.soon.advancedReports')}>
        {usesPeriod && <select aria-label={t('web.dash.period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>{periods.map((p) => <option key={p} value={p}>{t(`web.dash.period.${p}`)}</option>)}</select>}
      </PlannedHead>
      <NotYet labels={['Excel', 'PDF']} />
      <TabbedView name="advanced" label={t('web.tab.advancedReports')} value={tab} onChange={setTab} items={tabs.map(([id, label]) => ({ id, label: t(label) }))}>
        {usesPeriod && kpis.error && <p role="alert" className="text-sm text-red-700">{kpis.error}</p>}
        {tab === 'sales' && (
          <>
            {report && <SalesFigures now={report.now} before={report.before} />}
            <div className="panel p-5"><SalesByPlace admin={admin} filter={{ from, to, regionId: '', teamId: '', customerType: '' }} /></div>
            <p className="text-sm text-slate-600">{t('web.soon.perPlaceMissing')}</p>
          </>
        )}
        {tab === 'ageing' && <Block title={t('web.soon.ageing')} hint={t('web.soon.ageingHint')}><DashTable label={t('web.soon.ageing')} columns={[t('web.soon.ageColumn'), t('web.soon.invoiceCount'), t('web.payments.amount')]} rows={ageing} /></Block>}
        {tab === 'value' && <StockValue admin={admin} />}
        {tab === 'expiry' && <div className="panel p-5 [&>section]:mt-0"><ExpiringStock admin={admin} /></div>}
        {tab === 'team' && report && <Team report={report.now} />}
        {tab === 'delivery' && report && (
          <>
            <Figures items={[
              { label: t('web.reports.delivery'), value: amount(report.now.total.counts.ordersDelivered), note: t('web.reports.of', { numerator: report.now.total.counts.ordersDelivered, denominator: report.now.total.counts.orders }) },
              { label: t('web.dash.failed'), value: amount(report.now.total.counts.ordersDeliveryFailed), note: t(`web.dash.period.${period}`) },
              { label: t('web.soon.onTime') },
            ]} />
            <div className="panel p-5"><DeliveryIssues admin={admin} /></div>
          </>
        )}
        {tab === 'profit' && <Block title={t('web.soon.repProfit')} hint={t('web.soon.profitHint')}><EmptyTable label={t('web.soon.repProfit')} columns={['web.movements.product', 'web.soon.netSales', 'web.soon.costOfGoods', 'web.soon.grossProfit', 'web.soon.margin']} /></Block>}
      </TabbedView>
    </section>
  )
}

function SalesFigures({ now, before }: { now: KpiReport; before: KpiReport }) {
  const c = now.total.counts
  const sales = sumMoney(c.orderTotals)
  const main = sales[0]
  const change = main ? changePercent(main.total, sumMoney(before.total.counts.orderTotals).find((m) => m.currency === main.currency)?.total ?? 0) : null
  return (
    <Figures items={[
      { label: t('web.dash.kpiSales'), value: moneyList(sales), note: change !== null && <><bdi dir="ltr">{change > 0 ? '+' : ''}{change}%</bdi> {t('web.dash.vsBefore')}</> },
      { label: t('web.reports.paymentsReceived'), value: moneyList(sumMoney(c.paymentsConfirmed, c.paymentsWaiting)), note: `${t('web.reports.waiting')}: ${moneyList(sumMoney(c.paymentsWaiting))}` },
      { label: t('web.soon.stockValue') },
      { label: t('web.soon.margin') },
    ]} />
  )
}

function StockValue({ admin }: { admin: AdminApi }) {
  const stock = useLoad(useCallback(async () => (await admin.warehouseStock()).filter((r) => r.counted), [admin]))
  return (
    <Block title={t('web.soon.repValue')} hint={t('web.soon.valueHint')}>
      {stock.error && <p role="alert" className="text-sm text-red-700">{stock.error}</p>}
      {stock.data?.length === 0 && <p className="text-sm text-slate-600">{t('web.stock.none')}</p>}
      {stock.data && stock.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-sm">
          <thead><tr>{(['web.movements.product', 'web.movements.warehouse', 'web.orders.quantity', 'web.stock.damaged', 'web.soon.unitCost', 'web.soon.stockValue'] as const).map((k) => <th key={k}>{t(k)}</th>)}</tr></thead>
          <tbody>{stock.data.map((r) => <tr key={`${r.warehouseId}-${r.productId}`}><td>{r.productCode} · {r.productName}</td><td>{r.warehouseName}</td><td>{amount(r.quantity)} {unitLabel(r.unit)}</td><td>{amount(r.damaged ?? 0)}</td><td>—</td><td>—</td></tr>)}</tbody>
        </table></div>
      )}
    </Block>
  )
}

function Team({ report }: { report: KpiReport }) {
  return (
    <>
      <Block title={t('web.reports.byUser')}>
        {report.users.length === 0 && <p className="text-sm text-slate-600">{t('web.reports.none')}</p>}
        {report.users.length > 0 && (
          <div className="table-scroll"><table className="w-full text-sm">
            <thead><tr>{(['web.reports.user', 'web.reports.orders', 'web.reports.netSales', 'web.reports.paymentsReceived', 'web.reports.newCustomers'] as const).map((k) => <th key={k}>{t(k)}</th>)}</tr></thead>
            <tbody>{report.users.map((u) => <tr key={u.userId}><td><bdi>{u.email ?? u.userId}</bdi></td><td>{u.counts.orders}</td><td>{moneyList(sumMoney(u.counts.netSales ?? u.counts.orderTotals))}</td><td>{moneyList(sumMoney(u.counts.paymentsConfirmed))}</td><td>{u.counts.newCustomers}</td></tr>)}</tbody>
          </table></div>
        )}
      </Block>
      {scoreVisitors(report.users).length > 0 && <div className="panel p-5"><TeamScoreboard users={report.users} /></div>}
    </>
  )
}
