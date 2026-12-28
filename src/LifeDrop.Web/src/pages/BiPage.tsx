import { useCallback, useState } from 'react'
import { CalendarClock, Clock3, Download, ReceiptText, TrendingUp, Undo2 } from 'lucide-react'
import { iraqToday, type AdminApi, type KpiCounts } from '../api/admin.ts'
import { CurrencySwitch } from '../components/CurrencySwitch.tsx'
import { changePercent, periods, topProducts, type Compare } from '../components/dashboardData.ts'
import { downloadText } from '../components/download.ts'
import { Field } from '../components/Field.tsx'
import { amount, inCurrency, number, tableCsv, word } from '../components/figures.ts'
import { KpiCard, SoonKpi } from '../components/KpiCard.tsx'
import { KpiCompareView } from '../components/KpiCompareView.tsx'
import { Block, SoonBadge, SoonFields, SoonHead } from '../components/Planned.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

const text = (id: string) => t(`web.bi.${id}` as TextKey)
const customerTypes = ['Pharmacy', 'Doctor', 'Wholesaler']
type Group = 'city' | 'province' | 'warehouse' | 'seller' | 'product'
type Metric = 'invoiced' | 'net' | 'orders'
interface Bar { name: string; invoiced: number; net: number | null; orders: number | null }

// Business intelligence (design guide 4.29): two periods side by side and a report built from the figures that the server has. Not on the server: margin, days until
// a debt is paid, and a filter by product line.
export function BiPage({ admin, pages, onOpen }: { admin: AdminApi; pages: string[]; onOpen: (id: string) => void }) {
  const [compare, setCompare] = useState<Compare>('month')
  const [region, setRegion] = useState('')
  const [type, setType] = useState('')
  const [currency, setCurrency] = useState('IQD')
  const [group, setGroup] = useState<Group>('city')
  const [metric, setMetric] = useState<Metric>('invoiced')
  const today = iraqToday()
  const canRegions = pages.includes('regions')
  const regions = useLoad(useCallback(() => (canRegions ? admin.regions() : Promise.resolve([])), [admin, canRegions]))
  const kpis = useLoad(useCallback(async () => {
    const range = periods(compare, today)
    const [now, before] = await Promise.all([range.now, range.before].map((r) => admin.kpis(r.from, r.to, region, '', type)))
    return { now: now!.total.counts, before: before!.total.counts }
  }, [admin, compare, region, type, today]))
  const canProducts = pages.includes('orders')
  const report = useLoad(useCallback(async (): Promise<{ key: string; bars: Bar[] }> => {
    const { from, to } = periods(compare, today).now
    const key = [group, currency].join()
    if (group === 'product') return { key, bars: topProducts(await admin.exportOrders({ from, to, layout: 'line', ...(type ? { customerType: type } : {}) }), currency, 20).filter((p) => p.priced).map((p) => ({ name: `${p.code} · ${p.name}`, invoiced: p.revenue, net: null, orders: null })) }
    if (group === 'seller') return { key, bars: (await admin.kpis(from, to, region, '', type)).users.map((u) => ({ name: u.email ?? u.userId, invoiced: inCurrency(u.counts.orderTotals, currency), net: u.counts.netSales ? inCurrency(u.counts.netSales, currency) : null, orders: u.counts.orders })) }
    return { key, bars: (await admin.salesReport(from, to, group, region, '', type)).rows.map((r) => ({ name: r.name ?? t('web.reports.noPlace'), invoiced: inCurrency(r.orderTotals, currency), net: inCurrency(r.netSales, currency), orders: r.orders })) }
  }, [admin, compare, currency, group, region, today, type]))

  const c = kpis.data
  const card = (value: (x: KpiCounts) => number | null) => ({ now: c && value(c.now), before: c && value(c.before) })
  const only = (x: KpiCounts) => x.orderTotals.every((m) => m.currency === currency)   // the orders are counted over both currencies together
  const net = card((x) => (x.netSales ? inCurrency(x.netSales, currency) : null))
  const average = card((x) => (x.orders > 0 && only(x) ? inCurrency(x.orderTotals, currency) / x.orders : null))
  const returned = card((x) => { const sales = inCurrency(x.orderTotals, currency); return sales > 0 ? (inCurrency(x.returnTotals, currency) / sales) * 100 : null })
  const change = (v: { now: number | null; before: number | null }) => {
    const p = v.now !== null && v.before !== null ? changePercent(v.now, v.before) : null
    return p !== null && <span className={p >= 0 ? 'text-green-700' : 'text-red-700'}><bdi>{p > 0 ? '+' : ''}{p}%</bdi> {t('web.dash.vsBefore')}</span>
  }
  const figure = (value: number | null, format: (x: number) => string) => (c === null ? '…' : value === null ? t('web.reports.noValue') : format(value))
  const current = report.data?.key === [group, currency].join() ? report.data.bars : null
  const bars = (current ?? []).filter((b) => b[metric] !== null).sort((a, b) => b[metric]! - a[metric]!).slice(0, 12)
  const top = Math.max(1, ...bars.map((b) => b[metric]!))
  const value = (b: Bar) => (metric === 'orders' ? number(b.orders!) : amount(b[metric]!, currency))
  const range = periods(compare, today).now

  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.bi')} hint={text('hint')} missing={text('missing')}>
        {pages.includes('reports') && <button className="tool-button" onClick={() => onOpen('reports')}><CalendarClock className="size-4" aria-hidden="true" />{text('schedule')}</button>}
        <button className="tool-button bg-brand-700" disabled={!current?.length} onClick={() => downloadText(`bi-${group}-${range.from}-${range.to}.csv`, tableCsv([text(`group.${group}`), `${word('invoiced')} ${currency}`, `${word('net')} ${currency}`, word('orders')], (current ?? []).map((b) => [b.name, b.invoiced, b.net, b.orders])), 'text/csv;charset=utf-8')}><Download className="size-4" aria-hidden="true" />{t('web.planned.excel')}</button>
      </SoonHead>
      <div className="toolbar">
        <Field><select aria-label={text('compare')} value={compare} onChange={(e) => setCompare(e.target.value as Compare)}>{(['month', 'lastMonth', 'quarter'] as const).map((x) => <option key={x} value={x}>{text(`compare.${x}`)}</option>)}</select></Field>
        {canRegions && <Field><select aria-label={t('web.reports.region')} value={region} onChange={(e) => setRegion(e.target.value)}><option value="">{t('web.reports.all')}</option>{regions.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>}
        <Field><select aria-label={t('web.reports.customerType')} value={type} onChange={(e) => setType(e.target.value)}><option value="">{t('web.reports.all')}</option>{customerTypes.map((x) => <option key={x} value={x}>{t(`web.visitType.${x.toLowerCase()}` as TextKey)}</option>)}</select></Field>
        <div className="flex-1"><SoonFields fields={[{ name: 'productLine', type: 'select' }]} /></div>
        <CurrencySwitch value={currency} onChange={setCurrency} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label={t('web.reports.netSales')} icon={TrendingUp} tone="brand" error={kpis.error} value={figure(net.now, (x) => amount(x, currency))} start={change(net)} />
        <KpiCard label={text('average')} icon={ReceiptText} tone="info" error={kpis.error} value={figure(average.now, (x) => amount(x, currency))} start={c && average.now === null && c.now.orders > 0 ? text('mixed') : change(average)} />
        <SoonKpi label={text('dso')} icon={Clock3} />
        <KpiCard label={text('returnRate')} icon={Undo2} tone="bad" error={kpis.error} value={figure(returned.now, (x) => `\u2066${x.toFixed(1)}%\u2069`)} start={text('returnHint')} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-4">
          <Block title={text('builder')}>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium text-slate-600">{text('groupBy')}</legend>
              <div className="flex flex-wrap gap-2 text-sm">
                {(['city', 'province', 'warehouse', 'seller', ...(canProducts ? ['product' as const] : [])] as Group[]).map((g) => <button key={g} type="button" className={`rounded-full! border px-3 py-1 ${group === g ? 'bg-brand-50! font-semibold text-brand-800!' : ''}`} aria-pressed={group === g} onClick={() => { setGroup(g); if (g === 'product') setMetric('invoiced') }}>{text(`group.${g}`)}</button>)}
              </div>
            </fieldset>
            <fieldset className="mt-5 space-y-3 text-sm">
              <legend className="mb-2 font-medium text-slate-600">{text('metric')}</legend>
              {(['invoiced', 'net', 'orders'] as const).map((m) => <label key={m} className="flex items-center gap-2"><input type="radio" name="metric" checked={metric === m} disabled={group === 'product' && m !== 'invoiced'} onChange={() => setMetric(m)} />{word(m)}</label>)}
              {['marginShare', 'collected'].map((m) => <label key={m} className="flex items-center gap-2 text-slate-500"><input type="radio" name="metric" disabled />{word(m)} <SoonBadge /></label>)}
            </fieldset>
          </Block>
        </div>
        <div className="min-w-0 lg:col-span-8">
          <Block title={`${word(metric)} · ${text(`group.${group}`)}`} hint={text(group === 'product' ? 'productHint' : 'barHint')}>
            {report.error && <p role="alert" className="text-sm text-red-700">{report.error}</p>}
            {!report.error && !current && <p className="text-sm text-slate-600">…</p>}
            {current && bars.length === 0 && <p className="text-sm text-slate-600">{t('web.reports.none')}</p>}
            <ul className="space-y-4">
              {bars.map((b, i) => (
                <li key={b.name + i} title={`${b.name}: ${value(b)}`}>
                  <div className="mb-1 flex justify-between gap-4 text-sm"><bdi className="min-w-0 truncate">{b.name}</bdi><span className="whitespace-nowrap font-semibold">{value(b)}</span></div>
                  <div className="h-3" aria-hidden="true"><div className="h-full rounded-e bg-chart-1" style={{ width: `${Math.max(0, (b[metric]! / top) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          </Block>
        </div>
      </div>
      <KpiCompareView admin={admin} />
    </section>
  )
}
