import { Field } from '../components/Field.tsx'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { PageHead } from '../components/PageHead.tsx'
import { Empty, Skeleton } from '../components/States.tsx'
import { Views, type View } from '../components/Tabs.tsx'
import { AdminApi, errorMessage, iraqToday, type KpiReport, type KpiRow, type Region, type Team } from '../api/admin.ts'
import { isolate } from '../components/when.ts'
import { downloadText } from '../components/download.ts'
import { kpiCsv } from '../components/reportCsv.ts'
import { KpiCompareView } from '../components/KpiCompareView.tsx'
import { SavedReports } from '../components/SavedReports.tsx'
import { t, type TextKey } from '../i18n.ts'
import { SalesByPlace } from '../components/SalesByPlace.tsx'
import { NewCustomersReportView } from '../components/NewCustomersReport.tsx'
import { VisitImpactReport } from '../components/VisitImpactReport.tsx'
import { VisitCountsReport } from '../components/VisitCountsReport.tsx'
import { VisitListReport } from '../components/VisitListReport.tsx'
import { TeamScoreboard } from '../components/TeamScoreboard.tsx'

const customerTypes = ['Pharmacy', 'Doctor', 'Wholesaler']
const percent = (value: number | null) => (value === null ? t('web.reports.noValue') : `${value}%`)
const money = (row: KpiRow) => row.counts.orderTotals.map((x) => `${x.total.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${x.currency}`).join(' · ')
// Money lists per currency (step 5.73); a result saved before they existed has none.
const moneyOf = (list?: { currency: string; total: number }[] | null) => (list ?? []).map((x) => `${x.total.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${x.currency}`).join(' · ') || '0'
const monthStart = () => `${iraqToday().slice(0, 8)}01`

// Reports and KPIs (plan step 2.12, PRD §10): a day range (Iraq days), region, team and customer type; the total, a row per user, and alerts by kind. Every number is a
// numerator over a denominator written in docs/KPI.md; nothing to measure shows "—", never 0 %. The download is the same table as a CSV file.
export function ReportsPage({ admin }: { admin: AdminApi }) {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(iraqToday())
  const [region, setRegion] = useState('')
  const [team, setTeam] = useState('')
  const [type, setType] = useState('')
  const [regions, setRegions] = useState<Region[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [report, setReport] = useState<KpiReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    admin.regions().then(setRegions, () => setRegions([]))
    admin.teams().then(setTeams, () => setTeams([]))
  }, [admin])

  const load = useCallback(() => {
    let active = true
    admin.kpis(from, to, region, team, type).then(
      (r) => active && (setReport(r), setError(null)),
      (e: unknown) => active && setError(errorMessage(e)),
    )
    return () => {
      active = false
    }
  }, [admin, from, to, region, team, type])
  useEffect(() => load(), [load])

  const [tab, setTab] = useState('summary')
  const total = report?.total
  const cards: { label: TextKey; value: string; basis: string }[] = total
    ? [
        { label: 'web.reports.completion', value: percent(total.rates.visitCompletion), basis: t('web.reports.of', { numerator: total.counts.visitsCompleted, denominator: total.counts.visitsPlanned }) },
        { label: 'web.reports.failure', value: percent(total.rates.visitFailure), basis: t('web.reports.of', { numerator: total.counts.visitsFailed, denominator: total.counts.visitsPlanned }) },
        { label: 'web.reports.delay', value: percent(total.rates.delay), basis: t('web.reports.of', { numerator: total.counts.delayedVisits, denominator: total.counts.delayBase }) },
        { label: 'web.reports.newCustomers', value: String(total.counts.newCustomers), basis: `${total.counts.approvedNewCustomers} ${t('web.reports.approved')}` },
        { label: 'web.reports.orders', value: String(total.counts.orders), basis: money(total) },
        { label: 'web.reports.delivery', value: percent(total.rates.orderDelivery), basis: t('web.reports.of', { numerator: total.counts.ordersDelivered, denominator: total.counts.ordersDelivered + total.counts.ordersDeliveryFailed }) },
        { label: 'web.reports.followups', value: percent(total.rates.followUpOverdue), basis: t('web.reports.of', { numerator: total.counts.followUpsOverdue, denominator: total.counts.followUpBase }) },
        { label: 'web.reports.samples', value: String(total.counts.samples ?? 0), basis: '' },
        { label: 'web.reports.paymentsReceived', value: moneyOf(total.counts.paymentsConfirmed), basis: `${t('web.reports.waiting')}: ${moneyOf(total.counts.paymentsWaiting)}` },
        { label: 'web.reports.returnsApproved', value: String(total.counts.returnsApproved ?? 0), basis: moneyOf(total.counts.returnTotals) },
        { label: 'web.reports.netSales', value: moneyOf(total.counts.netSales ?? total.counts.orderTotals), basis: t('web.reports.netSalesBasis') },
      ]
    : []

  const filter = { from, to, regionId: region, teamId: team, customerType: type }
  const users = (report?.users ?? []).map((r) => ({ id: r.userId, email: r.email }))
  // Nobody to report on: every report of people says so; the comparison of one person and the saved reports have their own data.
  const withPeople = (content: (r: KpiReport) => ReactNode) => () => {
    if (!report) return error ? null : <Skeleton />
    return report.users.length === 0 ? <Empty text={t('web.reports.none')} /> : content(report)
  }
  const views: View[] = [
    { id: 'summary', label: t('web.reports.tabSummary'), content: withPeople((r) => (
      <>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {cards.map((c) => (
            <li key={c.label} className="panel min-w-0 p-5">
              <div className="text-sm text-slate-600">{t(c.label)}</div>
              <div className="mt-1 text-2xl font-semibold break-words">{c.value}</div>
              <div className="mt-1 text-xs text-slate-600">{c.basis}</div>
            </li>
          ))}
        </ul>
        <TeamScoreboard users={r.users} />
      </>
    )) },
    { id: 'people', label: t('web.reports.byUser'), content: withPeople((report) => (
      <>
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.reports.user')}</th>
              <th>{t('web.reports.completion')}</th>
              <th>{t('web.reports.failure')}</th>
              <th>{t('web.reports.delay')}</th>
              <th>{t('web.reports.newCustomers')}</th>
              <th>{t('web.reports.orders')}</th>
              <th>{t('web.reports.delivery')}</th>
              <th>{t('web.reports.followups')}</th>
              <th>{t('web.reports.samples')}</th>
              <th>{t('web.reports.paymentsReceived')}</th>
              <th>{t('web.reports.returnsApproved')}</th>
              <th>{t('web.reports.netSales')}</th>
            </tr>
          </thead>
          <tbody>
            {[...report.users, report.total].map((r, i) => {
              const last = i === report.users.length
              return (
                <tr key={last ? 'total' : r.userId} className={`border-b ${last ? 'font-semibold' : ''}`}>
                  <td className="py-2">{last ? t('web.reports.total') : `${r.email ?? r.userId}${r.teamName ? ` · ${r.teamName}` : ''}`}</td>
                  <td>
                    {percent(r.rates.visitCompletion)} ({r.counts.visitsCompleted}/{r.counts.visitsPlanned})
                  </td>
                  <td>
                    {percent(r.rates.visitFailure)} ({r.counts.visitsFailed}/{r.counts.visitsPlanned})
                  </td>
                  <td>
                    {percent(r.rates.delay)} ({r.counts.delayedVisits}/{r.counts.delayBase})
                  </td>
                  <td>
                    {r.counts.newCustomers} ({r.counts.approvedNewCustomers} {t('web.reports.approved')})
                  </td>
                  <td>
                    {r.counts.orders}
                    <div className="text-xs font-normal text-slate-600">{money(r)}</div>
                  </td>
                  <td>
                    {percent(r.rates.orderDelivery)} ({r.counts.ordersDelivered}/{r.counts.ordersDelivered + r.counts.ordersDeliveryFailed})
                  </td>
                  <td>
                    {percent(r.rates.followUpOverdue)} ({r.counts.followUpsOverdue}/{r.counts.followUpBase})
                  </td>
                  <td>{r.counts.samples ?? 0}</td>
                  <td>
                    {moneyOf(r.counts.paymentsConfirmed)}
                    {(r.counts.paymentsWaiting?.length ?? 0) > 0 && <div className="text-xs font-normal text-slate-600">{t('web.reports.waiting')}: {moneyOf(r.counts.paymentsWaiting)}</div>}
                  </td>
                  <td>
                    {r.counts.returnsApproved ?? 0}
                    {(r.counts.returnTotals?.length ?? 0) > 0 && <div className="text-xs font-normal text-slate-600">{moneyOf(r.counts.returnTotals)}</div>}
                  </td>
                  <td>{moneyOf(r.counts.netSales ?? r.counts.orderTotals)}</td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      </>
    )) },
    { id: 'sales', label: t('web.reports.tabSales'), content: withPeople(() => <SalesByPlace admin={admin} filter={filter} />) },
    { id: 'visits', label: t('web.reports.tabVisits'), content: withPeople(() => (
      <>
        <VisitListReport admin={admin} users={users} filter={filter} />
        <VisitCountsReport admin={admin} filter={filter} />
        <VisitImpactReport admin={admin} filter={filter} />
      </>
    )) },
    { id: 'customers', label: t('web.reports.newCustomers'), content: withPeople(() => <NewCustomersReportView admin={admin} users={users} filter={{ regionId: region, teamId: team }} />) },
    { id: 'alerts', label: t('web.reports.alerts'), content: withPeople((report) => report.alerts.length === 0 ? <Empty text={t('web.alerts.none')} /> : (
      <>
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.alerts.kind')}</th>
              <th>{t('web.reports.alertTotal')}</th>
              <th>{t('web.reports.alertHandled')}</th>
              <th>{t('web.alerts.outcome.valid')}</th>
              <th>{t('web.alerts.outcome.suspicious')}</th>
              <th>{t('web.alerts.outcome.fraud')}</th>
            </tr>
          </thead>
          <tbody>
            {report.alerts.map((a) => (
              <tr key={a.kind} className="border-b">
                <td className="py-2">{t(`web.alerts.kind.${a.kind}` as TextKey)}</td>
                <td>{a.total}</td>
                <td>{a.handled}</td>
                <td>{a.valid}</td>
                <td>{a.suspicious}</td>
                <td>{a.fraud}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </>
    )) },
    { id: 'compare', label: t('web.reports.tabCompare'), content: () => <KpiCompareView admin={admin} /> },
    { id: 'saved', label: t('web.saved.title'), content: () => <SavedReports admin={admin} filter={filter} onOpen={(r) => (setReport(r), setError(null), setTab('summary'))} /> },
  ]

  return (
    <section className="space-y-6 p-6 text-sm">
      <PageHead title={t('web.reports.title')}>
        {report && report.users.length > 0 && (
          <button className="tool-button" onClick={() => downloadText(`kpis-${report.from}-${report.to}.csv`, kpiCsv(report.users, report.total), 'text/csv;charset=utf-8')}>
            <Download className="size-4" aria-hidden="true" />{t('web.reports.download')}
          </button>
        )}
      </PageHead>
      <div className="panel grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5">
        <Field><input type="date" aria-label={t('web.reports.from')} max={to} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <Field><input type="date" aria-label={t('web.reports.to')} min={from} max={iraqToday()} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
        <Field><select aria-label={t('web.reports.region')} value={region} onChange={(e) => setRegion(e.target.value)}>
          <option value="">{t('web.reports.all')}</option>
          {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select></Field>
        <Field><select aria-label={t('web.reports.team')} value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">{t('web.reports.all')}</option>
          {teams.filter((x) => !region || x.regionId === region).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select></Field>
        <Field><select aria-label={t('web.reports.customerType')} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">{t('web.reports.all')}</option>
          {customerTypes.map((c) => <option key={c} value={c}>{t(`app.type.${c.toLowerCase()}` as TextKey)}</option>)}
        </select></Field>
        <p className="text-xs text-slate-600 sm:col-span-2 lg:col-span-5">{report && <strong>{t('web.reports.shown', { from: isolate(report.from), to: isolate(report.to) })} </strong>}{t('web.reports.definitions')}</p>
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <Views name="reports" label={t('web.reports.title')} items={views} value={tab} onChange={setTab} />
    </section>
  )
}
