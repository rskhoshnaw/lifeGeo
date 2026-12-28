import { useState } from 'react'
import { ChartPie, Coins, Download, PiggyBank, Printer, Receipt, TrendingUp } from 'lucide-react'
import { word } from '../components/figures.ts'
import { SoonKpi } from '../components/KpiCard.tsx'
import { SoonButton, SoonFields, SoonHead } from '../components/Planned.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { t, type TextKey } from '../i18n.ts'

// The lines every statement has whatever the accounts will be: "#" opens a section, "=" is a total. The accounts themselves come with the ledger.
const statements: { id: string; heads: string[]; lines: string[] }[] = [
  { id: 'profit', heads: ['line', 'thisPeriod', 'lastPeriod', 'change'], lines: ['#revenue', 'sales', 'returns', '=netSales', '#cost', 'goodsCost', 'writeOff', '=grossProfit', '#expenses', 'operating', '=netProfit'] },
  { id: 'balance', heads: ['line', 'thisPeriod', 'lastPeriod'], lines: ['#assets', 'cashBank', 'receivables', 'stockValue', '=totalAssets', '#liabilities', 'payables', '=totalLiabilities', '#equity', 'capital', 'keptProfit', '=totalEquity'] },
  { id: 'cashFlow', heads: ['line', 'thisPeriod', 'lastPeriod'], lines: ['#operatingCash', 'fromCustomers', 'toSuppliers', 'paidExpenses', '#investingCash', 'assetsBought', '#financingCash', 'ownerMoney', '=netCash'] },
  { id: 'trial', heads: ['code', 'account', 'debit', 'credit'], lines: [] },
]

// Financial statements (design guide 4.10): the design only; every number waits for the general ledger.
export function StatementsPage() {
  const [tab, setTab] = useState('profit')
  const text = (id: string) => t(`web.statements.${id}` as TextKey)
  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.statements')} hint={text('hint')} missing={text('missing')}>
        <SoonButton label={t('web.wholesaler.print')} icon={Printer} />
        <SoonButton label={t('web.planned.excel')} icon={Download} />
      </SoonHead>
      <SoonFields fields={[{ name: 'period', type: 'select' }, { name: 'currency', type: 'select' }]} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <SoonKpi label={text('netSales')} icon={TrendingUp} />
        <SoonKpi label={text('goodsCost')} icon={Coins} />
        <SoonKpi label={text('grossProfit')} icon={ChartPie} />
        <SoonKpi label={text('operating')} icon={Receipt} />
        <SoonKpi label={text('netProfit')} icon={PiggyBank} />
      </div>
      <Tabs name="statements" label={t('web.tab.statements')} value={tab} onChange={setTab} items={statements.map((s) => ({ id: s.id, label: text(s.id) }))} />
      {statements.map((s) => (
        <TabPanel key={s.id} name="statements" id={s.id} active={tab === s.id}>
          <div className="table-scroll">
            <table className="w-full text-sm" aria-label={text(s.id)}>
              <thead><tr>{s.heads.map((h) => <th key={h}>{word(h)}</th>)}</tr></thead>
              <tbody>
                {s.lines.map((l) => {
                  const name = text(l.replace(/^[#=]/, ''))
                  if (l.startsWith('#')) return <tr key={l} className="bg-slate-100"><th scope="colgroup" colSpan={s.heads.length}>{name}</th></tr>
                  const total = l.startsWith('=')
                  return <tr key={l} className={total ? 'bg-brand-50 font-semibold' : ''}><td className={total ? '' : 'ps-8! font-normal!'}>{name}</td>{s.heads.slice(1).map((h) => <td key={h}>{t('web.reports.noValue')}</td>)}</tr>
                })}
                {s.lines.length === 0 && <tr><td colSpan={s.heads.length} className="py-10 text-center! font-normal! text-slate-600!">{t('web.planned.empty')}</td></tr>}
              </tbody>
            </table>
          </div>
        </TabPanel>
      ))}
    </section>
  )
}
