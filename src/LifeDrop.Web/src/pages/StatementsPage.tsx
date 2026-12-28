import { useState } from 'react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { TrialBalance } from '../components/TrialBalance.tsx'
import { Block, DashTable, DeadFields, Figures, NotYet, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { t, type TextKey } from '../i18n.ts'

type Line = { name: TextKey; kind?: 'head' | 'total' }
const head = (name: TextKey): Line => ({ name, kind: 'head' })
const total = (name: TextKey): Line => ({ name, kind: 'total' })
const line = (name: TextKey): Line => ({ name })

const statements: { id: string; label: TextKey; columns: TextKey[]; lines: Line[] }[] = [
  { id: 'profit', label: 'web.soon.pnl', columns: ['web.soon.accountLine', 'web.soon.thisPeriod', 'web.soon.beforePeriod', 'web.soon.change'], lines: [
    head('web.soon.income'), line('web.dash.sales'), line('web.soon.lessReturns'), total('web.soon.netSales'),
    head('web.soon.costOfGoods'), line('web.soon.purchaseCost'), line('web.soon.writeOffs'), total('web.soon.grossProfit'),
    head('web.soon.tabExpenses'), line('web.soon.salaries'), line('web.soon.transport'), line('web.soon.rent'), total('web.soon.netProfit'),
  ] },
  { id: 'balance', label: 'web.soon.balanceSheet', columns: ['web.soon.accountLine', 'web.soon.atPeriodEnd'], lines: [
    head('web.soon.assets'), line('web.soon.cashAndBank'), line('web.soon.totalReceivables'), line('web.soon.stockValue'), line('web.soon.fixedAssets'), total('web.soon.totalAssets'),
    head('web.soon.liabilities'), line('web.soon.totalPayables'), line('web.soon.capital'), line('web.soon.netProfit'), total('web.soon.totalLiabilities'),
  ] },
  { id: 'cash', label: 'web.soon.cashStatement', columns: ['web.soon.accountLine', 'web.soon.thisPeriod', 'web.soon.beforePeriod'], lines: [line('web.soon.operating'), line('web.soon.investing'), line('web.soon.financing'), total('web.soon.netCash')] },
  { id: 'trial', label: 'web.soon.trialBalance', columns: [], lines: [] },
]

// The financial statements (design guide 4.10). The trial balance is real (step 5.149). The others wait for the automatic postings: their lines are the layout, every amount is "—", and
// no request is sent.
export function StatementsPage({ admin, me, onLedger }: { admin: AdminApi; me: Me; onLedger: (accountId: string) => void }) {
  const [tab, setTab] = useState(can(me, ...Permissions.finance) ? 'trial' : 'profit')   // the one that works, for who may see it
  const shown = statements.find((s) => s.id === tab)!
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.statements')} missing={t('web.soon.statements')} />
      {tab !== 'trial' && <div className="panel space-y-4 p-5">
        <DeadFields label={t('web.soon.filters')} fields={[{ label: 'web.soon.fiscalYear', kind: 'select' }, { label: 'web.dash.period', kind: 'select' }, { label: 'web.daily.currency', kind: 'select' }]} />
        <NotYet labels={['PDF', 'Excel']} />
      </div>}
      {tab !== 'trial' && <Figures items={(['web.soon.netSales', 'web.soon.costOfGoods', 'web.soon.grossProfit', 'web.soon.tabExpenses', 'web.soon.netProfit'] as const).map((k) => ({ label: t(k) }))} />}
      <TabbedView name="statements" label={t('web.tab.statements')} value={tab} onChange={setTab} items={statements.map((s) => ({ id: s.id, label: t(s.label) }))}>
        {tab === 'trial' ? <TrialBalance admin={admin} me={me} onLedger={onLedger} /> : <Block title={t(shown.label)} hint={t('web.soon.linesHint')}><DashTable label={t(shown.label)} columns={shown.columns.map((c) => t(c))} rows={shown.lines} /></Block>}
      </TabbedView>
    </section>
  )
}
