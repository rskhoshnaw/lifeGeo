import { useCallback, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Banknote, Coins, CreditCard, Download, FileWarning, Landmark, PiggyBank, Plus, Receipt, Scale, Undo2 } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type Customer, type Me } from '../api/admin.ts'
import { Aging } from '../components/Aging.tsx'
import { CurrencySwitch } from '../components/CurrencySwitch.tsx'
import { BalanceLines } from '../components/customerParts.tsx'
import { CustomerPick } from '../components/CustomerPick.tsx'
import { CustomerStatement } from '../components/CustomerStatement.tsx'
import { dailyCashCsv } from '../components/dailyCashCsv.ts'
import { addDays, niceMax, sumMoney, type Money } from '../components/dashboardData.ts'
import { downloadText } from '../components/download.ts'
import { Field } from '../components/Field.tsx'
import { amount, number, word } from '../components/figures.ts'
import { KpiCard, MoneyValue, SoonKpi } from '../components/KpiCard.tsx'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, Status } from '../components/PageHead.tsx'
import { Block, DataTable, SoonButton, SoonForm, SoonHead, SoonTable, type SoonField } from '../components/Planned.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { t, type TextKey } from '../i18n.ts'
import { RecordForm } from './PaymentsPage.tsx'

type Form = 'voucher' | 'paySupplier' | 'expense' | 'check' | 'account'
const forms: Record<Form, { fields: SoonField[]; lines?: string[] }> = {
  voucher: { fields: [{ name: 'date', type: 'date' }, { name: 'currency', type: 'select' }, { name: 'description', type: 'area' }], lines: ['account', 'description', 'debit', 'credit'] },
  paySupplier: { fields: [{ name: 'supplier', type: 'select' }, { name: 'billNumber', type: 'select' }, { name: 'date', type: 'date' }, { name: 'total', type: 'number' }, { name: 'currency', type: 'select' }, { name: 'paidFrom', type: 'select' }, { name: 'note', type: 'area' }] },
  expense: { fields: [{ name: 'date', type: 'date' }, { name: 'category', type: 'select' }, { name: 'total', type: 'number' }, { name: 'currency', type: 'select' }, { name: 'paidFrom', type: 'select' }, { name: 'receipt' }, { name: 'note', type: 'area' }] },
  check: { fields: [{ name: 'checkNumber' }, { name: 'bank', type: 'select' }, { name: 'party', type: 'select' }, { name: 'total', type: 'number' }, { name: 'currency', type: 'select' }, { name: 'due', type: 'date' }, { name: 'note', type: 'area' }] },
  account: { fields: [{ name: 'name' }, { name: 'bank' }, { name: 'currency', type: 'select' }, { name: 'opening', type: 'number' }] },
}
const planned: { id: string; heads: string[]; add: Form }[] = [
  { id: 'payables', heads: ['supplier', 'billNumber', 'date', 'due', 'total', 'left', 'status'], add: 'paySupplier' },
  { id: 'bank', heads: ['name', 'bank', 'currency', 'inflow', 'outflow', 'balance'], add: 'account' },
  { id: 'checks', heads: ['checkNumber', 'bank', 'party', 'total', 'due', 'status'], add: 'check' },
  { id: 'vouchers', heads: ['number', 'date', 'description', 'debit', 'credit', 'status'], add: 'voucher' },
  { id: 'expenses', heads: ['number', 'date', 'category', 'description', 'total', 'paidFrom', 'status'], add: 'expense' },
]
const text = (id: string) => t(`web.accounting.${id}` as TextKey)
const time = iraqTime()

// Accounting (design guide 4.9). Real: payments, refunds, daily cash and credit, and the statement of one customer. Not on the server: the total of all debts,
// suppliers, bank and cash boxes, checks, vouchers, expenses and profit; those parts show the design and a dash.
export function AccountingPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState('overview')
  const [form, setForm] = useState<Form | null>(null)
  const [receiving, setReceiving] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [month, setMonth] = useState(() => iraqToday().slice(0, 7))
  const [kind, setKind] = useState('')
  const [currency, setCurrency] = useState('IQD')
  const showCash = can(me, ...Permissions.reports)
  const showPayments = pages.includes('payments')
  const today = iraqToday()
  // Six months that end with the chosen one; the server gives at most 366 days at once.
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5))
  const from = `${months[0]!}-01`
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1)
  const to = last < today ? last : today
  const cash = useLoad(useCallback(async () => {
    void version
    return showCash ? await admin.dailyCash(from, to) : null
  }, [admin, showCash, from, to, version]))
  const payments = useLoad(useCallback(async () => {
    void version
    return showPayments ? await admin.payments('') : null
  }, [admin, showPayments, version]))
  const rows = cash.data?.filter((r) => r.day.startsWith(month)) ?? []
  const sum = (pick: 'cashSales' | 'creditSales' | 'received' | 'paidOut'): Money[] => sumMoney(rows.map((r) => ({ currency: r.currency, total: r[pick] }))).filter((m) => m.total !== 0)
  const flow = months.map((m) => {
    const own = (cash.data ?? []).filter((r) => r.day.startsWith(m) && r.currency === currency)
    return { month: m, received: own.reduce((s, r) => s + r.received, 0), paidOut: own.reduce((s, r) => s + r.paidOut, 0) }
  })
  const list = (payments.data ?? []).filter((p) => (kind === 'refund' ? p.direction === 'out' : kind === 'receipt' ? p.direction !== 'out' : kind === ''))

  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.accounting')} hint={text('hint')} missing={text('missing')}>
        {can(me, ...Permissions.recordPayments) && <AddButton label={t('web.c360.newPayment')} onClick={() => { setSaved(null); setReceiving(true) }} />}
        <SoonButton label={text('reconcile')} icon={Landmark} />
        {showCash && <button className="tool-button" disabled={!cash.data?.length} onClick={() => downloadText(`daily-cash-${from}-${to}.csv`, dailyCashCsv(cash.data ?? []), 'text/csv;charset=utf-8')}><Download className="size-4" aria-hidden="true" />{text('exportCash')}</button>}
      </SoonHead>
      {saved && <p role="status" className="tile text-sm text-green-800">{saved}</p>}
      <Tabs name="accounting" label={t('web.tab.accounting')} value={tab} onChange={setTab} items={['overview', 'receivables', ...planned.map((p) => p.id)].map((id) => ({ id, label: text(id) }))} />

      <TabPanel name="accounting" id="overview" active={tab === 'overview'} className="space-y-6">
        {showCash && (
          <>
            <div className="toolbar"><Field><input type="month" aria-label={t('web.kpiCompare.month')} max={today.slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field></div>
            {cash.error && <p role="alert" className="text-sm text-red-700">{cash.error}</p>}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard label={t('web.daily.cashSales')} icon={Banknote} tone="brand" value={cash.data ? <MoneyValue list={sum('cashSales')} /> : '…'} />
              <KpiCard label={t('web.daily.creditSales')} icon={CreditCard} tone="info" value={cash.data ? <MoneyValue list={sum('creditSales')} /> : '…'} />
              <KpiCard label={t('web.daily.received')} icon={ArrowDownLeft} tone="good" value={cash.data ? <MoneyValue list={sum('received')} /> : '…'} />
              <KpiCard label={t('web.daily.paidOut')} icon={Undo2} tone="bad" value={cash.data ? <MoneyValue list={sum('paidOut')} /> : '…'} />
            </div>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <SoonKpi label={text('allReceivables')} icon={ArrowDownLeft} />
          <SoonKpi label={text('allPayables')} icon={ArrowUpRight} />
          <SoonKpi label={text('cashBank')} icon={Coins} />
          <SoonKpi label={text('overdue')} icon={FileWarning} />
          <SoonKpi label={text('profit')} icon={PiggyBank} />
        </div>
        <div className="grid gap-6 lg:grid-cols-12">
          {showCash && (
            <div className="min-w-0 lg:col-span-7">
              <Block title={text('flow')} hint={text('flowHint')} end={<CurrencySwitch value={currency} onChange={setCurrency} />}>
                <FlowChart rows={flow} currency={currency} />
              </Block>
            </div>
          )}
          <div className={`min-w-0 ${showCash ? 'lg:col-span-5' : 'lg:col-span-12'}`}><Aging /></div>
        </div>
        {showPayments && (
          <Block title={text('recent')} hint={text('recentHint')} end={
            <Field><select aria-label={word('type')} value={kind} onChange={(e) => setKind(e.target.value)}>
              {['', 'receipt', 'refund'].map((k) => <option key={k} value={k}>{k === '' ? t('web.payments.all') : text(`kind.${k}`)}</option>)}
              {['voucher', 'supplierPay', 'expense'].map((k) => <option key={k} disabled>{text(`kind.${k}`)} — {t('web.planned.badge')}</option>)}
            </select></Field>
          }>
            {payments.error && <p role="alert" className="text-sm text-red-700">{payments.error}</p>}
            <DataTable label={text('recent')} empty={payments.data ? t('web.payments.none') : '…'} heads={['number', 'date', 'type', 'party', 'description', 'total', 'status'].map(word)}
              rows={list.slice(0, 15).map((p) => [
                p.number, time.format(new Date(p.createdAt)), text(p.direction === 'out' ? 'kind.refund' : 'kind.receipt'), <bdi key="c">{p.customerCode} · {p.customerName}</bdi>,
                [t(`web.payments.method.${p.method}` as TextKey), p.orderNumber, p.note].filter(Boolean).join(' · '),
                `${p.direction === 'out' ? '−' : ''}${amount(p.amount, p.currency)}`, <Status key="s" value={p.status}>{t(`web.payments.status.${p.status}` as TextKey)}</Status>,
              ])} />
            <button className="mt-4 text-sm text-brand-700 underline underline-offset-4" onClick={() => onOpen('payments')}>{text('allPayments')}</button>
          </Block>
        )}
      </TabPanel>

      <TabPanel name="accounting" id="receivables" active={tab === 'receivables'} className="space-y-6">
        {tab === 'receivables' && showPayments && pages.includes('customers') && <Receivable admin={admin} />}
        <Block title={text('allReceivables')} hint={text('receivablesHint')}>
          <SoonTable label={text('allReceivables')} heads={['party', 'days30', 'days60', 'days90', 'total', 'lastPayment'].map(word)} />
        </Block>
      </TabPanel>

      {planned.map((p) => (
        <TabPanel key={p.id} name="accounting" id={p.id} active={tab === p.id}>
          <Block title={text(p.id)} hint={text(`${p.id}Hint`)} end={<button className="tool-button text-sm" onClick={() => setForm(p.add)}><Plus className="size-4" aria-hidden="true" />{text(`new.${p.add}`)}</button>}>
            <SoonTable label={text(p.id)} heads={p.heads.map(word)} />
            {p.id === 'vouchers' && <p className="mt-4 flex items-center gap-2 text-sm text-slate-600"><Scale className="size-4 shrink-0" aria-hidden="true" />{text('balanced')}</p>}
            {p.id === 'expenses' && <p className="mt-4 flex items-center gap-2 text-sm text-slate-600"><Receipt className="size-4 shrink-0" aria-hidden="true" />{text('receiptRule')}</p>}
          </Block>
        </TabPanel>
      ))}
      {form && <SoonForm title={text(`new.${form}`)} {...forms[form]} onClose={() => setForm(null)} />}
      {receiving && (
        <FormModal title={t('web.c360.newPayment')} wide onClose={() => setReceiving(false)}>
          <RecordForm admin={admin} canRefund={can(me, ...Permissions.managePayments)} onSaved={(message) => { setReceiving(false); setSaved(message); setVersion((v) => v + 1) }} />
        </FormModal>
      )}
    </section>
  )
}

function shiftMonth(month: string, by: number): string {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + by)
  return d.toISOString().slice(0, 7)
}

/** The account of one customer: what he owes and every line behind it. */
function Receivable({ admin }: { admin: AdminApi }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const id = customer?.id
  const balance = useLoad(useCallback(async () => (id ? { id, items: (await admin.customerBalance(id)).items } : null), [admin, id]))
  return (
    <Block title={text('oneCustomer')} hint={text('oneCustomerHint')}>
      <div className="flex flex-wrap gap-4"><CustomerPick admin={admin} value={id ?? ''} onChange={setCustomer} /></div>
      {balance.error && <p role="alert" className="text-sm text-red-700">{balance.error}</p>}
      {id && balance.data?.id === id && <div className="mt-4 space-y-1"><BalanceLines items={balance.data.items} /><CustomerStatement key={id} admin={admin} customerId={id} /></div>}
    </Block>
  )
}

/** Money in and money back per month: one axis, one currency, time from left to right; the same numbers are in the table. */
function FlowChart({ rows, currency }: { rows: { month: string; received: number; paidOut: number }[]; currency: string }) {
  const top = niceMax(Math.max(...rows.map((r) => Math.max(r.received, r.paidOut))))
  const short = (value: number) => value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })
  const bars = [['received', 'bg-chart-1'], ['paidOut', 'bg-chart-2']] as const
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4 text-xs text-slate-600">{bars.map(([k, tone]) => <span key={k} className="flex items-center gap-1.5"><span className={`size-2.5 rounded-sm ${tone}`} />{t(`web.daily.${k}`)}</span>)}</div>
      <div dir="ltr" className="flex gap-3" role="img" aria-label={`${text('flow')}, ${currency}`}>
        <div className="flex h-52 flex-col justify-between text-end text-xs leading-none text-slate-500"><span>{short(top)}</span><span>{short(top / 2)}</span><span>0</span></div>
        <div className="grid min-w-0 flex-1 grid-cols-6">
          {rows.map((r) => (
            <div key={r.month} className="min-w-0">
              <div className="flex h-52 items-end justify-center gap-0.5 border-b" title={`${r.month}\n${bars.map(([k]) => `${t(`web.daily.${k}`)}: ${number(r[k])}`).join('\n')} ${currency}`}>
                {bars.map(([k, tone]) => <span key={k} className={`w-1/4 max-w-6 rounded-t ${tone}`} style={{ height: `${(r[k] / top) * 100}%` }} />)}
              </div>
              <div className="mt-2 text-center text-xs text-slate-500">{r.month.slice(5)}<span className="max-sm:hidden">/{r.month.slice(0, 4)}</span></div>
            </div>
          ))}
        </div>
      </div>
      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-slate-600">{t('web.dash.asTable')}</summary>
        <DataTable label={text('flow')} empty="" heads={[t('web.kpiCompare.month'), t('web.daily.received'), t('web.daily.paidOut')]} rows={rows.map((r) => [r.month, number(r.received), number(r.paidOut)])} />
      </details>
    </div>
  )
}
