import { useCallback, useState } from 'react'
import { iraqToday, type AdminApi, type KpiReport } from '../api/admin.ts'
import { averageOrder, compareBars, returnRate } from '../components/biData.ts'
import { changePercent, rangeOf, sumMoney, type Period } from '../components/dashboardData.ts'
import { Field } from '../components/Field.tsx'
import { KpiCompareView } from '../components/KpiCompareView.tsx'
import { amount, money, moneyList } from '../components/money.ts'
import { Block, DeadFields, Figures, NotYet, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { SavedReports } from '../components/SavedReports.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t } from '../i18n.ts'

const periods: Period[] = ['week', 'month', 'quarter']
const customerTypes = ['Pharmacy', 'Doctor', 'Wholesaler']
type By = 'province' | 'city' | 'warehouse'

// Business intelligence (design guide 4.29): this period beside the one before, from the existing reports, and the saved reports. Margin, days to collect and free grouping have no server side.
export function BiPage({ admin }: { admin: AdminApi }) {
  const [tab, setTab] = useState('compare')
  const [period, setPeriod] = useState<Period>('month')
  const [region, setRegion] = useState('')
  const [type, setType] = useState('')
  const regions = useLoad(useCallback(() => admin.regions().catch(() => []), [admin]))   // without them the filter only offers "all"
  const { from, to } = rangeOf(period, iraqToday()).now
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.bi')} missing={t('web.soon.bi')} />
      <div className="toolbar">
        <Field><select aria-label={t('web.dash.period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>{periods.map((p) => <option key={p} value={p}>{t(`web.dash.period.${p}`)}</option>)}</select></Field>
        <Field><select aria-label={t('web.reports.region')} value={region} onChange={(e) => setRegion(e.target.value)}><option value="">{t('web.reports.all')}</option>{regions.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        <Field><select aria-label={t('web.reports.customerType')} value={type} onChange={(e) => setType(e.target.value)}><option value="">{t('web.reports.all')}</option>{customerTypes.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
        <Field><select aria-label={t('web.soon.productLine')} disabled title={t('web.soon.noServer')}><option>—</option></select></Field>
      </div>
      <TabbedView name="bi" label={t('web.tab.bi')} value={tab} onChange={setTab} items={[{ id: 'compare', label: t('web.soon.biCompare') }, { id: 'builder', label: t('web.soon.biBuilder') }]}>
        {tab === 'compare' && <><Compare admin={admin} period={period} region={region} type={type} /><div className="panel p-5"><KpiCompareView admin={admin} /></div></>}
        {tab === 'builder' && <Builder admin={admin} filter={{ from, to, regionId: region, teamId: '', customerType: type }} />}
      </TabbedView>
    </section>
  )
}

function Compare({ admin, period, region, type }: { admin: AdminApi; period: Period; region: string; type: string }) {
  const [by, setBy] = useState<By>('province')
  const [currency, setCurrency] = useState('IQD')
  const { now, before } = rangeOf(period, iraqToday())
  const kpis = useLoad(useCallback(async () => {
    const [a, b] = await Promise.all([admin.kpis(now.from, now.to, region, '', type), admin.kpis(before.from, before.to, region, '', type)])
    return { now: a.total.counts, before: b.total.counts }
  }, [admin, now.from, now.to, before.from, before.to, region, type]))
  const sales = useLoad(useCallback(() => Promise.all([admin.salesReport(now.from, now.to, by, region, '', type), admin.salesReport(before.from, before.to, by, region, '', type)]), [admin, now.from, now.to, before.from, before.to, by, region, type]))
  const c = kpis.data
  const net = c && sumMoney(c.now.netSales ?? c.now.orderTotals)
  const netBefore = c && sumMoney(c.before.netSales ?? c.before.orderTotals)
  const change = net?.[0] ? changePercent(net[0].total, netBefore?.find((m) => m.currency === net[0]!.currency)?.total ?? 0) : null
  const average = c && averageOrder(c.now)
  const rate = c && returnRate(c.now, currency)
  const rateBefore = c && returnRate(c.before, currency)
  const bars = sales.data ? compareBars(sales.data[0], sales.data[1], currency) : null
  const top = Math.max(1, ...(bars ?? []).flatMap((b) => [b.now, b.before]))
  const width = (value: number) => `${Math.max(0, (value / top) * 100)}%`
  return (
    <>
      {(kpis.error ?? sales.error) && <p role="alert" className="text-sm text-red-700">{kpis.error ?? sales.error}</p>}
      {c && (
        <Figures items={[
          { label: t('web.reports.netSales'), value: moneyList(net!), note: change === null ? t('web.soon.noCompare') : <><bdi dir="ltr">{change > 0 ? '+' : ''}{change}%</bdi> {t('web.dash.vsBefore')}</> },
          { label: t('web.soon.averageOrder'), value: average ? money(Math.round(average.total * 100) / 100, average.currency) : '—', note: average ? t('web.soon.averageHint') : t('web.soon.averageMixed') },
          { label: `${t('web.soon.returnRate')} · ${currency}`, value: rate === null ? '—' : <bdi>{rate}%</bdi>, note: rateBefore === null ? t('web.soon.noCompare') : <>{t('web.soon.beforePeriod')}: <bdi>{rateBefore}%</bdi></> },
          { label: t('web.soon.daysToCollect') },
        ]} />
      )}
      <Block title={t('web.soon.salesBars')} hint={`${now.from} – ${now.to} / ${before.from} – ${before.to}`} end={
        <div className="flex flex-wrap gap-2 text-sm">
          <select aria-label={t('web.reports.salesBy')} value={by} onChange={(e) => setBy(e.target.value as By)}><option value="province">{t('web.reports.byProvince')}</option><option value="city">{t('web.reports.byCity')}</option><option value="warehouse">{t('web.reports.byWarehouse')}</option></select>
          <select aria-label={t('web.daily.currency')} value={currency} onChange={(e) => setCurrency(e.target.value)}><option>IQD</option><option>USD</option></select>
        </div>
      }>
        <div className="flex flex-wrap gap-4 text-xs text-slate-600">
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chart-1" />{t('web.soon.thisPeriod')}</span>
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-slate-400" />{t('web.soon.beforePeriod')}</span>
        </div>
        {bars?.length === 0 && <p className="text-sm text-slate-600">{t('web.reports.none')}</p>}
        <ul className="space-y-4">
          {bars?.map((b) => (
            <li key={b.key} className="text-sm">
              <div className="mb-1 flex flex-wrap justify-between gap-x-4"><span className="font-medium">{b.name ?? t('web.reports.noPlace')}</span><span>{money(b.now, currency)} <span className="text-xs text-slate-600">({t('web.soon.beforePeriod')}: {amount(b.before)})</span></span></div>
              <div className="space-y-0.5 rounded bg-slate-100" aria-hidden="true"><div className="h-2.5 rounded-e bg-chart-1" style={{ width: width(b.now) }} /><div className="h-1.5 rounded-e bg-slate-400" style={{ width: width(b.before) }} /></div>
            </li>
          ))}
        </ul>
      </Block>
    </>
  )
}

function Builder({ admin, filter }: { admin: AdminApi; filter: { from: string; to: string; regionId: string; teamId: string; customerType: string } }) {
  const [result, setResult] = useState<KpiReport | null>(null)
  const filterText = (['web.reports.region', 'web.reports.team', 'web.reports.customerType'] as const).map((k) => `${t(k)}: ${t('web.reports.all')}`).join(' · ')   // this page has no such filters
  return (
    <div className="grid items-start gap-5 lg:grid-cols-12">
      <div className="min-w-0 space-y-5 lg:col-span-4">
        <Block title={t('web.soon.freeBuilder')} hint={t('web.soon.freeBuilderHint')}>
          <DeadFields label={t('web.soon.freeBuilder')} fields={[{ label: 'web.soon.groupBy', kind: 'select' }, { label: 'web.soon.measures', kind: 'select' }]} />
          <NotYet labels={[t('web.saved.run')]} />
        </Block>
      </div>
      <div className="min-w-0 space-y-5 lg:col-span-8">
        <SavedReports admin={admin} filter={filter} filterText={filterText} onOpen={setResult} />
        {result && (
          <Block title={`${result.from} – ${result.to}`}>
            <div className="table-scroll"><table className="w-full text-sm">
              <thead><tr>{(['web.reports.user', 'web.reports.orders', 'web.reports.netSales', 'web.reports.paymentsReceived'] as const).map((k) => <th key={k}>{t(k)}</th>)}</tr></thead>
              <tbody>{[...result.users, result.total].map((u, i) => <tr key={i} className={i === result.users.length ? 'font-semibold' : ''}><td>{i === result.users.length ? t('web.reports.total') : <bdi>{u.email ?? u.userId}</bdi>}</td><td>{u.counts.orders}</td><td>{moneyList(sumMoney(u.counts.netSales ?? u.counts.orderTotals))}</td><td>{moneyList(sumMoney(u.counts.paymentsConfirmed))}</td></tr>)}</tbody>
            </table></div>
          </Block>
        )}
      </div>
    </div>
  )
}
