import { LoadState, NoAccess } from '../components/states.tsx'
import { useCallback, useRef, useState } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type KpiReport, type Me, type ProfitGroup } from '../api/admin.ts'
import { changePercent, rangeOf, sumMoney, type Period } from '../components/dashboardData.ts'
import { DeliveryIssues } from '../components/DeliveryIssues.tsx'
import { Field } from '../components/Field.tsx'
import { ExpiringStock } from '../components/ExpiringStock.tsx'
import { amount, money, moneyList } from '../components/money.ts'
import { PageHead } from '../components/PageHead.tsx'
import { Block, Figures, TabbedView } from '../components/Planned.tsx'
import { AgeingList, AgeingSums, margin, measures, profitGroups, ProfitReport, ReportFiles } from '../components/ReportParts.tsx'
import { SalesByPlace } from '../components/SalesByPlace.tsx'
import { TeamScoreboard } from '../components/TeamScoreboard.tsx'
import { scoreVisitors } from '../components/teamScore.ts'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { customerFileHash } from './CustomerFilePage.tsx'
import { unitLabel } from './productView.ts'

const periods: Period[] = ['today', 'week', 'month', 'quarter']

// The advanced reports (design guide 4.27): sales, age of the debts, value of the stock, expiry, team, delivery and profit. Purchase prices and profit only for those who may see them.
export function AdvancedReportsPage({ admin, me, pages }: { admin: AdminApi; me: Me; pages: string[] }) {
  const [tab, setTab] = useState('sales')
  const [by, setBy] = useState<ProfitGroup>('product')
  const area = useRef<HTMLDivElement>(null)
  const costs = can(me, ...Permissions.costs)
  const debts = can(me, 'payments.read')
  const [period, setPeriod] = useState<Period>('month')
  const range = rangeOf(period, iraqToday())
  const { from, to } = range.now
  const issues = pages.includes('orders') || can(me, ...Permissions.warehouseWork)
  const tabs: [string, TextKey][] = [['sales', 'web.soon.repSales'], ...(debts ? [['ageing', 'web.soon.ageing'] as [string, TextKey]] : []), ['value', 'web.soon.repValue'], ['expiry', 'web.soon.repExpiry'], ['team', 'web.soon.repTeam'], ...(issues ? [['delivery', 'web.soon.repDelivery'] as [string, TextKey]] : []), ['profit', 'web.soon.repProfit']]
  const usesPeriod = ['sales', 'team', 'delivery', 'profit'].includes(tab)
  const kpis = useLoad(useCallback(async () => {
    const [now, before] = await Promise.all([admin.kpis(from, to, '', '', ''), admin.kpis(range.before.from, range.before.to, '', '', '')])
    return { from, to, now, before }
  }, [admin, from, to, range.before.from, range.before.to]))
  const report = kpis.data?.from === from && kpis.data.to === to ? kpis.data : null
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.tab.advancedReports')}>
        {usesPeriod && <select aria-label={t('web.dash.period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>{periods.map((p) => <option key={p} value={p}>{t(`web.dash.period.${p}`)}</option>)}</select>}
      </PageHead>
      <ReportFiles area={area} title={`${t('web.tab.advancedReports')} · ${t(tabs.find(([id]) => id === tab)![1])}`} name={`${tab}-${iraqToday()}`} />
      <div ref={area} className="space-y-6"><TabbedView name="advanced" label={t('web.tab.advancedReports')} value={tab} onChange={setTab} items={tabs.map(([id, label]) => ({ id, label: t(label) }))}>
        {usesPeriod && kpis.error && <p role="alert" className="text-sm text-red-700">{kpis.error}</p>}
        {tab === 'sales' && (
          <>
            {report && <SalesFigures admin={admin} costs={costs} from={from} to={to} now={report.now} before={report.before} />}
            <SalesByPlace admin={admin} filter={{ from, to, regionId: '', teamId: '', customerType: '' }} />
          </>
        )}
        {tab === 'ageing' && <AgeingReport admin={admin} />}
        {tab === 'value' && <StockValue admin={admin} costs={costs} />}
        {tab === 'expiry' && <div className="panel p-5 [&>section]:mt-0"><ExpiringStock admin={admin} /></div>}
        {tab === 'team' && report && <Team report={report.now} />}
        {tab === 'delivery' && report && (
          <>
            <Figures items={[
              { label: t('web.reports.delivery'), value: amount(report.now.total.counts.ordersDelivered), note: t('web.reports.of', { numerator: report.now.total.counts.ordersDelivered, denominator: report.now.total.counts.orders }) },
              { label: t('web.dash.failed'), value: amount(report.now.total.counts.ordersDeliveryFailed), note: t(`web.dash.period.${period}`) },
            ]} />
            <div className="panel p-5"><DeliveryIssues admin={admin} /></div>
          </>
        )}
        {tab === 'profit' && (costs ? (
          <>
            <div className="toolbar"><Field><select aria-label={t('web.soon.groupBy')} value={by} onChange={(e) => setBy(e.target.value as ProfitGroup)}>{profitGroups.map((g) => <option key={g} value={g}>{t(`web.biz.by.${g}`)}</option>)}</select></Field></div>
            <ProfitReport admin={admin} from={from} to={to} by={by} show={measures.map((m) => m.id)} />
          </>
        ) : <NoAccess text={t('web.biz.costsOnly')} />)}
      </TabbedView></div>
    </section>
  )
}

function AgeingReport({ admin }: { admin: AdminApi }) {
  const load = useLoad(useCallback(() => admin.receivablesAgeing(), [admin]))
  return (
    <>
      <Block title={t('web.soon.ageing')} hint={t('web.soon.ageingHint')}><LoadState load={{ ...load, data: load.data ? [load.data] : null }} />{load.data && <AgeingSums report={load.data} />}</Block>
      {load.data && <Block title={t('web.soon.allReceivables')} hint={t('web.soon.allReceivablesHint')}><AgeingList report={load.data} fileHref={customerFileHash} /></Block>}
    </>
  )
}

function SalesFigures({ admin, costs, from, to, now, before }: { admin: AdminApi; costs: boolean; from: string; to: string; now: KpiReport; before: KpiReport }) {
  const books = useLoad(useCallback(async () => {
    if (!costs) return null
    const [stock, profit] = await Promise.all([admin.stockValue(), admin.profitability(from, to, 'month')])
    return { stock, total: profit.total }
  }, [admin, costs, from, to]))
  const c = now.total.counts
  const sales = sumMoney(c.orderTotals)
  const main = sales[0]
  const change = main ? changePercent(main.total, sumMoney(before.total.counts.orderTotals).find((m) => m.currency === main.currency)?.total ?? 0) : null
  return (
    <Figures items={[
      { label: t('web.dash.kpiSales'), value: moneyList(sales), note: change !== null && <><bdi dir="ltr">{change > 0 ? '+' : ''}{change}%</bdi> {t('web.dash.vsBefore')}</> },
      { label: t('web.reports.paymentsReceived'), value: moneyList(sumMoney(c.paymentsConfirmed, c.paymentsWaiting)), note: `${t('web.reports.waiting')}: ${moneyList(sumMoney(c.paymentsWaiting))}` },
      ...(books.data ? [
        { label: t('web.soon.stockValue'), value: money(Math.round(books.data.stock.value), 'IQD') },
        { label: t('web.soon.margin'), value: margin(books.data.total.sales, books.data.total.profit) === null ? '—' : <bdi dir="ltr">{margin(books.data.total.sales, books.data.total.profit)}%</bdi>, note: `${t('web.soon.grossProfit')}: ${money(Math.round(books.data.total.profit), 'IQD')}` },
      ] : []),
    ]} />
  )
}

function StockValue({ admin, costs }: { admin: AdminApi; costs: boolean }) {
  const stock = useLoad(useCallback(async () => (await admin.warehouseStock()).filter((r) => r.counted), [admin]))
  const value = useLoad(useCallback(async () => (costs ? await admin.stockValue() : null), [admin, costs]))
  const of = new Map(value.data?.products.map((p) => [`${p.warehouseId} ${p.productId}`, p]))
  return (
    <Block title={t('web.soon.repValue')} hint={t(costs ? 'web.soon.valueHint' : 'web.biz.costsOnly')}>
      {value.error && <p role="alert" className="text-sm text-red-700">{value.error}</p>}
      {value.data && <p className="text-sm font-semibold">{t('web.biz.stockTotal', { amount: money(Math.round(value.data.value), 'IQD') })}</p>}
      {value.data && value.data.withoutCost > 0 && <p role="note" className="rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-800">{t('web.biz.noCost')}: {value.data.withoutCost}</p>}
      <LoadState load={stock} empty={t('web.stock.none')} />
      {stock.data && stock.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-sm" aria-label={t('web.soon.repValue')}>
          <thead><tr>{(['web.movements.product', 'web.movements.warehouse', 'web.orders.quantity', 'web.stock.damaged', ...(costs ? ['web.soon.unitCost', 'web.soon.stockValue'] as const : [])] as const).map((k) => <th key={k}>{t(k)}</th>)}</tr></thead>
          <tbody>{stock.data.map((r) => {
            const cost = of.get(`${r.warehouseId} ${r.productId}`)
            return <tr key={`${r.warehouseId}-${r.productId}`}><td>{r.productCode} · {r.productName}</td><td>{r.warehouseName}</td><td>{amount(r.quantity)} {unitLabel(r.unit)}</td><td>{amount(r.damaged ?? 0)}</td>
              {costs && <><td>{cost?.average != null ? amount(Math.round(cost.average * 100) / 100) : '—'}</td><td>{cost?.value != null ? amount(Math.round(cost.value)) : '—'}</td></>}</tr>
          })}</tbody>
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
