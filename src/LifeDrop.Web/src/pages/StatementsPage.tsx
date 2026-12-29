import { useCallback, useState } from 'react'
import { FileSpreadsheet, Printer } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { BookDates, thisYear, type Dates } from '../components/BookDates.tsx'
import type { DocSheet } from '../components/documentData.ts'
import { PrintDialog } from '../components/DocumentSheet.tsx'
import { Field } from '../components/Field.tsx'
import { amount, money } from '../components/money.ts'
import { PageHead } from '../components/PageHead.tsx'
import { Block, Figures, TabbedView } from '../components/Planned.tsx'
import { ltr } from '../components/purchaseParts.tsx'
import { balanceLines, cashLines, profitLines, type StatementLine } from '../components/statementLines.ts'
import { EmptyState, LoadFailed, NoAccess, Skeleton } from '../components/states.tsx'
import { TrialBalance } from '../components/TrialBalance.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { downloadCsv } from '../lib/downloadCsv.ts'

type Kind = 'profit' | 'balance' | 'cash'
const titles: Record<Kind | 'trial', TextKey> = { profit: 'web.soon.pnl', balance: 'web.soon.balanceSheet', cash: 'web.soon.cashStatement', trial: 'web.soon.trialBalance' }
interface Shown { figures: { label: string; value: string; note?: string }[]; lines: StatementLine[]; columns: string[]; empty: boolean; warning?: string }

// The numbers and lines of one statement. Every sum comes from the server; the page only puts them in order.
async function loadStatement(admin: AdminApi, kind: Kind, { from, to }: Dates): Promise<Shown> {
  const iqd = (x: number) => money(x, 'IQD')
  if (kind === 'balance') {
    const s = await admin.balanceSheet(to)
    return { lines: balanceLines(s), columns: [ltr(s.day)], empty: s.rows.length === 0,
      figures: [{ label: t('web.soon.totalAssets'), value: iqd(s.assets) }, { label: t('web.stat.totalDebts'), value: iqd(s.liabilities) }, { label: t('web.gl.account.equity'), value: iqd(s.equity + s.profit) }] }
  }
  const time = (a: string, b: string) => `${ltr(a)} – ${ltr(b)}`
  if (kind === 'cash') {
    const s = await admin.cashFlow(from, to)
    return { lines: cashLines(s), columns: [time(s.from, s.to), time(s.beforeFrom, s.beforeTo)], empty: s.rows.length === 0 && s.closing === 0 && s.beforeClosing === 0,
      figures: [{ label: t('web.stat.moneyBefore'), value: iqd(s.opening) }, { label: t('web.soon.change'), value: iqd(s.closing - s.opening) }, { label: t('web.stat.moneyAfter'), value: iqd(s.closing) }] }
  }
  const s = await admin.profitLoss(from, to)
  const share = (x: number) => (s.totals.netSales > 0 ? t('web.stat.ofSales', { percent: amount(Math.round((x / s.totals.netSales) * 1000) / 10) }) : undefined)
  return { lines: profitLines(s), columns: [time(s.from, s.to), time(s.beforeFrom, s.beforeTo)], empty: s.rows.length === 0, warning: s.productsWithoutCost > 0 ? t('web.stat.withoutCost', { count: s.productsWithoutCost }) : undefined,
    figures: [{ label: t('web.soon.netSales'), value: iqd(s.totals.netSales) }, { label: t('web.soon.costOfGoods'), value: iqd(s.totals.costOfSales) }, { label: t('web.soon.grossProfit'), value: iqd(s.totals.grossProfit), note: share(s.totals.grossProfit) },
      { label: t('web.soon.tabExpenses'), value: iqd(s.totals.expenses) }, { label: t('web.soon.netProfit'), value: iqd(s.totals.netProfit), note: share(s.totals.netProfit) }] }
}

// The financial statements (step 5.165, design guide 4.10): profit and loss, balance sheet, cash flow and the trial balance, all in dinars.
export function StatementsPage({ admin, me, company, onLedger }: { admin: AdminApi; me: Me; company: string; onLedger: (accountId: string) => void }) {
  const [tab, setTab] = useState<Kind | 'trial'>('profit')
  const [dates, setDates] = useState<Dates>(thisYear)
  if (!can(me, ...Permissions.finance)) return <section className="p-6"><NoAccess text={t('web.acc.noAccess')} /></section>
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.tab.statements')} note={t('web.stat.subtitle')} />
      <TabbedView name="statements" label={t('web.tab.statements')} value={tab} onChange={(id) => setTab(id as Kind | 'trial')} items={(['profit', 'balance', 'cash', 'trial'] as const).map((id) => ({ id, label: t(titles[id]) }))}>
        {tab === 'trial' ? <TrialBalance admin={admin} me={me} onLedger={onLedger} /> : (
          <>
            <div className="panel flex flex-wrap items-start gap-4 p-5 text-sm">
              {tab === 'balance'
                ? <Field><input type="date" aria-label={t('web.stat.day')} value={dates.to} max={iraqToday()} onChange={(e) => e.target.value && setDates({ from: dates.from <= e.target.value ? dates.from : `${e.target.value.slice(0, 4)}-01-01`, to: e.target.value })} /></Field>
                : <BookDates value={dates} onChange={setDates} />}
            </div>
            <Statement key={`${tab} ${dates.from} ${dates.to}`} admin={admin} kind={tab} dates={dates} company={company} onLedger={onLedger} />
          </>
        )}
      </TabbedView>
    </section>
  )
}

function Statement({ admin, kind, dates, company, onLedger }: { admin: AdminApi; kind: Kind; dates: Dates; company: string; onLedger: (accountId: string) => void }) {
  const [printing, setPrinting] = useState(false)
  const load = useLoad(useCallback(() => loadStatement(admin, kind, dates), [admin, kind, dates]))
  const shown = load.data
  const title = t(titles[kind])
  const paper = useCallback(async (): Promise<DocSheet[]> => (shown ? [{
    title, number: '', date: shown.columns[0]!, warning: shown.warning, party: t('web.stat.inDinars'), partyLabel: t('web.payments.currency'), refs: [], columns: [t('web.soon.accountLine'), ...shown.columns],
    rows: shown.lines.map((l) => [l.label, ...shown.columns.map((_, i) => (l.kind === 'head' ? '' : ltr(amount(l.values[i]!))))]), strong: shown.lines.flatMap((l, i) => (l.kind === 'line' ? [] : [i])), totals: [], note: null, signatures: [t('web.soon.preparedBy'), t('web.stat.approvedBy')],
  }] : []), [shown, title])
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!shown) return <Skeleton rows={8} />
  if (shown.empty) return <EmptyState text={t('web.stat.none')} />
  return (
    <>
      <Figures items={shown.figures} />
      {shown.warning && <p role="note" className="rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-800">{shown.warning}</p>}
      <Block title={title} hint={t('web.stat.inDinars')} end={
        <div className="flex flex-wrap gap-2">
          <button type="button" className="tool-button text-sm" onClick={() => setPrinting(true)}><Printer className="size-4" aria-hidden="true" />{t('web.stat.print')}</button>
          <button type="button" className="tool-button text-sm" onClick={() => downloadCsv(`${kind}-${dates.from}-${dates.to}.csv`, [['line', ...shown.columns.map((c) => c.replace(/[\u2066-\u2069]/g, ''))], ...shown.lines.map((l) => [l.label, ...l.values])])}><FileSpreadsheet className="size-4" aria-hidden="true" />Excel</button>
        </div>
      }>
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={title}>
          <thead><tr><th>{t('web.soon.accountLine')}</th>{shown.columns.map((c, i) => <th key={c + i}>{kind !== 'balance' && <span className="block">{t(i === 0 ? 'web.soon.thisPeriod' : 'web.soon.beforePeriod')}</span>}<span className="font-normal">{c}</span></th>)}</tr></thead>
          <tbody>
            {shown.lines.map((l, n) => l.kind === 'head'
              ? <tr key={n}><th scope="colgroup" colSpan={shown.columns.length + 1}>{l.label}</th></tr>
              : <tr key={n} className={l.kind === 'total' ? 'bg-brand-50 font-semibold' : ''}>
                  <td>{l.accountId ? <button className="text-start text-brand-800 underline" onClick={() => onLedger(l.accountId!)}>{l.label}</button> : l.label}</td>
                  {l.values.map((v, i) => <td key={i} className={v < 0 && kind === 'profit' && n === shown.lines.length - 1 ? 'text-red-700' : ''}>{ltr(amount(v))}</td>)}
                </tr>)}
          </tbody>
        </table></div>
      </Block>
      {printing && <PrintDialog title={title} admin={admin} company={company} load={paper} onClose={() => setPrinting(false)} />}
    </>
  )
}
