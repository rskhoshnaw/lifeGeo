import { useCallback, useState, type FormEvent } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type MoneyAccount, type Supplier, type SupplierBill, type SupplierPayment } from '../api/admin.ts'
import { moneyProblemKey, parseMoney, type MoneyParse } from '../pages/moneyInput.ts'
import { supplierPaymentSheet } from './documentData.ts'
import { PaperButton } from './PaperButton.tsx'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge, type Tone } from './Badge.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { money } from './money.ts'
import { AddButton } from './PageHead.tsx'
import { Block, Figures } from './Planned.tsx'
import { askReverse, BackBadge, DocNumber, ltr, MoreRows } from './purchaseParts.tsx'
import { LoadFailed, LoadState, Skeleton } from './states.tsx'
import { BillWindow } from './SupplierBills.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { usePages } from './usePages.ts'

const tones: Record<SupplierPayment['status'], Tone> = { submitted: 'warn', approved: 'good', rejected: 'bad', cancelled: 'neutral' }

/** What we owe, the bills that are open, and the payments with their approval (plan step 5.156). */
export function SupplierPayables({ admin, me, paying, onPaying }: { admin: AdminApi; me: Me; paying: boolean; onPaying: (on: boolean) => void }) {
  const write = can(me, ...Permissions.supplierBills)
  const [version, setVersion] = useState(0)
  const [bill, setBill] = useState<SupplierBill | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const totals = useLoad(useCallback(() => { void version; return admin.payables() }, [admin, version]))
  const bills = usePages(useCallback((before?: number) => { void version; return admin.supplierBills({ open: true }, before) }, [admin, version]))
  const changed = (text: string | null) => { onPaying(false); setBill(null); setOpen(null); setMessage(text); setVersion((v) => v + 1) }
  const today = iraqToday()
  return (
    <>
      {message && <p role="status" className="tile text-sm text-green-800">{message}</p>}
      {totals.error && <LoadFailed message={totals.error} onRetry={totals.reload} />}
      {totals.data?.map((p) => <Figures key={p.currency} items={[['web.buy.owed', p.owed] as const, ['web.buy.overdue', p.overdue] as const, ['web.buy.dueWeek', p.dueThisWeek] as const, ['web.buy.credit', p.credit] as const].map(([k, v]) => ({ label: t(k), value: money(v, p.currency) }))} />)}
      <Block title={t('web.buy.openBills')} hint={t('web.soon.payablesHint')} end={write && <AddButton label={t('web.soon.paySupplier')} onClick={() => { setMessage(null); onPaying(true) }} />}>
        <LoadState load={bills.first} empty={t('web.buy.noDebt')} />
        {bills.rows.length > 0 && (
          <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.buy.openBills')}>
            <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.buy.remaining')}</th>{write && <th />}<th>{t('web.soon.supplier')}</th><th>{t('web.soon.dueDate')}</th><th>{t('web.payments.amount')}</th></tr></thead>
            <tbody>{bills.rows.map((b) => (
              <tr key={b.id}>
                <td><DocNumber number={b.number} date={b.date} onOpen={() => setOpen(b.id)} /></td><td className="font-semibold whitespace-nowrap">{money(b.remaining ?? 0, b.currency)}</td>
                {write && <td><button className="tool-button" aria-label={t('web.buy.payBill', { number: b.number })} onClick={() => { setMessage(null); setBill(b) }}>{t('web.buy.pay')}</button></td>}
                <td>{b.supplierName}</td><td><bdi dir="ltr" className="whitespace-nowrap">{b.dueDate}</bdi>{b.dueDate < today && <> <Badge tone="bad">{t('web.buy.overdue')}</Badge></>}</td><td className="whitespace-nowrap">{money(b.total, b.currency)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <MoreRows list={bills} />
      </Block>
      <Payments admin={admin} me={me} version={version} onChanged={() => changed(null)} />
      {(paying || bill) && write && <FormModal title={t('web.soon.paySupplier')} wide onClose={() => { onPaying(false); setBill(null) }}><PayForm admin={admin} bill={bill} onDone={() => changed(t('web.buy.paymentAsked'))} /></FormModal>}
      {open && <BillWindow admin={admin} id={open} write={write} onClose={() => setOpen(null)} onChanged={() => changed(null)} />}
    </>
  )
}

function Payments({ admin, me, version, onChanged }: { admin: AdminApi; me: Me; version: number; onChanged: () => void }) {
  const approve = can(me, ...Permissions.approveFinance)
  const write = can(me, ...Permissions.supplierBills)
  const [status, setStatus] = useState('')
  const list = usePages(useCallback((before?: number) => { void version; return admin.supplierPayments({ status }, before) }, [admin, status, version]))
  const action = useAction(onChanged)
  async function decide(p: SupplierPayment, to: 'approved' | 'rejected' | 'cancelled') {
    const values = await ask({
      title: t(`web.buy.paymentAction.${to}`, { number: ltr(p.number) }), confirm: t(to === 'cancelled' ? 'web.buy.cancel' : `web.buy.action.${to}`), danger: to !== 'approved',
      text: to === 'approved' ? t('web.buy.approvePaymentText', { amount: money(p.amount, p.currency), account: p.accountName, supplier: p.supplierName }) : undefined,
      fields: to === 'approved' ? [] : [{ label: t('web.buy.why'), required: true, multiline: true, maxLength: 500 }],
    })
    if (values) void action.run(() => admin.decideSupplierPayment(p.id, to, values[0] ?? null))
  }
  async function reverse(p: SupplierPayment) {
    const back = await askReverse(p)
    if (back) void action.run(() => admin.reversePurchasing('supplier-payments', p.id, back))
  }
  return (
    <Block title={t('web.buy.payments')} hint={t('web.buy.paymentsHint')}>
      <div className="toolbar"><Field><select aria-label={t('web.payments.status')} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{t('web.payments.all')}</option>{(['submitted', 'approved', 'rejected', 'cancelled'] as const).map((s) => <option key={s} value={s}>{t(`web.buy.status.${s}`)}</option>)}</select></Field></div>
      <LoadState load={list.first} empty={t(status ? 'web.buy.noneFound' : 'web.buy.noPayments')} />
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.buy.payments')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.payments.amount')}</th><th>{t('web.payments.status')}</th>{(approve || write) && <th />}<th>{t('web.soon.supplier')}</th><th>{t('web.soon.fromAccount')}</th><th>{t('web.soon.bill')}</th><th>{t('web.payments.note')}</th></tr></thead>
          <tbody>{list.rows.map((p) => (
            <tr key={p.id}>
              <td><DocNumber number={p.number} date={p.date} /><PaperButton admin={admin} sheet={() => supplierPaymentSheet(p)} number={p.number} /></td><td className="whitespace-nowrap">{money(p.amount, p.currency)}{p.currency !== p.settledCurrency && <span className="block text-slate-600">{t('web.buy.settles', { amount: money(p.settledAmount, p.settledCurrency) })}</span>}</td>
              <td>{p.reversesId || p.reversedById ? <BackBadge of={p} /> : <><Badge tone={tones[p.status]}>{t(`web.buy.status.${p.status}`)}</Badge>{p.firstApprovedBy && <span className="block text-xs text-slate-600">{t('web.approve.firstBy', { name: ltr(p.firstApprovedBy) })}</span>}</>}</td>
              {(approve || write) && <td><span className="flex flex-wrap gap-1">
                {p.status === 'submitted' && approve && (['approved', 'rejected'] as const).map((s) => <button key={s} className={`tool-button ${s === 'approved' ? 'bg-brand-700' : 'danger-button'}`} disabled={action.busy} aria-label={t(`web.buy.paymentAction.${s}`, { number: p.number })} onClick={() => void decide(p, s)}>{t(`web.buy.action.${s}`)}</button>)}
                {p.status === 'submitted' && write && <button className="tool-button" disabled={action.busy} aria-label={t('web.buy.paymentAction.cancelled', { number: p.number })} onClick={() => void decide(p, 'cancelled')}>{t('web.buy.cancel')}</button>}
                {p.status === 'approved' && approve && !p.reversesId && !p.reversedById && <button className="tool-button" disabled={action.busy} aria-label={t('web.buy.reverseOf', { number: p.number })} onClick={() => void reverse(p)}>{t('web.gl.reverse')}</button>}
              </span></td>}
              <td>{p.supplierName}</td><td>{p.accountName}</td><td>{p.billNumber ? <bdi dir="ltr" className="whitespace-nowrap">{p.billNumber}</bdi> : '—'}</td><td>{[p.reference, p.note, p.decisionNote].filter(Boolean).join(' · ') || '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <MoreRows list={list} />
    </Block>
  )
}

/** Asks for a payment. Of one bill, or of the oldest debt; from an account in another currency both amounts are typed. */
function PayForm({ admin, bill, onDone }: { admin: AdminApi; bill: SupplierBill | null; onDone: () => void }) {
  const load = useLoad(useCallback(async () => { const [accounts, suppliers] = await Promise.all([admin.moneyAccounts(), admin.suppliers()]); return { accounts: accounts.filter((a) => a.isActive), suppliers } }, [admin]))
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  return load.data ? <PayFields admin={admin} bill={bill} {...load.data} onDone={onDone} /> : <Skeleton />
}

function PayFields({ admin, bill, accounts, suppliers, onDone }: { admin: AdminApi; bill: SupplierBill | null; accounts: MoneyAccount[]; suppliers: Supplier[]; onDone: () => void }) {
  const [id] = useState(() => crypto.randomUUID())
  const today = iraqToday()
  const [value, setValue] = useState({ supplierId: bill?.supplierId ?? '', billId: bill?.id ?? '', accountId: '', debt: bill?.currency ?? 'IQD', settled: bill?.remaining ? String(bill.remaining) : '', out: '', date: today, reference: '', note: '' })
  const bills = useLoad(useCallback(async () => (value.supplierId ? admin.supplierBills({ supplierId: value.supplierId, open: true }) : []), [admin, value.supplierId]))
  const action = useAction()
  const account = accounts.find((a) => a.id === value.accountId)
  const chosen = bills.data?.find((b) => b.id === value.billId) ?? (bill?.id === value.billId ? bill : undefined)
  const exchange = !!account && account.currency !== value.debt
  // The rest of the bill as it was filled in is that number, also when it has three decimals.
  const settled: MoneyParse = chosen?.remaining && value.settled === String(chosen.remaining) ? { value: chosen.remaining } : parseMoney(value.settled, value.debt)
  const out = exchange ? parseMoney(value.out, account.currency) : settled
  const wrong = (text: string, found: MoneyParse, currency: string) => (text.trim() && found.problem ? t(moneyProblemKey(found.problem), { currency }) : null)
  async function submit(event: FormEvent) {
    event.preventDefault()
    const input = { id, supplierId: value.supplierId, billId: value.billId || null, accountId: value.accountId, amount: out.value!, settledCurrency: value.debt, settledAmount: settled.value!, date: value.date, reference: value.reference.trim() || null, note: value.note.trim() || null }
    if (await action.run(async () => (await admin.createSupplierPayment(input), true))) onDone()
  }
  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <Field><select required aria-label={t('web.soon.supplier')} value={value.supplierId} onChange={(e) => setValue({ ...value, supplierId: e.target.value, billId: '', debt: suppliers.find((s) => s.id === e.target.value)?.currency ?? value.debt })}><option value="">—</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      <Field><select aria-label={t('web.soon.bill')} value={value.billId} onChange={(e) => { const b = bills.data?.find((x) => x.id === e.target.value); setValue({ ...value, billId: e.target.value, ...(b ? { debt: b.currency, settled: String(b.remaining ?? '') } : {}) }) }}>
        <option value="">{t('web.buy.noBill')}</option>{(bills.data ?? (bill ? [bill] : [])).map((b) => <option key={b.id} value={b.id}>{b.number} · {money(b.remaining ?? 0, b.currency)}</option>)}
      </select></Field>
      <Field><select aria-label={t('web.buy.debtCurrency')} disabled={!!value.billId} value={value.debt} onChange={(e) => setValue({ ...value, debt: e.target.value })}><option>IQD</option><option>USD</option></select></Field>
      <Field><select required aria-label={t('web.soon.fromAccount')} value={value.accountId} onChange={(e) => setValue({ ...value, accountId: e.target.value })}><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></Field>
      <Field problem={wrong(value.settled, settled, value.debt)}><input inputMode="decimal" dir="ltr" required aria-label={exchange ? t('web.buy.amountSettled', { currency: value.debt }) : t('web.payments.amount')} value={value.settled} onChange={(e) => setValue({ ...value, settled: e.target.value })} /></Field>
      {exchange && <Field problem={wrong(value.out, out, account.currency)}><input inputMode="decimal" dir="ltr" required aria-label={t('web.buy.amountPaid', { currency: account.currency })} value={value.out} onChange={(e) => setValue({ ...value, out: e.target.value })} /></Field>}
      <Field><input type="date" required max={today} aria-label={t('web.payments.date')} value={value.date} onChange={(e) => setValue({ ...value, date: e.target.value })} /></Field>
      <Field><input maxLength={80} dir="ltr" aria-label={t('web.payments.reference')} value={value.reference} onChange={(e) => setValue({ ...value, reference: e.target.value })} /></Field>
      <Field wide><input maxLength={500} aria-label={t('web.payments.note')} value={value.note} onChange={(e) => setValue({ ...value, note: e.target.value })} /></Field>
      <div className="space-y-3 sm:col-span-2">
        {chosen && settled.value !== undefined && settled.value > (chosen.remaining ?? 0) && <p role="status" className="text-amber-800">{t('web.buy.moreThanBill', { amount: money(chosen.remaining ?? 0, chosen.currency) })}</p>}
        {account && out.value !== undefined && out.value > account.balance && <p role="status" className="text-amber-800">{t('web.treasury.below', { balance: money(account.balance, account.currency) })}</p>}
        {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
        <button className="tool-button bg-brand-700" disabled={action.busy || !value.supplierId || !account || !settled.value || !out.value}>{t('web.buy.askPayment')}</button>
      </div>
    </form>
  )
}
