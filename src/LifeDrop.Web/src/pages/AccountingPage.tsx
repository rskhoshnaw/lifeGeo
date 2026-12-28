import { LoadState, NoAccess } from '../components/states.tsx'
import { SupplierPayables } from '../components/SupplierPayables.tsx'
import { useCallback, useState } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Customer, type Me } from '../api/admin.ts'
import { lastMonths, monthlyFlow } from '../components/accountingData.ts'
import { BankMatch } from '../components/BankMatch.tsx'
import { ExpensesPanel } from '../components/ExpensesPanel.tsx'
import { CustomerPicker } from '../components/CustomerPicker.tsx'
import { CustomerStatement } from '../components/CustomerStatement.tsx'
import { DailyCash } from '../components/DailyCash.tsx'
import { FlowChart } from '../components/FlowChart.tsx'
import { MoneyAccounts } from '../components/MoneyAccounts.tsx'
import { FormModal } from '../components/Modal.tsx'
import { money, moneyList } from '../components/money.ts'
import { AddButton, Status } from '../components/PageHead.tsx'
import { AgeingList, AgeingSums } from '../components/ReportParts.tsx'
import { thisYear } from '../components/BookDates.tsx'
import { customerFileHash } from './CustomerFilePage.tsx'
import { Block, EmptyTable, Figures, OpenForm, PlannedForm, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { forms, type FormDef } from '../components/plannedForms.ts'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { AccountingState, IntegrityReport, StartAccounting } from '../components/StartAccounting.tsx'
import { EntryWindow, Journals } from './JournalsPage.tsx'
import { RecordForm } from './PaymentsPage.tsx'

// The accounting overview (design guide 4.9). Money from customers is real (payments, daily cash, statement of one customer); and so are the journal vouchers, cash boxes, bank accounts and supplier payments; cheques have no server side.
export function AccountingPage({ admin, me, pages, onOpen, onNewJournal, onLedger }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void; onNewJournal: () => void; onLedger: (accountId: string) => void }) {
  const [tab, setTab] = useState('overview')
  const [form, setForm] = useState<FormDef | null>(null)
  const [paying, setPaying] = useState(false)
  const [addingExpense, setAddingExpense] = useState(false)
  const [starting, setStarting] = useState(false)
  const [entry, setEntry] = useState<string | null>(null)
  const [payingSupplier, setPayingSupplier] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const payments = pages.includes('payments')
  const cash = pages.includes('cash')
  const receivables = payments && can(me, ...Permissions.customers)
  if (form && form.sections.length > 1) return <PlannedForm form={form} onClose={() => setForm(null)} />
  if (starting) return <StartAccounting admin={admin} onClose={() => setStarting(false)} onStarted={() => { setStarting(false); setSaved(t('web.start.done')); setTab('compare'); setVersion((v) => v + 1) }} />
  const finance = can(me, ...Permissions.finance)
  const tabs: [string, TextKey][] = [['overview', 'web.soon.tabOverview'], ...(receivables ? [['receivables', 'web.soon.tabReceivables'] as [string, TextKey]] : []), ['payables', 'web.soon.tabPayables'], ['bank', 'web.soon.tabBank'], ['cheques', 'web.soon.tabCheques'], ...(pages.includes('journals') ? [['journal', 'web.soon.tabJournal'] as [string, TextKey]] : []), ['expenses', 'web.soon.tabExpenses'], ...(finance ? [['compare', 'web.integrity.tab'] as [string, TextKey]] : [])]
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.accounting')} missing={t('web.soon.accounting')}>
        {payments && can(me, ...Permissions.recordPayments) && <AddButton label={t('web.c360.newPayment')} onClick={() => { setSaved(null); setPaying(true) }} />}
        {can(me, ...Permissions.postJournals) && <AddButton label={t('web.soon.newJournal')} onClick={onNewJournal} />}
        {can(me, ...Permissions.supplierBills) && <AddButton label={t('web.soon.paySupplier')} onClick={() => { setTab('payables'); setPayingSupplier(true) }} />}
        {can(me, ...Permissions.postJournals) && <AddButton label={t('web.soon.newExpense')} onClick={() => { setTab('expenses'); setAddingExpense(true) }} />}
      </PlannedHead>
      {saved && <p role="status" className="tile text-sm text-green-800">{saved}</p>}
      <TabbedView name="accounting" label={t('web.tab.accounting')} value={tab} onChange={setTab} items={tabs.map(([id, label]) => ({ id, label: t(label) }))}>
        {tab === 'overview' && (
          <>
            {finance && <AccountingState key={version} admin={admin} me={me} onPrepare={() => { setSaved(null); setStarting(true) }} onCompare={() => setTab('compare')} />}
            <Totals key={`t${version}`} admin={admin} me={me} />
            <div className="grid gap-5 lg:grid-cols-2">
              {cash && <CashFlow admin={admin} version={version} />}
              {can(me, 'payments.read') && <Block title={t('web.soon.ageing')} hint={t('web.soon.ageingHint')}><AllDebts admin={admin} version={version} /></Block>}
            </div>
            {payments && <LatestPayments admin={admin} version={version} onOpen={() => onOpen('payments')} />}
          </>
        )}
        {tab === 'receivables' && <Receivables admin={admin} key={version} />}
        {tab === 'payables' && (
          can(me, ...Permissions.purchasePrices) ? <SupplierPayables admin={admin} me={me} paying={payingSupplier} onPaying={setPayingSupplier} /> : <NoAccess text={t('web.acc.noAccess')} />
        )}
        {tab === 'bank' && (
          <>
            <MoneyAccounts admin={admin} me={me} onLedger={onLedger} />
            {finance && <BankMatch admin={admin} me={me} />}
            {cash && <div className="panel p-5"><DailyCash admin={admin} /></div>}
          </>
        )}
        {tab === 'cheques' && (
          <Block title={t('web.soon.tabCheques')} hint={t('web.soon.chequesHint')} end={<OpenForm form={forms.cheque} onOpen={setForm} />}>
            <EmptyTable label={t('web.soon.tabCheques')} columns={['web.soon.chequeNumber', 'web.soon.chequeKind', 'web.soon.party', 'web.soon.bank', 'web.soon.dueDate', 'web.payments.amount', 'web.payments.status']} />
          </Block>
        )}
        {tab === 'journal' && <Journals admin={admin} me={me} />}
        {tab === 'compare' && <IntegrityReport key={version} admin={admin} me={me} onEntry={setEntry} />}
        {tab === 'expenses' && <ExpensesPanel admin={admin} me={me} adding={addingExpense} onAdding={setAddingExpense} />}
      </TabbedView>
      {form && <PlannedForm form={form} onClose={() => setForm(null)} />}
      {entry && <EntryWindow key={entry} admin={admin} id={entry} mayPost={false} onOpen={setEntry} onClose={() => setEntry(null)} onReversed={() => setEntry(null)} />}
      {paying && (
        <FormModal title={t('web.c360.newPayment')} wide onClose={() => setPaying(false)}>
          <RecordForm admin={admin} canRefund={can(me, ...Permissions.managePayments)} onSaved={(message) => { setPaying(false); setSaved(message); setVersion((v) => v + 1) }} />
        </FormModal>
      )}
    </section>
  )
}

// The numbers on top; each only for who may see it, and one that has no source is left out.
function Totals({ admin, me }: { admin: AdminApi; me: Me }) {
  const [debts, payables, books] = [can(me, 'payments.read'), can(me, ...Permissions.purchasePrices), can(me, ...Permissions.finance)]
  const load = useLoad(useCallback(async () => {
    const { from, to } = thisYear()
    const [ageing, owed, sheet, flow, profit] = await Promise.all([debts ? admin.receivablesAgeing() : null, payables ? admin.payables() : null, books ? admin.balanceSheet(to) : null, books ? admin.cashFlow(to, to) : null, books ? admin.profitLoss(from, to) : null])
    return { ageing, owed, started: Boolean(sheet && sheet.rows.length > 0), cash: flow?.closing ?? 0, profit: profit?.totals.netProfit ?? 0 }
  }, [admin, debts, payables, books]))
  if (load.error) return <p role="alert" className="text-sm text-red-700">{load.error}</p>
  const d = load.data
  if (!d) return null
  const sums = (rows: { currency: string; value: number }[]) => moneyList(rows.filter((r) => r.value !== 0).map((r) => ({ currency: r.currency, total: r.value })))
  return (
    <Figures items={[
      ...(d.ageing ? [{ label: t('web.soon.totalReceivables'), value: sums(d.ageing.totals.map((x) => ({ currency: x.currency, value: x.total }))) }] : []),
      ...(d.owed ? [{ label: t('web.soon.totalPayables'), value: sums(d.owed.map((x) => ({ currency: x.currency, value: x.owed }))) }] : []),
      ...(books ? [{ label: t('web.soon.cashAndBank'), value: d.started ? money(d.cash, 'IQD') : undefined }] : []),
      ...(d.ageing ? [{ label: t('web.biz.overdueInvoices'), value: sums(d.ageing.totals.map((x) => ({ currency: x.currency, value: x.overdue }))) }] : []),
      ...(books ? [{ label: t('web.soon.netProfit'), value: d.started ? money(d.profit, 'IQD') : undefined, note: t('web.biz.thisYear') }] : []),
    ]} />
  )
}

function AllDebts({ admin, version, list = false }: { admin: AdminApi; version: number; list?: boolean }) {
  const load = useLoad(useCallback(() => { void version; return admin.receivablesAgeing() }, [admin, version]))
  return <><LoadState load={{ ...load, data: load.data ? [load.data] : null }} />{load.data && <AgeingSums report={load.data} />}{list && load.data && <AgeingList report={load.data} fileHref={customerFileHash} />}</>
}

function CashFlow({ admin, version }: { admin: AdminApi; version: number }) {
  const [currency, setCurrency] = useState('IQD')
  const months = lastMonths(iraqToday(), 6)
  const from = `${months[0]}-01`
  const rows = useLoad(useCallback(() => { void version; return admin.dailyCash(from, iraqToday()) }, [admin, from, version]))
  return (
    <Block title={t('web.soon.cashFlow')} hint={t('web.soon.cashFlowHint')} end={
      <div className="flex gap-1" role="group" aria-label={t('web.daily.currency')}>
        {['IQD', 'USD'].map((x) => <button key={x} type="button" className={`px-2.5 py-0.5 text-xs ${currency === x ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-600'}`} aria-pressed={currency === x} onClick={() => setCurrency(x)}>{x}</button>)}
      </div>
    }>
      {rows.error && <p role="alert" className="text-sm text-red-700">{rows.error}</p>}
      {rows.data && <FlowChart months={monthlyFlow(rows.data, months, currency)} currency={currency} />}
    </Block>
  )
}

function LatestPayments({ admin, version, onOpen }: { admin: AdminApi; version: number; onOpen: () => void }) {
  const list = useLoad(useCallback(async () => { void version; return (await admin.payments('')).slice(0, 10) }, [admin, version]))
  return (
    <Block title={t('web.soon.latest')} hint={t('web.soon.latestHint')} end={<button type="button" className="tool-button text-sm" onClick={onOpen}>{t('web.tab.payments')}</button>}>
      <LoadState load={list} empty={t('web.payments.none')} />
      {list.data && list.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-sm">
          <thead><tr>{(['web.payments.number', 'web.payments.date', 'web.soon.type', 'web.payments.customer', 'web.payments.note', 'web.payments.amount', 'web.payments.status'] as const).map((k) => <th key={k}>{t(k)}</th>)}</tr></thead>
          <tbody>
            {list.data.map((p) => (
              <tr key={p.id}>
                <td>{p.number}</td><td>{p.createdAt.slice(0, 10)}</td>
                <td>{t(p.direction === 'out' ? 'web.statement.kind.refund' : 'web.statement.kind.payment')}</td>
                <td>{p.customerCode} · {p.customerName}</td>
                <td>{[p.orderNumber, p.reference, p.note].filter(Boolean).join(' · ') || '—'}</td>
                <td>{p.direction === 'out' && '− '}{money(p.amount, p.currency)}</td>
                <td><Status value={p.status}>{t(`web.payments.status.${p.status}` as TextKey)}</Status></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </Block>
  )
}

function Receivables({ admin }: { admin: AdminApi }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const id = customer?.id
  const balance = useLoad(useCallback(async () => (id ? { id, items: (await admin.customerBalance(id)).items } : null), [admin, id]))
  const items = balance.data?.id === id ? balance.data?.items : undefined
  return (
    <>
      <Block title={t('web.soon.oneCustomer')} hint={t('web.soon.oneCustomerHint')}>
        <div className="flex flex-wrap gap-4"><CustomerPicker admin={admin} value={customer} onChange={setCustomer} /></div>
        {balance.error && <p role="alert" className="text-sm text-red-700">{balance.error}</p>}
        {items?.length === 0 && <p className="text-sm text-slate-600">{t('web.statement.none')}</p>}
        {items && items.length > 0 && <Figures items={items.map((b) => ({ label: `${t('web.payments.owes')} · ${b.currency}`, value: money(b.balance, b.currency), note: `${t('web.payments.confirmedTotal')}: ${money(b.confirmed, b.currency)}` }))} />}
        {customer && <CustomerStatement key={customer.id} admin={admin} customerId={customer.id} />}
      </Block>
      <Block title={t('web.soon.allReceivables')} hint={t('web.soon.allReceivablesHint')}>
        <AllDebts admin={admin} version={0} list />
      </Block>
    </>
  )
}
