import { LoadState, NoAccess } from '../components/states.tsx'
import { SupplierPayables } from '../components/SupplierPayables.tsx'
import { useCallback, useState } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Customer, type Me } from '../api/admin.ts'
import { ageing, lastMonths, monthlyFlow } from '../components/accountingData.ts'
import { CustomerPicker } from '../components/CustomerPicker.tsx'
import { CustomerStatement } from '../components/CustomerStatement.tsx'
import { DailyCash } from '../components/DailyCash.tsx'
import { FlowChart } from '../components/FlowChart.tsx'
import { MoneyAccounts } from '../components/MoneyAccounts.tsx'
import { FormModal } from '../components/Modal.tsx'
import { money } from '../components/money.ts'
import { AddButton, Status } from '../components/PageHead.tsx'
import { Block, DashTable, EmptyTable, Figures, OpenForm, PlannedForm, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { forms, type FormDef } from '../components/plannedForms.ts'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { AccountingState, IntegrityReport, StartAccounting } from '../components/StartAccounting.tsx'
import { EntryWindow, Journals } from './JournalsPage.tsx'
import { RecordForm } from './PaymentsPage.tsx'

// The accounting overview (design guide 4.9). Money from customers is real (payments, daily cash, statement of one customer); and so are the journal vouchers, cash boxes, bank accounts and supplier payments; cheques and expenses have no server side.
export function AccountingPage({ admin, me, pages, onOpen, onNewJournal, onLedger }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void; onNewJournal: () => void; onLedger: (accountId: string) => void }) {
  const [tab, setTab] = useState('overview')
  const [form, setForm] = useState<FormDef | null>(null)
  const [paying, setPaying] = useState(false)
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
        <OpenForm form={forms.expense} onOpen={setForm} />
      </PlannedHead>
      {saved && <p role="status" className="tile text-sm text-green-800">{saved}</p>}
      <TabbedView name="accounting" label={t('web.tab.accounting')} value={tab} onChange={setTab} items={tabs.map(([id, label]) => ({ id, label: t(label) }))}>
        {tab === 'overview' && (
          <>
            {finance && <AccountingState key={version} admin={admin} me={me} onPrepare={() => { setSaved(null); setStarting(true) }} onCompare={() => setTab('compare')} />}
            <Figures items={(['web.soon.totalReceivables', 'web.soon.totalPayables', 'web.soon.cashAndBank', 'web.soon.overdueCheques', 'web.soon.netProfit'] as const).map((k) => ({ label: t(k) }))} />
            <div className="grid gap-5 lg:grid-cols-2">
              {cash && <CashFlow admin={admin} version={version} />}
              <Block title={t('web.soon.ageing')} hint={t('web.soon.ageingHint')}><DashTable label={t('web.soon.ageing')} columns={[t('web.soon.ageColumn'), t('web.soon.invoiceCount'), t('web.payments.amount')]} rows={ageing} /></Block>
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
            <Block title={t('web.soon.reconcile')}><OpenForm form={forms.reconcile} onOpen={setForm} /></Block>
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
        {tab === 'expenses' && (
          <Block title={t('web.soon.tabExpenses')} hint={t('web.soon.expensesHint')} end={<OpenForm form={forms.expense} onOpen={setForm} />}>
            <EmptyTable label={t('web.soon.tabExpenses')} columns={['web.payments.number', 'web.payments.date', 'web.soon.expenseKind', 'web.soon.fromAccount', 'web.payments.amount', 'web.payments.status']} />
          </Block>
        )}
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
        <EmptyTable label={t('web.soon.allReceivables')} columns={['web.payments.customer', 'web.soon.age30', 'web.soon.age60', 'web.soon.ageOver', 'web.payments.owes']} />
      </Block>
    </>
  )
}
