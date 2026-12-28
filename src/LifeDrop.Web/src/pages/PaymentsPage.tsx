import { iraqTime } from '../components/when.ts'
import { ListState } from '../components/States.tsx'
import { Download } from 'lucide-react'
import { BulkBar, BulkResult, each, Tick, TickAll, useTicks } from '../components/Bulk.tsx'
import { csvText } from '../components/reportCsv.ts'
import { downloadText } from '../components/download.ts'
import type { PageStart } from '../components/pageStart.ts'
import { askReason, askSure, askValue } from '../components/ask.tsx'
import { AddButton, Facts, PageHead, Status } from '../components/PageHead.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Field } from '../components/Field.tsx'
import { moneyProblemKey, parseMoney } from './moneyInput.ts'
import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, can, errorMessage, Permissions, type Me, type Payment } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'

const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const filters = ['', 'collected', 'confirmed', 'voided', 'superseded']

// Payments (plan step 2.5): the list, the record form, and for the finance manager confirm / void / correct. A visitor's payment stays
// "collected" until the finance manager confirms that the money arrived. Nothing is deleted: voided and corrected payments stay with their history.
export function PaymentsPage({ admin, me, start }: { admin: AdminApi; me: Me; start?: PageStart }) {
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState(start?.create ?? false)
  const [saved, setSaved] = useState<string | null>(null)
  const [more, setMore] = useState<Payment[]>([])
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const first = useLoad(useCallback(() => admin.payments(status), [admin, status]))
  const items = [...(first.data ?? []), ...more]
  const ticks = useTicks(items)
  const [bulk, setBulk] = useState<{ done: number; failed: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const waiting = can(me, ...Permissions.managePayments) ? ticks.chosen.filter((p) => p.status === 'collected') : []

  async function confirmChosen() {
    if (!(await askSure(t('web.bulk.confirmPrompt', { count: waiting.length })))) return
    setBusy(true)
    const result = await each(waiting, (p) => p.number, (p) => admin.confirmPayment(p.id), errorMessage)
    setBusy(false)
    setBulk(result)
    ticks.clear()
    refresh()
  }
  const chosenCsv = () => downloadText('payments-selected.csv', csvText(['number', 'customer code', 'customer', 'method', 'direction', 'amount', 'currency', 'status', 'date'], ticks.chosen.map((p) => [p.number, p.customerCode, p.customerName, p.method, p.direction ?? 'in', p.amount, p.currency, p.status, p.createdAt.slice(0, 10)])), 'text/csv;charset=utf-8')

  const refresh = () => {
    setMore([])
    setDone(false)
    first.reload()
  }
  async function loadMore() {
    try {
      const page = await admin.payments(status, items[items.length - 1])
      setMore([...more, ...page])
      if (page.length < 50) setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.payments.title')}>
        {can(me, ...Permissions.recordPayments) && <AddButton label={t('web.c360.newPayment')} onClick={() => { setSaved(null); setCreating(true) }} />}
      </PageHead>
      <div className="toolbar">
        <Field><select aria-label={t('web.payments.filter')} className="rounded border px-2 py-1 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setMore([]); setDone(false); setOpen(null) }}>
          {filters.map((f) => (
            <option key={f} value={f}>
              {f === '' ? t('web.payments.all') : t(`web.payments.status.${f}` as TextKey)}
            </option>
          ))}
        </select></Field>
      </div>
      {bulk && <BulkResult result={bulk} />}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {saved && <p role="status" className="tile text-sm text-green-800">{saved}</p>}
      {creating && (
        <FormModal title={t('web.c360.newPayment')} wide onClose={() => setCreating(false)}>
          <RecordForm admin={admin} canRefund={can(me, ...Permissions.managePayments)} onSaved={(message) => { setCreating(false); setSaved(message); refresh() }} />
        </FormModal>
      )}
      <ListState load={first} none={t('web.payments.none')} />
      {items.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <TickAll ticks={ticks} />
              <th className="py-2">{t('web.payments.number')}</th>
              <th>{t('web.payments.customer')}</th>
              <th>{t('web.payments.method')}</th>
              <th>{t('web.payments.amount')}</th>
              <th>{t('web.payments.status')}</th>
              <th>{t('web.payments.date')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className="border-b">
                <Tick ticks={ticks} id={p.id} name={p.number} />
                <td className="whitespace-nowrap py-2">{p.number}</td>
                <td>
                  {p.customerCode} · {p.customerName}
                </td>
                <td>{t(`web.payments.method.${p.method}` as TextKey)}</td>
                <td>
                  {p.direction === 'out' ? `${t('web.payments.refundMark')} ` : ''}{money(p.amount)} {p.currency}
                </td>
                <td><Status value={p.status}>{t(`web.payments.status.${p.status}` as TextKey)}</Status></td>
                <td className="whitespace-nowrap">{p.createdAt.slice(0, 10)}</td>
                <td className="text-end">
                  <button className="rounded border px-2 py-1" aria-label={t('web.payments.details', { number: p.number })} onClick={() => setOpen(open === p.id ? null : p.id)}>
                    {t('web.payments.view')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {items.length >= 50 && !done && (
        <button className="rounded border px-3 py-1 text-sm" onClick={() => void loadMore()}>
          {t('web.action.loadMore')}
        </button>
      )}
      <BulkBar ticks={ticks}>
        <button className="tool-button" onClick={chosenCsv}><Download className="size-4" aria-hidden="true" />{t('web.bulk.csv')}</button>
        {waiting.length > 0 && <button className="tool-button bg-brand-700" disabled={busy} onClick={() => void confirmChosen()}>{t('web.bulk.confirmPayments', { count: waiting.length })}</button>}
      </BulkBar>
      {open && (
        <FormModal title={t('web.payments.details', { number: items.find((p) => p.id === open)?.number ?? '' })} wide onClose={() => setOpen(null)}>
          <PaymentDetails key={open} admin={admin} me={me} paymentId={open} onChanged={refresh} />
        </FormModal>
      )}
    </section>
  )
}

function PaymentDetails({ admin, me, paymentId, onChanged }: { admin: AdminApi; me: Me; paymentId: string; onChanged: () => void }) {
  const payment = useLoad(useCallback(() => admin.payment(paymentId), [admin, paymentId]))
  const p = payment.data
  const balance = useLoad(useCallback(() => (p ? admin.customerBalance(p.customerId).catch(() => null) : Promise.resolve(null)), [admin, p]))
  const action = useAction(() => {
    payment.reload()
    onChanged()
  })
  const manage = can(me, ...Permissions.managePayments)
  const open = p?.status === 'collected' || p?.status === 'confirmed'

  async function close(kind: 'void' | 'correct') {
    if (!p) return
    const reason = await askReason(t('web.payments.reasonPrompt'), kind === 'void')
    if (!reason) return
    if (kind === 'void') return void action.run(() => admin.voidPayment(p.id, reason))
    const typed = await askValue(t('web.payments.amountPrompt'), String(p.amount), { check: (text) => {
      const { problem, value } = parseMoney(text, p.currency)
      return problem ? t(moneyProblemKey(problem), { currency: p.currency }) : (value ?? 0) > 0 ? null : t('web.error.badData')
    } })
    if (typed === null) return
    const amount = parseMoney(typed, p.currency).value!
    void action.run(() => admin.correctPayment(p.id, { orderId: p.orderId, method: p.method, currency: p.currency, amount, reference: p.reference, note: p.note, reason }))
  }

  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      {(payment.error || action.error) && <p role="alert" className="text-red-700">{payment.error ?? action.error}</p>}
      {p && (
        <>
          <Facts items={[
            [t('web.payments.customer'), `${p.customerCode} · ${p.customerName}`],
            [t('web.payments.amount'), `${p.direction === 'out' ? `${t('web.payments.refundMark')} ` : ''}${money(p.amount)} ${p.currency}`],
            [t('web.payments.status'), <Status value={p.status}>{t(`web.payments.status.${p.status}` as TextKey)}</Status>],
            [t('web.payments.method'), t(`web.payments.method.${p.method}` as TextKey)],
            [t('web.payments.order'), p.orderNumber],
            [t('web.payments.reference'), p.reference],
            [t('web.payments.receivedBy'), p.receivedByEmail],
            [t('web.payments.note'), p.note],
          ]} />
          {p.closedReason && <p>{p.closedReason}</p>}
          {manage && (
            <div className="flex flex-wrap gap-2">
              {p.status === 'collected' && (
                <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => void action.run(() => admin.confirmPayment(p.id))}>
                  {t('web.payments.confirm')}
                </button>
              )}
              {open && (
                <>
                  {p.direction !== 'out' && (
                    <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => close('correct')}>
                      {t('web.payments.correct')}
                    </button>
                  )}
                  <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => close('void')}>
                    {t('web.payments.void')}
                  </button>
                </>
              )}
            </div>
          )}
          <h4 className="font-medium">{t('web.payments.history')}</h4>
          <ul>
            {(p.history ?? []).map((h, i) => (
              <li key={i}>
                {iraqTime().format(new Date(h.at))} · {t(`web.payments.status.${h.status}` as TextKey)}
                {h.actorEmail ? ` · ${h.actorEmail}` : ''}
                {h.note ? ` · ${h.note}` : ''}
              </li>
            ))}
          </ul>
          {balance.data && balance.data.items.length > 0 && (
            <div>
              <h4 className="font-medium">{t('web.payments.balance')}</h4>
              <ul>
                {balance.data.items.map((b) => (
                  <li key={b.currency}>
                    {b.currency}: {t('web.payments.delivered')} {money(b.delivered)} · {t('web.payments.confirmedTotal')} {money(b.confirmed)} · {t('web.payments.collectedTotal')} {money(b.collected)} ·{' '}
                    <strong>{t('web.payments.owes')} {money(b.balance)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// `fixedCustomer`: the form is for this customer only (opened from the customer's file).
export function RecordForm({ admin, onSaved, fixedCustomer, canRefund = false }: { admin: AdminApi; onSaved: (message: string) => void; fixedCustomer?: { id: string; code: string; name: string }; canRefund?: boolean }) {
  const customers = useLoad(useCallback(() => admin.customers(), [admin]))
  const orders = useLoad(useCallback(() => admin.orders(), [admin]))
  const [customer, setCustomer] = useState(fixedCustomer?.id ?? '')
  const [order, setOrder] = useState('')
  const [method, setMethod] = useState('cash')
  const [currency, setCurrency] = useState('IQD')
  const [amount, setAmount] = useState('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  // Money paid BACK to the customer (step 5.55): the finance manager only, never against an order, at most what the customer has coming back (the server checks it).
  const [refund, setRefund] = useState(false)
  // One reference per form: a retry of a lost answer returns the same payment instead of a second one.
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID())
  const action = useAction()
  const customerOrders = (orders.data ?? []).filter((o) => o.customerId === customer && o.status !== 'cancelled' && o.currency === currency)
  const needsReference = method === 'fastpay' || method === 'fib'
  const parsedAmount = parseMoney(amount, currency)   // 10.440 and 10,440 are 10440 dinars (owner request 2026-11-27)
  const amountProblem = amount.trim() !== '' && parsedAmount.problem ? t(moneyProblemKey(parsedAmount.problem), { currency }) : null
  const ready = customer !== '' && (parsedAmount.value ?? 0) > 0 && (!needsReference || reference.trim() !== '')

  async function save(e: FormEvent) {
    e.preventDefault()
    const result = await action.run(() =>
      admin.recordPayment({ customerId: customer, orderId: refund ? null : order || null, method, currency, amount: parsedAmount.value ?? 0, reference: reference.trim() || null, note: note.trim() || null, clientRef, ...(refund ? { direction: 'out' as const } : {}) }),
    )
    if (!result) return
    onSaved(t('web.payments.saved', { number: result.number }))
    setCustomer(fixedCustomer?.id ?? '')
    setOrder('')
    setAmount('')
    setReference('')
    setNote('')
    setRefund(false)
    setClientRef(crypto.randomUUID())
  }

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{refund ? t('web.payments.refund') : t('web.payments.record')}</h3>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.payments.customer')} className="rounded border px-2 py-1" disabled={!!fixedCustomer} value={customer} onChange={(e) => { setCustomer(e.target.value); setOrder('') }}>
          {!fixedCustomer && <option value="">{t('web.payments.chooseCustomer')}</option>}
          {(fixedCustomer ? [fixedCustomer] : (customers.data ?? [])).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.name}
            </option>
          ))}
        </select></Field>
        {canRefund && (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={refund} onChange={(e) => setRefund(e.target.checked)} />
            {t('web.payments.refundCheck')}
          </label>
        )}
        <Field><select aria-label={t('web.payments.order')} className="rounded border px-2 py-1" disabled={refund} value={refund ? '' : order} onChange={(e) => setOrder(e.target.value)}>
          <option value="">{t('web.payments.noOrder')}</option>
          {customerOrders.map((o) => (
            <option key={o.id} value={o.id}>
              {o.number} ({money(o.total)} {o.currency})
            </option>
          ))}
        </select></Field>
        <Field><select aria-label={t('web.payments.method')} className="rounded border px-2 py-1" value={method} onChange={(e) => setMethod(e.target.value)}>
          {['cash', 'fastpay', 'fib', 'other'].map((m) => (
            <option key={m} value={m}>
              {t(`web.payments.method.${m}` as TextKey)}
            </option>
          ))}
        </select></Field>
        <Field><select aria-label={t('web.payments.currency')} className="rounded border px-2 py-1" value={currency} onChange={(e) => { setCurrency(e.target.value); setOrder('') }}>
          <option value="IQD">IQD</option>
          <option value="USD">USD</option>
        </select></Field>
        <Field><input aria-label={t('web.payments.amount')} className="w-32 rounded border px-2 py-1" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        {amountProblem && <span role="alert" className="text-red-700">{amountProblem}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Field wide><input aria-label={t('web.payments.reference')} className="w-64 rounded border px-2 py-1" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field wide><input aria-label={t('web.payments.note')} className="w-64 rounded border px-2 py-1" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={!ready || action.busy}>
          {t('web.payments.save')}
        </button>
      </div>
    </form>
  )
}
