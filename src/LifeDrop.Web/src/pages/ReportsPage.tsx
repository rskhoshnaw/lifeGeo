import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AlarmClock, Banknote, CircleCheck, CircleX, Download, FlaskConical, ListChecks, ShoppingCart, Truck, Undo2, UserPlus, Wallet, type LucideIcon } from 'lucide-react'
import { AdminApi, errorMessage, iraqToday, type KpiReport, type KpiRow, type Me, type Region, type Team } from '../api/admin.ts'
import { sumMoney } from '../components/dashboardData.ts'
import { downloadText } from '../components/download.ts'
import { Field } from '../components/Field.tsx'
import { KpiCard, MoneyValue } from '../components/KpiCard.tsx'
import { KpiCompareView } from '../components/KpiCompareView.tsx'
import { NewCustomersReportView } from '../components/NewCustomersReport.tsx'
import { Card, PageHead } from '../components/PageHead.tsx'
import { kpiCsv } from '../components/reportCsv.ts'
import { Commissions } from '../components/Commissions.tsx'
import { SalesDetailReport } from '../components/SalesDetailReport.tsx'
import { SalesByPlace } from '../components/SalesByPlace.tsx'
import { SavedReports } from '../components/SavedReports.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { TeamCompare } from '../components/TeamCompare.tsx'
import { TeamScoreboard } from '../components/TeamScoreboard.tsx'
import { VisitCountsReport } from '../components/VisitCountsReport.tsx'
import { VisitImpactReport } from '../components/VisitImpactReport.tsx'
import { VisitListReport } from '../components/VisitListReport.tsx'
import { t, type TextKey } from '../i18n.ts'

type View = 'overview' | 'sales' | 'visits' | 'team' | 'compare' | 'saved' | 'commission'
const customerTypes = ['Pharmacy', 'Doctor', 'Wholesaler']
const typeName = (type: string) => t(`app.type.${type.toLowerCase()}` as TextKey)
const percent = (value: number | null) => (value === null ? t('web.reports.noValue') : `${value}%`)
const moneyText = (list?: { currency: string; total: number }[] | null) => (list ?? []).map((x) => `${x.total.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${x.currency}`).join(' · ') || '0'
// Money lists per currency (step 5.73); a result saved before they existed has none. The isolate keeps each number beside its own currency in a right-to-left page.
const Money = ({ list }: { list?: { currency: string; total: number }[] | null }) => <bdi dir="ltr">{moneyText(list)}</bdi>
const monthStart = () => `${iraqToday().slice(0, 8)}01`

// Reports and KPIs (plan step 2.12, PRD §10): a day range (Iraq days), region, team and customer type; the total, a row per user, and alerts by kind. Every number is a
// numerator over a denominator written in docs/KPI.md; nothing to measure shows "—", never 0 %. The download is the same table as a CSV file.
// The parts are tabs (step 5.144). A part loads when it is opened first and then stays, so its own filters are kept while the reader moves between the tabs.
export function ReportsPage({ admin, me }: { admin: AdminApi; me: Me }) {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(iraqToday())
  const [region, setRegion] = useState('')
  const [team, setTeam] = useState('')
  const [type, setType] = useState('')
  const [regions, setRegions] = useState<Region[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [report, setReport] = useState<KpiReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View>('overview')
  const [opened, setOpened] = useState<View[]>(['overview'])
  const [fromSaved, setFromSaved] = useState(false)   // the overview shows the result of a saved report, not the filters above it

  useEffect(() => {
    admin.regions().then(setRegions, () => setRegions([]))
    admin.teams().then(setTeams, () => setTeams([]))
  }, [admin])

  const load = useCallback(() => {
    let active = true
    admin.kpis(from, to, region, team, type).then(
      (r) => active && (setReport(r), setFromSaved(false), setError(null)),
      (e: unknown) => active && setError(errorMessage(e)),
    )
    return () => {
      active = false
    }
  }, [admin, from, to, region, team, type])
  useEffect(() => load(), [load])

  const show = (next: View) => {
    setView(next)
    setOpened((all) => (all.includes(next) ? all : [...all, next]))
  }
  const openSaved = (result: KpiReport) => {
    setReport(result)
    setFromSaved(true)
    setError(null)
    show('overview')
  }

  const filter = { from, to, regionId: region, teamId: team, customerType: type }
  const users = report?.users ?? []
  const people = users.map((r) => ({ id: r.userId, email: r.email }))
  const all = t('web.reports.all')
  const filterText = [
    `${t('web.reports.region')}: ${regions.find((r) => r.id === region)?.name ?? all}`,
    `${t('web.reports.team')}: ${teams.find((x) => x.id === team)?.name ?? all}`,
    `${t('web.reports.customerType')}: ${type ? typeName(type) : all}`,
  ].join(' · ')
  const empty = report && users.length === 0 && <p className="panel p-6 text-slate-600">{t('web.reports.none')}</p>
  // needsData: the part is about the users of the report, so without any there is nothing to ask the server for.
  const part = (id: View, children: ReactNode, needsData = true) => opened.includes(id) && <TabPanel name="reports" id={id} active={view === id} className="space-y-6">{needsData && users.length === 0 ? empty : children}</TabPanel>

  return (
    <section className="space-y-5 p-4 lg:p-6">
      <PageHead title={t('web.reports.title')} note={t('web.reports.definitions')} />
      <Tabs name="reports" label={t('web.reports.views')} value={view} onChange={(id) => show(id as View)} items={[
        { id: 'overview', label: t('web.c360.overview') },
        { id: 'sales', label: t('web.nav.sales') },
        { id: 'visits', label: t('web.tab.visits') },
        { id: 'team', label: t('web.reports.team') },
        { id: 'commission', label: t('web.commission.title') },
        { id: 'compare', label: t('web.reports.viewCompare') },
        { id: 'saved', label: t('web.saved.title') },
      ]} />
      {view !== 'compare' && view !== 'commission' && (
        <div className="toolbar">
          <Field><input type="date" aria-label={t('web.reports.from')} max={to} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
          <Field><input type="date" aria-label={t('web.reports.to')} min={from} max={iraqToday()} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
          <Field><select aria-label={t('web.reports.region')} value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">{all}</option>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></Field>
          <Field><select aria-label={t('web.reports.team')} value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="">{all}</option>
            {teams.filter((x) => !region || x.regionId === region).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select></Field>
          <Field><select aria-label={t('web.reports.customerType')} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">{all}</option>
            {customerTypes.map((c) => <option key={c} value={c}>{typeName(c)}</option>)}
          </select></Field>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {report && fromSaved && view === 'overview' && (
        <div role="status" className="tile flex flex-wrap items-center justify-between gap-3 text-sm">
          <span><strong>{t('web.reports.savedResult')}</strong> · <bdi dir="ltr">{report.from} – {report.to}</bdi></span>
          <button className="rounded border px-3 py-1" onClick={() => void load()}>{t('web.reports.backToFilters')}</button>
        </div>
      )}
      {part('overview', report && <Overview report={report} />)}
      {part('sales', <><SalesByPlace admin={admin} filter={filter} /><SalesDetailReport admin={admin} filter={filter} /></>)}
      {part('commission', <Commissions admin={admin} me={me} />, false)}
      {part('visits', (
        <>
          <VisitListReport admin={admin} users={people} filter={filter} />
          <VisitCountsReport admin={admin} filter={filter} />
          <VisitImpactReport admin={admin} filter={filter} />
        </>
      ))}
      {part('team', (
        <>
          <TeamScoreboard users={users} />
          {report && <TeamCompare users={users} total={report.total} />}
          <NewCustomersReportView admin={admin} users={people} filter={{ regionId: region, teamId: team }} />
        </>
      ))}
      {part('compare', <KpiCompareView admin={admin} />, false)}
      {part('saved', <SavedReports admin={admin} filter={filter} filterText={filterText} onOpen={openSaved} />, false)}
    </section>
  )
}

const Small = ({ children }: { children: ReactNode }) => <span className="block text-xs font-normal text-slate-600">{children}</span>
// A rate with what it is made of below it.
const Rate = ({ rate, part, of }: { rate: number | null; part: number; of: number }) => <>{percent(rate)}<Small><bdi dir="ltr">{part}/{of}</bdi></Small></>

// The totals as cards, a row per user, and the alerts of the same days by kind.
function Overview({ report }: { report: KpiReport }) {
  const { counts, rates } = report.total
  const of = (numerator: number, denominator: number) => t('web.reports.of', { numerator, denominator })
  const card = (label: TextKey, icon: LucideIcon, tone: 'brand' | 'info' | 'good' | 'bad', value: ReactNode, start?: ReactNode) => <KpiCard key={label} label={t(label)} icon={icon} tone={tone} value={value} start={start} />
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {card('web.reports.netSales', Banknote, 'brand', <MoneyValue list={sumMoney(counts.netSales ?? counts.orderTotals)} />, t('web.reports.netSalesBasis'))}
        {card('web.reports.orders', ShoppingCart, 'info', counts.orders, <Money list={counts.orderTotals} />)}
        {card('web.reports.paymentsReceived', Wallet, 'good', <MoneyValue list={sumMoney(counts.paymentsConfirmed)} />, <>{t('web.reports.waiting')}: <Money list={counts.paymentsWaiting} /></>)}
        {card('web.reports.returnsApproved', Undo2, 'bad', counts.returnsApproved ?? 0, <Money list={counts.returnTotals} />)}
        {card('web.reports.completion', CircleCheck, 'good', percent(rates.visitCompletion), of(counts.visitsCompleted, counts.visitsPlanned))}
        {card('web.reports.failure', CircleX, 'bad', percent(rates.visitFailure), of(counts.visitsFailed, counts.visitsPlanned))}
        {card('web.reports.delay', AlarmClock, 'bad', percent(rates.delay), of(counts.delayedVisits, counts.delayBase))}
        {card('web.reports.delivery', Truck, 'good', percent(rates.orderDelivery), of(counts.ordersDelivered, counts.ordersDelivered + counts.ordersDeliveryFailed))}
        {card('web.reports.followups', ListChecks, 'bad', percent(rates.followUpOverdue), of(counts.followUpsOverdue, counts.followUpBase))}
        {card('web.reports.newCustomers', UserPlus, 'info', counts.newCustomers, `${counts.approvedNewCustomers} ${t('web.reports.approved')}`)}
        {card('web.reports.samples', FlaskConical, 'brand', counts.samples ?? 0)}
      </div>
      <Card
        title={t('web.reports.byUser')}
        note={<bdi dir="ltr">{report.from} – {report.to}</bdi>}
        actions={(
          <button className="tool-button" onClick={() => downloadText(`kpis-${report.from}-${report.to}.csv`, kpiCsv(report.users, report.total), 'text/csv;charset=utf-8')}>
            <Download className="size-4" aria-hidden="true" />{t('web.reports.download')}
          </button>
        )}
      >
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr>
              <th>{t('web.reports.user')}</th>
              <th>{t('web.reports.netSales')}</th>
              <th>{t('web.reports.orders')}</th>
              <th>{t('web.reports.paymentsReceived')}</th>
              <th>{t('web.reports.returnsApproved')}</th>
              <th>{t('web.reports.completion')}</th>
              <th>{t('web.reports.failure')}</th>
              <th>{t('web.reports.delay')}</th>
              <th>{t('web.reports.delivery')}</th>
              <th>{t('web.reports.followups')}</th>
              <th>{t('web.reports.newCustomers')}</th>
              <th>{t('web.reports.samples')}</th>
            </tr>
          </thead>
          <tbody>
            {report.users.map((r) => <UserRow key={r.userId} row={r} name={<>{r.email ?? r.userId}{r.teamName && <Small>{r.teamName}</Small>}</>} />)}
            <UserRow row={report.total} name={t('web.reports.total')} total />
          </tbody>
        </table></div>
      </Card>
      {report.alerts.length > 0 && (
        <Card title={t('web.reports.alerts')}>
          <div className="table-scroll"><table className="w-full text-start text-sm">
            <thead>
              <tr>
                <th>{t('web.alerts.kind')}</th>
                <th>{t('web.reports.alertTotal')}</th>
                <th>{t('web.reports.alertHandled')}</th>
                <th>{t('web.alerts.outcome.valid')}</th>
                <th>{t('web.alerts.outcome.suspicious')}</th>
                <th>{t('web.alerts.outcome.fraud')}</th>
              </tr>
            </thead>
            <tbody>
              {report.alerts.map((a) => (
                <tr key={a.kind}>
                  <td>{t(`web.alerts.kind.${a.kind}` as TextKey)}</td>
                  <td>{a.total}</td>
                  <td>{a.handled}</td>
                  <td>{a.valid}</td>
                  <td>{a.suspicious}</td>
                  <td>{a.fraud}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>
      )}
    </>
  )
}

function UserRow({ row: { counts: c, rates }, name, total = false }: { row: KpiRow; name: ReactNode; total?: boolean }) {
  return (
    <tr className={`[&>td]:whitespace-nowrap ${total ? 'bg-slate-100 font-semibold' : ''}`}>
      <td>{name}</td>
      <td><Money list={c.netSales ?? c.orderTotals} /></td>
      <td>{c.orders}<Small><Money list={c.orderTotals} /></Small></td>
      <td>
        <Money list={c.paymentsConfirmed} />
        {(c.paymentsWaiting?.length ?? 0) > 0 && <Small>{t('web.reports.waiting')}: <Money list={c.paymentsWaiting} /></Small>}
      </td>
      <td>{c.returnsApproved ?? 0}{(c.returnTotals?.length ?? 0) > 0 && <Small><Money list={c.returnTotals} /></Small>}</td>
      <td><Rate rate={rates.visitCompletion} part={c.visitsCompleted} of={c.visitsPlanned} /></td>
      <td><Rate rate={rates.visitFailure} part={c.visitsFailed} of={c.visitsPlanned} /></td>
      <td><Rate rate={rates.delay} part={c.delayedVisits} of={c.delayBase} /></td>
      <td><Rate rate={rates.orderDelivery} part={c.ordersDelivered} of={c.ordersDelivered + c.ordersDeliveryFailed} /></td>
      <td><Rate rate={rates.followUpOverdue} part={c.followUpsOverdue} of={c.followUpBase} /></td>
      <td>{c.newCustomers}<Small>{c.approvedNewCustomers} {t('web.reports.approved')}</Small></td>
      <td>{c.samples ?? 0}</td>
    </tr>
  )
}
