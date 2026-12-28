import { useCallback, useState, type RefObject } from 'react'
import { FileSpreadsheet, Printer } from 'lucide-react'
import type { AdminApi, Ageing, ProfitGroup, Profitability } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { Badge } from './Badge.tsx'
import { amount, money } from './money.ts'
import { Block } from './Planned.tsx'
import { printTables, tableRows } from './printDocument.ts'
import { ltr } from './purchaseParts.tsx'
import { LoadState } from './states.tsx'
import { useLoad } from './useLoad.ts'

/** Excel and print of the tables that are on the screen, for any report. */
export function ReportFiles({ area, title, name }: { area: RefObject<HTMLElement | null>; title: string; name: string }) {
  const [empty, setEmpty] = useState(false)
  const withTables = (work: (from: HTMLElement) => void) => { const ready = Boolean(area.current?.querySelector('table')); setEmpty(!ready); if (ready) work(area.current!) }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="tool-button text-sm" onClick={() => withTables((from) => downloadCsv(`${name}.csv`, tableRows(from)))}><FileSpreadsheet className="size-4" aria-hidden="true" />Excel</button>
      <button type="button" className="tool-button text-sm" onClick={() => withTables((from) => printTables(title, from))}><Printer className="size-4" aria-hidden="true" />{t('web.stat.print')}</button>
      {empty && <span role="status" className="text-sm text-slate-600">{t('web.biz.noTable')}</span>}
    </div>
  )
}

/** The debts of all customers by the age of their invoices, one row per currency and age (step 5.166). */
export function AgeingSums({ report }: { report: Ageing }) {
  const rows: [TextKey, 'upTo30' | 'upTo60' | 'over60', 'count30' | 'count60' | 'countOver'][] = [['web.soon.age30', 'upTo30', 'count30'], ['web.soon.age60', 'upTo60', 'count60'], ['web.soon.ageOver', 'over60', 'countOver']]
  if (report.totals.length === 0) return <p className="text-sm text-slate-600">{t('web.statement.none')}</p>
  return (
    <div className="table-scroll"><table className="w-full text-sm" aria-label={t('web.soon.ageing')}>
      <thead><tr><th>{t('web.soon.ageColumn')}</th>{report.totals.map((x) => <th key={x.currency}>{x.currency}</th>)}</tr></thead>
      <tbody>
        {rows.map(([label, value, count]) => <tr key={label}><td>{t(label)}</td>{report.totals.map((x) => <td key={x.currency}>{money(x[value], x.currency)} <span className="text-xs text-slate-600">({t('web.biz.invoices', { count: x[count] })})</span></td>)}</tr>)}
        <tr className="bg-brand-50 font-semibold"><td>{t('web.orders.total')}</td>{report.totals.map((x) => <td key={x.currency}>{money(x.total, x.currency)}</td>)}</tr>
        <tr><td>{t('web.biz.overdue')}</td>{report.totals.map((x) => <td key={x.currency}>{money(x.overdue, x.currency)}</td>)}</tr>
      </tbody>
    </table></div>
  )
}

/** Every customer with an open debt, the biggest first. */
export function AgeingList({ report, fileHref }: { report: Ageing; fileHref: (id: string) => string }) {
  const [text, setText] = useState('')
  const find = text.trim().toLowerCase()
  const rows = report.rows.filter((r) => !find || `${r.code} ${r.name} ${r.city ?? ''}`.toLowerCase().includes(find))
  const all = report.totals.reduce((sum, x) => sum + x.customers, 0)
  if (report.rows.length === 0) return <p className="text-sm text-slate-600">{t('web.statement.none')}</p>
  return (
    <>
      <input type="search" className="w-full max-w-sm rounded border px-3 py-1.5 text-sm" aria-label={t('web.biz.findCustomer')} placeholder={t('web.biz.findCustomer')} value={text} onChange={(e) => setText(e.target.value)} />
      {all > report.rows.length && <p className="text-sm text-slate-600">{t('web.biz.biggest', { count: report.rows.length, all })}</p>}
      <div className="table-scroll"><table className="w-full text-sm" aria-label={t('web.soon.allReceivables')}>
        <thead><tr>{(['web.payments.customer', 'web.payments.owes', 'web.biz.overdue', 'web.soon.age30', 'web.soon.age60', 'web.soon.ageOver', 'web.biz.oldest'] as const).map((k) => <th key={k}>{t(k)}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.customerId + r.currency}>
            <td><a className="text-brand-800 underline" href={fileHref(r.customerId)} target="_blank" rel="noopener">{r.name}</a><span className="block text-xs text-slate-600"><bdi>{r.code}</bdi>{r.city && ` · ${r.city}`}</span></td>
            <td className="font-semibold whitespace-nowrap">{money(r.total, r.currency)}</td><td className="whitespace-nowrap">{r.overdue > 0 ? <span className="text-red-700">{money(r.overdue, r.currency)}</span> : '—'}</td>
            {[r.upTo30, r.upTo60, r.over60].map((x, i) => <td key={i} className="whitespace-nowrap">{x > 0 ? amount(x) : ''}</td>)}<td className="whitespace-nowrap">{ltr(r.oldest)}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </>
  )
}

export type Measure = 'orders' | 'quantity' | 'sales' | 'cost' | 'profit' | 'margin'
export const measures: { id: Measure; label: TextKey }[] = [{ id: 'orders', label: 'web.biz.delivered' }, { id: 'quantity', label: 'web.orders.quantity' }, { id: 'sales', label: 'web.soon.netSales' },
  { id: 'cost', label: 'web.soon.costOfGoods' }, { id: 'profit', label: 'web.soon.grossProfit' }, { id: 'margin', label: 'web.soon.margin' }]
export const profitGroups: ProfitGroup[] = ['product', 'customer', 'seller', 'city', 'province', 'warehouse', 'manufacturer', 'specialty', 'month']

export const margin = (sales: number, profit: number) => (sales > 0 ? Math.round((profit / sales) * 1000) / 10 : null)
/** Days to collect: what the customers owe for delivered goods, in days of sales of this time. */
export const daysToCollect = (owed: number, sales: number, days: number) => (sales > 0 ? Math.round((owed / sales) * days) : null)

const cell = (r: Profitability['total'], measure: Measure) => {
  if (measure === 'margin') { const x = margin(r.sales, r.profit); return x === null ? '—' : ltr(`${x}%`) }
  return ltr(amount(measure === 'orders' || measure === 'quantity' ? r[measure] : Math.round(r[measure])))
}

/** What was sold and earned, grouped as the reader likes. Only for those who may see purchase prices. */
export function ProfitReport({ admin, from, to, by, show }: { admin: AdminApi; from: string; to: string; by: ProfitGroup; show: Measure[] }) {
  const load = useLoad(useCallback(() => admin.profitability(from, to, by), [admin, from, to, by]))
  const r = load.data?.by === by && load.data.from === from && load.data.to === to ? load.data : null
  const columns = measures.filter((m) => show.includes(m.id))
  return (
    <Block title={`${t('web.soon.repProfit')} · ${t(`web.biz.by.${by}`)}`} hint={t('web.biz.profitHint', { from: ltr(from), to: ltr(to) })}>
      <LoadState load={{ ...load, data: r?.rows ?? null }} empty={t('web.reports.none')} />
      {r?.total.missing && <p role="note" className="rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-800">{t('web.biz.missing')}</p>}
      {r && r.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-sm" aria-label={t('web.soon.repProfit')}>
          <thead><tr><th>{t(`web.biz.by.${by}`)}</th>{columns.map((m) => <th key={m.id}>{t(m.label)}</th>)}</tr></thead>
          <tbody>
            {r.rows.map((x) => <tr key={x.key ?? ''}><td>{x.name === null ? t('web.biz.notWritten') : <bdi>{x.code ? `${x.code} · ${x.name}` : x.name}</bdi>}{x.missing && <> <Badge tone="warn">{t('web.biz.noCost')}</Badge></>}</td>
              {columns.map((m) => <td key={m.id} className={m.id === 'profit' && x.profit < 0 ? 'text-red-700' : ''}>{cell(x, m.id)}</td>)}</tr>)}
            <tr className="bg-brand-50 font-semibold"><td>{t('web.orders.total')}</td>{columns.map((m) => <td key={m.id}>{cell(r.total, m.id)}</td>)}</tr>
          </tbody>
        </table></div>
      )}
    </Block>
  )
}
