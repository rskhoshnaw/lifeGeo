import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Banknote, BellRing, MapPinned, Package, Plus, RefreshCw, ShoppingCart, Wallet, type LucideIcon } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { ApprovalQueue } from '../components/ApprovalQueue.tsx'
import { addDays, changePercent, expired, lowStock, rangeOf, sumMoney, topProducts, trendOf, type Money, type Period } from '../components/dashboardData.ts'
import { LiveTeam } from '../components/LiveTeam.tsx'
import { FormModal } from '../components/Modal.tsx'
import { TrendChart } from '../components/TrendChart.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t } from '../i18n.ts'
import { NewOrderForm } from './OrdersPage.tsx'
import { unitLabel } from './productView.ts'

export const dashboardRefreshMs = 300_000
export const liveRefreshMs = 30_000   // the positions, as often as on the live map page
const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })
const periods: Period[] = ['today', 'week', 'month', 'quarter']

type Tone = 'brand' | 'info' | 'good' | 'bad'
const wells: Record<Tone, string> = { brand: 'bg-brand-50 text-brand-700', info: 'bg-blue-100 text-blue-700', good: 'bg-green-100 text-green-800', bad: 'bg-red-100 text-red-700' }

function KpiCard({ label, icon: Icon, tone, value, start, end, error, onOpen }: { label: string; icon: LucideIcon; tone: Tone; value: ReactNode; start?: ReactNode; end?: ReactNode; error?: string | null; onOpen?: () => void }) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm text-slate-600">{label}</span>
        <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${wells[tone]}`}><Icon className="size-5" strokeWidth={1.75} aria-hidden="true" /></span>
      </span>
      <span className="block text-2xl font-bold leading-tight text-slate-900">{value}</span>
      <span className="mt-auto flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-600">{error ? <span role="alert" className="text-red-700">{error}</span> : <><span>{start}</span><span>{end}</span></>}</span>
    </>
  )
  return onOpen
    ? <button className="panel kpi-card" onClick={onOpen}>{body}</button>
    : <div className="panel kpi-card">{body}</div>
}

function MoneyValue({ list }: { list: Money[] }) {
  if (list.length === 0) return <>0</>
  return <>{list.map((m, i) => <span key={m.currency} className={`block whitespace-nowrap ${i > 0 ? 'text-base' : ''}`}><bdi>{number(m.total)}</bdi> <span className="text-sm font-medium text-slate-500">{m.currency}</span></span>)}</>
}

// Each amount is kept together (left-to-right isolate), so a right-to-left sentence does not swap the number and its currency.
const line = (list: Money[]) => (list.length === 0 ? '0' : list.map((m) => `\u2066${number(m.total)} ${m.currency}\u2069`).join(' · '))

// The manager's first page (design guide 4.1): what was sold and collected, what is open, who is in the field, what needs a decision. Every part shows only
// when the user may read it, and each fails alone. A purchase order and a bank balance are in the design but not in the product, so they are not shown.
export function DashboardPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [period, setPeriod] = useState<Period>('today')
  const [version, setVersion] = useState(0)
  const [ordering, setOrdering] = useState(false)
  const [placed, setPlaced] = useState<string | null>(null)
  const [currency, setCurrency] = useState('IQD')
  const has = (id: string) => pages.includes(id)
  const showReports = can(me, ...Permissions.reports)
  const showOrders = has('orders')
  const showMap = has('map')
  const showStock = has('warehouses')
  const refresh = () => setVersion((v) => v + 1)
  useEffect(() => {
    const timer = setInterval(() => setVersion((v) => v + 1), dashboardRefreshMs)
    return () => clearInterval(timer)
  }, [])

  const kpis = useLoad(useCallback(async () => {
    void version
    const range = rangeOf(period, iraqToday())
    const [now, before] = await Promise.all([admin.kpis(range.now.from, range.now.to, '', '', ''), admin.kpis(range.before.from, range.before.to, '', '', '')])
    return { period, now: now.total, before: before.total, at: new Date() }
  }, [admin, period, version]))
  const week = useLoad(useCallback(async () => {
    void version
    const to = iraqToday()
    const range = { from: addDays(to, -6), to }
    return { range, rows: showOrders ? await admin.dailyCash(range.from, range.to) : [] }
  }, [admin, showOrders, version]))
  const live = useLoad(useCallback(async () => {
    void version
    return showMap ? admin.liveMap() : null
  }, [admin, showMap, version]))
  const { reload: reloadLive } = live
  useEffect(() => {
    if (!showMap) return
    const timer = setInterval(reloadLive, liveRefreshMs)
    return () => clearInterval(timer)
  }, [showMap, reloadLive])
  const stock = useLoad(useCallback(async () => {
    void version
    if (!showStock) return null
    const [rows, batches] = await Promise.all([admin.warehouseStock(), admin.expiringBatches(30)])
    return { low: lowStock(rows).length, expired: expired(batches).length, soon: batches.length - expired(batches).length, rows }
  }, [admin, showStock, version]))
  const sold = useLoad(useCallback(async () => {
    void version
    const range = rangeOf(period, iraqToday()).now
    return showOrders ? { period, csv: await admin.exportOrders({ ...range, layout: 'line' }) } : null
  }, [admin, period, showOrders, version]))

  const c = kpis.data?.now.counts
  const stale = kpis.data !== null && kpis.data.period !== period
  const sales = sumMoney(c?.orderTotals)
  const salesBefore = sumMoney(kpis.data?.before.counts.orderTotals)
  const main = sales[0]
  // A day that is still running is not compared in percent with a full day.
  const change = period === 'today' || !main ? null : changePercent(main.total, salesBefore.find((m) => m.currency === main.currency)?.total ?? 0)
  const open = c ? c.orders - c.ordersDelivered - c.ordersDeliveryFailed : 0
  const received = sumMoney(c?.paymentsConfirmed, c?.paymentsWaiting)
  const waiting = sumMoney(c?.paymentsWaiting)
  const liveNow = live.data?.filter((e) => e.isLive).length ?? 0
  const currencies = [...new Set((week.data?.rows ?? []).map((r) => r.currency))].sort()
  const chartCurrency = currencies.includes(currency) ? currency : currencies[0]
  const best = sold.data && sold.data.period === period ? topProducts(sold.data.csv, currency) : null
  const available = (code: string) => (stock.data?.rows ?? []).filter((r) => r.productCode === code && r.counted)
  const completion = kpis.data?.now.rates.visitCompletion ?? null
  const dim = stale ? 'opacity-50 transition-opacity' : ''
  const currencySwitch = (
    <div className="flex gap-1" role="group" aria-label={t('web.daily.currency')}>
      {['IQD', 'USD'].map((x) => <button key={x} className={`px-2.5 py-0.5 text-xs ${currency === x ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-600'}`} aria-pressed={currency === x} onClick={() => setCurrency(x)}>{x}</button>)}
    </div>
  )

  return (
    <section className="dash mx-auto max-w-[100rem] space-y-6 px-4 pb-6 pt-4 lg:px-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-bold">{t('web.dash.title')}</h2>
            {kpis.data && (
              <button className="flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-0.5 text-xs text-green-800" onClick={refresh} title={t('web.dash.refresh')}>
                <RefreshCw className="size-3" aria-hidden="true" />
                {t('web.tv.updated', { time: kpis.data.at.toLocaleTimeString('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit' }) })}
              </button>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">{t('web.dash.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t('web.dash.period')} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
            {periods.map((p) => <option key={p} value={p}>{t(`web.dash.period.${p}`)}</option>)}
          </select>
          {showOrders && can(me, ...Permissions.createOrders) && (
            <button className="flex items-center gap-1.5 bg-brand-700 px-4 py-2 text-white" onClick={() => { setPlaced(null); setOrdering(true) }}>
              <Plus className="size-4" aria-hidden="true" />{t('web.orders.new')}
            </button>
          )}
        </div>
      </div>
      {placed && <p role="status" className="tile text-green-800">{placed}</p>}
      {kpis.error && <p role="alert" className="text-sm text-red-700">{kpis.error}</p>}

      {showMap && <LiveTeam entries={live.data} error={live.error} onOpen={() => onOpen('map')} />}

      <div className={`grid gap-4 sm:grid-cols-2 xl:grid-cols-5 ${dim}`} aria-busy={stale}>
        {showReports && showOrders && (
          <KpiCard label={t('web.dash.kpiSales')} icon={Banknote} tone="brand" value={c ? <MoneyValue list={sales} /> : '…'} onOpen={() => onOpen('reports')}
            start={change !== null && <span className={change >= 0 ? 'text-green-700' : 'text-red-700'}><bdi>{change > 0 ? '+' : ''}{change}%</bdi> {t('web.dash.vsBefore')}</span>}
            end={c && (period === 'today' ? t('web.dash.yesterday', { value: line(salesBefore) }) : c.netSales && t('web.dash.net', { value: line(sumMoney(c.netSales)) }))} />
        )}
        {showReports && showOrders && (
          <KpiCard label={t('web.tab.orders')} icon={ShoppingCart} tone="info" value={c ? number(c.orders) : '…'} onOpen={() => onOpen('orders')}
            start={c && <span className="text-blue-700">{t('web.dash.openOrders', { count: open })}</span>} end={c && t('web.dash.delivered', { count: c.ordersDelivered })} />
        )}
        <KpiCard label={showMap ? t('web.dash.kpiField') : t('web.reports.completion')} icon={MapPinned} tone="good" error={live.error} onOpen={() => onOpen(showMap ? 'map' : 'reports')}
          value={showMap ? (live.data ? <bdi>{liveNow} / {live.data.length}</bdi> : '…') : c ? <bdi>{c.visitsCompleted} / {c.visitsPlanned}</bdi> : '…'}
          start={c && showMap && t('web.dash.visits', { done: c.visitsCompleted, planned: c.visitsPlanned })} end={completion !== null && <bdi>{completion}%</bdi>} />
        {has('payments') && (
          <KpiCard label={t('web.dash.kpiReceived')} icon={Wallet} tone="good" value={c ? <MoneyValue list={received} /> : '…'} onOpen={() => onOpen('payments')}
            start={c && waiting.length > 0 && <span className="text-amber-800">{t('web.dash.waiting', { value: line(waiting) })}</span>} />
        )}
        {showStock && (
          <KpiCard label={t('web.dash.kpiStock')} icon={BellRing} tone={stock.data && stock.data.low + stock.data.expired === 0 ? 'good' : 'bad'} error={stock.error} value={stock.data ? number(stock.data.low + stock.data.expired) : '…'} onOpen={() => onOpen('warehouses')}
            start={stock.data && <span className="text-amber-800">{t('web.dash.low', { count: stock.data.low })}</span>} end={stock.data && <span className="text-red-700">{t('web.dash.expired', { count: stock.data.expired })}</span>} />
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {showOrders && (
          <article className="panel min-w-0 p-6 lg:col-span-7" aria-label={t('web.dash.trend')}>
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">{t('web.dash.trend')}</h3>
                <p className="text-sm text-slate-600">{t('web.dash.trendHint')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-chart-1" />{t('web.dash.sales')}</span>
                <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-chart-2" />{t('web.dash.received')}</span>
                {currencies.length > 1 ? currencySwitch : chartCurrency}
              </div>
            </div>
            {week.error && <p role="alert" className="text-sm text-red-700">{week.error}</p>}
            {week.data && !chartCurrency && <p className="text-sm text-slate-600">{t('web.daily.none')}</p>}
            {week.data && chartCurrency && <TrendChart days={trendOf(week.data.rows, week.data.range, chartCurrency)} currency={chartCurrency} />}
          </article>
        )}
        <div className="grid min-w-0 lg:col-span-5"><ApprovalQueue admin={admin} me={me} pages={pages} version={version} onOpen={onOpen} /></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {showOrders && (
          <article className="panel min-w-0 p-6" aria-label={t('web.dash.top')}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">{t('web.dash.top')}</h3>
                <p className="text-sm text-slate-600">{t(`web.dash.period.${period}`)} · {t('web.dash.byRevenue')}</p>
              </div>
              {currencySwitch}
            </div>
            {sold.error && <p role="alert" className="text-sm text-red-700">{sold.error}</p>}
            {best?.length === 0 && <p className="text-sm text-slate-600">{t('web.dash.noSales', { currency })}</p>}
            <ol className="space-y-2">
              {best?.map((p) => {
                const rows = available(p.code)
                const photo = rows.find((r) => r.photoKey)?.photoKey
                return (
                  <li key={p.code} className="tile flex items-center gap-3">
                    {photo
                      ? <img src={admin.productPhotoUrl(photo)} alt="" className="size-10 shrink-0 rounded-md object-cover" />
                      : <span className="grid size-10 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-700"><Package className="size-5" strokeWidth={1.5} aria-hidden="true" /></span>}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold"><bdi>{p.name}</bdi></div>
                      <div className="text-xs text-slate-600">
                        {t('web.dash.sold', { quantity: number(p.quantity), unit: unitLabel(p.unit) })}
                        {rows.length > 0 && <> · {lowStock(rows).length > 0 ? <span className="text-amber-800">{t('web.stock.low')}</span> : t('web.dash.inStock', { quantity: number(rows.reduce((sum, r) => sum + r.quantity, 0)) })}</>}
                      </div>
                    </div>
                    <span className="whitespace-nowrap font-semibold text-slate-900">{p.priced ? <><bdi>{number(p.revenue)}</bdi> <span className="text-xs text-slate-500">{p.currency}</span></> : t('web.reports.noValue')}</span>
                  </li>
                )
              })}
            </ol>
          </article>
        )}
        <article className="panel min-w-0 p-6" aria-label={t('web.dash.fieldTitle')}>
          <h3 className="text-lg font-semibold">{t('web.dash.fieldTitle')}</h3>
          <p className="mb-4 text-sm text-slate-600">{t(`web.dash.period.${period}`)}</p>
          <dl className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${dim}`}>
            {showMap && <div className="tile"><dt className="text-xs text-slate-600">{t('web.dash.liveNow')}</dt><dd className="text-xl font-semibold text-green-700">{live.data ? liveNow : '…'}</dd></div>}
            {showOrders && <div className="tile"><dt className="text-xs text-slate-600">{t('web.reports.delivery')}</dt><dd className="text-xl font-semibold">{c ? <bdi>{c.ordersDelivered} / {c.orders}</bdi> : '…'}</dd></div>}
            {has('returns') && <div className="tile"><dt className="text-xs text-slate-600">{t('web.dash.returns')}</dt><dd className="text-xl font-semibold">{c ? (c.returnsApproved ?? 0) : '…'}</dd></div>}
            {showOrders && <div className="tile"><dt className="text-xs text-slate-600">{t('web.dash.failed')}</dt><dd className={`text-xl font-semibold ${c && c.ordersDeliveryFailed > 0 ? 'text-red-700' : ''}`}>{c ? c.ordersDeliveryFailed : '…'}</dd></div>}
            {has('followups') && <div className="tile"><dt className="text-xs text-slate-600">{t('web.dash.overdue')}</dt><dd className={`text-xl font-semibold ${c && c.followUpsOverdue > 0 ? 'text-amber-800' : ''}`}>{c ? c.followUpsOverdue : '…'}</dd></div>}
            <div className="tile"><dt className="text-xs text-slate-600">{t('web.dash.newCustomers')}</dt><dd className="text-xl font-semibold">{c ? c.newCustomers : '…'}</dd></div>
          </dl>
          <div className="mt-5 space-y-2">
            <div className="flex justify-between text-sm"><span className="text-slate-600">{t('web.dash.routeDone')}</span><span className="font-semibold">{completion === null ? t('web.reports.noValue') : <bdi>{completion}%</bdi>}</span></div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={t('web.dash.routeDone')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={completion ?? 0}>
              <div className="h-full rounded-full bg-chart-1" style={{ width: `${completion ?? 0}%` }} />
            </div>
          </div>
        </article>
      </div>

      {ordering && (
        <FormModal title={t('web.orders.new')} wide onClose={() => setOrdering(false)}>
          <NewOrderForm admin={admin} onPlaced={(message) => { setOrdering(false); setPlaced(message); refresh() }} />
        </FormModal>
      )}
    </section>
  )
}
