import { useCallback, useState, type FormEvent } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Cheque, type ChequeStatus, type Customer, type Me } from '../api/admin.ts'
import { moneyProblemKey, parseMoney } from '../pages/moneyInput.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge, type Tone } from './Badge.tsx'
import { CustomerPicker } from './CustomerPicker.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { money, moneyList } from './money.ts'
import { AddButton, Facts } from './PageHead.tsx'
import { Block, Figures } from './Planned.tsx'
import { ltr, MoreRows } from './purchaseParts.tsx'
import { LoadFailed, LoadState, NoAccess, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { usePages } from './usePages.ts'
import { iraqTime } from './when.ts'

const tones: Record<ChequeStatus, Tone> = { in_hand: 'info', deposited: 'warn', cleared: 'good', bounced: 'bad', returned: 'neutral', issued: 'info', cancelled: 'neutral' }
const noFilter = { direction: '', status: 'open', q: '' }
const when = iraqTime()

/** Cheques received from customers and given to suppliers (plan step 5.162). No balance changes before a cheque is cleared. */
export function ChequesPanel({ admin, me }: { admin: AdminApi; me: Me }) {
  if (!can(me, ...Permissions.finance)) return <NoAccess text={t('web.acc.noAccess')} />
  return <List admin={admin} me={me} />
}

function List({ admin, me }: { admin: AdminApi; me: Me }) {
  const write = can(me, ...Permissions.postJournals)
  const [filter, setFilter] = useState(noFilter)
  const [typed, setTyped] = useState('')
  const [version, setVersion] = useState(0)
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const list = usePages(useCallback((before?: number) => { void version; return admin.cheques(filter, before) }, [admin, filter, version]))
  const sums = useLoad(useCallback(() => { void version; return admin.chequeSums() }, [admin, version]))
  const again = () => setVersion((v) => v + 1)
  const total = (pick: (s: NonNullable<typeof sums.data>[number]) => { count: number; amount: number }, direction?: string) => {
    const rows = (sums.data ?? []).filter((s) => (!direction || s.direction === direction) && pick(s).count > 0)
    return { value: sums.data ? (rows.length ? moneyList(rows.map((s) => ({ currency: s.currency, total: pick(s).amount }))) : 0) : '…', note: t('web.cheque.count', { count: rows.reduce((n, s) => n + pick(s).count, 0) }) }
  }
  const filtered = filter.direction !== '' || filter.status !== 'open' || filter.q !== ''
  return (
    <>
      <Figures items={[
        { label: t('web.cheque.toCollect'), ...total((s) => ({ count: s.open, amount: s.openAmount }), 'received') },
        { label: t('web.cheque.toPay'), ...total((s) => ({ count: s.open, amount: s.openAmount }), 'given') },
        { label: t('web.cheque.overdueReceived'), ...total((s) => ({ count: s.overdue, amount: s.overdueAmount }), 'received') },
        { label: t('web.cheque.overdueGiven'), ...total((s) => ({ count: s.overdue, amount: s.overdueAmount }), 'given') },
      ]} />
      <Block title={t('web.cheque.title')} hint={t('web.cheque.hint')} end={write && <AddButton label={t('web.cheque.new')} onClick={() => setAdding(true)} />}>
        <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setFilter({ ...filter, q: typed.trim() }) }}>
          <Field><input type="search" aria-label={t('web.cheque.search')} maxLength={100} value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
          <Field><select aria-label={t('web.cheque.direction')} value={filter.direction} onChange={(e) => setFilter({ ...filter, direction: e.target.value })}>
            <option value="">{t('web.payments.all')}</option>{(['received', 'given'] as const).map((d) => <option key={d} value={d}>{t(`web.cheque.${d}`)}</option>)}
          </select></Field>
          <Field><select aria-label={t('web.payments.status')} value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
            <option value="open">{t('web.cheque.open')}</option><option value="overdue">{t('web.buy.overdue')}</option><option value="">{t('web.payments.all')}</option>
            {(Object.keys(tones) as ChequeStatus[]).map((s) => <option key={s} value={s}>{t(`web.cheque.status.${s}`)}</option>)}
          </select></Field>
          <button className="tool-button">{t('web.action.search')}</button>
          {filtered && <button type="button" className="tool-button" onClick={() => { setTyped(''); setFilter(noFilter) }}>{t('web.state.clearFilters')}</button>}
        </form>
        <LoadState load={list.first} empty={t(filtered ? 'web.cheque.noneFound' : 'web.cheque.none')} />
        {list.rows.length > 0 && (
          <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.cheque.title')}>
            <thead><tr><th>{t('web.cheque.paper')}</th><th>{t('web.payments.amount')}</th><th>{t('web.soon.dueDate')}</th><th>{t('web.payments.status')}</th><th>{t('web.cheque.party')}</th><th>{t('web.soon.bank')}</th></tr></thead>
            <tbody>{list.rows.map((c) => (
              <tr key={c.id}>
                <td><button className="font-semibold whitespace-nowrap text-brand-800 underline" onClick={() => setOpen(c.id)}><bdi dir="ltr">{c.chequeNumber}</bdi></button><span className="block whitespace-nowrap text-slate-600"><bdi dir="ltr">{c.number}</bdi></span></td>
                <td className="whitespace-nowrap">{money(c.amount, c.currency)}</td>
                <td><bdi dir="ltr" className="whitespace-nowrap">{c.dueDate}</bdi>{c.overdue && <> <Badge tone="bad">{t('web.buy.overdue')}</Badge></>}</td>
                <td><State of={c} /></td>
                <td><bdi>{c.partyName}</bdi><span className="block text-slate-600">{t(`web.cheque.${c.direction}`)}</span></td><td><bdi>{c.bank}</bdi></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <MoreRows list={list} />
      </Block>
      {adding && <FormModal title={t('web.cheque.new')} wide onClose={() => setAdding(false)}><NewCheque admin={admin} me={me} onDone={() => { setAdding(false); again() }} /></FormModal>}
      {open && <FormModal title={t('web.cheque.one')} wide onClose={() => setOpen(null)}><ChequeFile key={open} admin={admin} me={me} id={open} onChanged={again} /></FormModal>}
    </>
  )
}

function State({ of }: { of: Cheque }) {
  return <><Badge tone={tones[of.status]}>{t(`web.cheque.status.${of.status}`)}</Badge>{of.waitsForApproval && <span className="mt-1 block"><Badge tone="warn">{t('web.buy.status.submitted')}</Badge></span>}</>
}

/** One cheque: what stands on it, where it is, every step until now, and the steps that can follow. */
function ChequeFile({ admin, me, id, onChanged }: { admin: AdminApi; me: Me; id: string; onChanged: () => void }) {
  const load = useLoad(useCallback(() => admin.cheque(id), [admin, id]))
  const [banking, setBanking] = useState<'deposited' | 'cleared' | null>(null)
  const action = useAction(() => { setBanking(null); load.reload(); onChanged() })
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!load.data) return <Skeleton />
  const { cheque: c, events } = load.data
  const mayClear = can(me, ...(c.direction === 'received' ? Permissions.managePayments : Permissions.approveFinance))
  const steps = can(me, ...Permissions.postJournals) ? c.next.filter((s) => s !== 'cleared' || mayClear) : []
  async function step(to: ChequeStatus) {
    if (to === 'deposited' || to === 'cleared') return setBanking(to)
    const values = await ask({ title: `${t(`web.cheque.do.${to as 'bounced' | 'returned' | 'cancelled'}`)} · ${ltr(c.chequeNumber)}`, text: `${c.partyName} · ${money(c.amount, c.currency)}`, confirm: t(`web.cheque.do.${to as 'bounced' | 'returned' | 'cancelled'}`), danger: true, fields: [{ label: t('web.ask.reason'), required: true, multiline: true, maxLength: 500 }] })
    if (values) void action.run(() => admin.moveCheque(id, { id: crypto.randomUUID(), status: to, accountId: null, note: values[0]! }))
  }
  return (
    <div className="space-y-5 text-sm">
      <Facts items={[
        [t('web.cheque.paper'), <bdi key="n" dir="ltr">{c.chequeNumber}</bdi>], [t('web.payments.number'), <bdi key="r" dir="ltr">{c.number}</bdi>], [t('web.soon.bank'), c.bank], [t('web.payments.amount'), money(c.amount, c.currency)],
        [t('web.soon.dueDate'), <bdi key="d" dir="ltr">{c.dueDate}</bdi>], [t('web.payments.status'), <State key="s" of={c} />], [t('web.cheque.party'), `${c.partyName} · ${t(`web.cheque.${c.direction}`)}`],
        [t('web.cheque.account'), c.accountName], [t('web.cheque.payment'), c.paymentNumber && <bdi key="p" dir="ltr">{c.paymentNumber}</bdi>], [t('web.payments.note'), c.note],
      ]} />
      {c.status === 'cleared' && <p className="text-slate-600">{t('web.cheque.clearedHint')}</p>}
      {c.waitsForApproval && <p className="text-amber-800">{t('web.cheque.waitsHint')}</p>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      {steps.length > 0 && !banking && <div className="flex flex-wrap gap-2">{steps.map((s) => <button key={s} className={`tool-button ${s === 'cleared' ? 'bg-brand-700' : s === 'deposited' ? '' : 'danger-button'}`} disabled={action.busy} onClick={() => void step(s)}>{t(`web.cheque.do.${s as 'cleared'}`)}</button>)}</div>}
      {banking && <BankStep key={banking} admin={admin} of={c} to={banking} busy={action.busy} onBack={() => setBanking(null)} onSend={(input) => void action.run(() => admin.moveCheque(id, input))} />}
      <div>
        <h4 className="mb-2 font-semibold">{t('web.cheque.history')}</h4>
        <ol className="space-y-2">{events.map((e, i) => <li key={i} className="border-s-2 border-brand-300 ps-3"><span className="font-medium">{t(`web.cheque.event.${e.action}`)}</span> · <bdi dir="ltr">{e.actor ?? '—'}</bdi> · {when.format(new Date(e.at))}{e.note && <span className="block text-slate-600">{e.note}</span>}</li>)}</ol>
      </div>
    </div>
  )
}

function BankStep({ admin, of, to, busy, onBack, onSend }: { admin: AdminApi; of: Cheque; to: 'deposited' | 'cleared'; busy: boolean; onBack: () => void; onSend: (step: { id: string; status: ChequeStatus; accountId: string; note: string | null }) => void }) {
  const [id] = useState(() => crypto.randomUUID())
  const accounts = useLoad(useCallback(() => admin.moneyAccounts(), [admin]))
  const [account, setAccount] = useState('')
  const [note, setNote] = useState('')
  if (accounts.error) return <LoadFailed message={accounts.error} onRetry={accounts.reload} />
  if (!accounts.data) return <Skeleton rows={1} />
  const fits = accounts.data.filter((a) => a.isActive && a.currency === of.currency)
  return (
    <form className="tile grid gap-4 sm:grid-cols-2" aria-label={t(`web.cheque.do.${to}`)} onSubmit={(e) => { e.preventDefault(); onSend({ id, status: to, accountId: account, note: note.trim() || null }) }}>
      <p className="sm:col-span-2">{t(to === 'deposited' ? 'web.cheque.depositText' : of.direction === 'received' ? 'web.cheque.clearReceivedText' : 'web.cheque.clearGivenText', { amount: money(of.amount, of.currency), party: `\u2068${of.partyName}\u2069` })}</p>
      {fits.length === 0 && <p className="text-amber-800 sm:col-span-2">{t('web.expense.needsBox')}</p>}
      <Field><select required aria-label={t('web.cheque.account')} value={account} onChange={(e) => setAccount(e.target.value)}><option value="">—</option>{fits.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></Field>
      <Field><input aria-label={t('web.payments.note')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="flex flex-wrap gap-2 sm:col-span-2"><button className="tool-button bg-brand-700" disabled={busy || !account}>{t(`web.cheque.do.${to}`)}</button><button type="button" className="tool-button" onClick={onBack}>{t('web.ask.back')}</button></div>
    </form>
  )
}

function NewCheque({ admin, me, onDone }: { admin: AdminApi; me: Me; onDone: () => void }) {
  const [id] = useState(() => crypto.randomUUID())
  const mayBuy = can(me, ...Permissions.purchasing)
  const mayPick = can(me, ...Permissions.customers)
  const suppliers = useLoad(useCallback(async () => (mayBuy ? (await admin.suppliers()).filter((s) => s.isActive) : []), [admin, mayBuy]))
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [value, setValue] = useState({ direction: mayPick ? 'received' : 'given', supplierId: '', bank: '', number: '', currency: 'IQD', amount: '', due: iraqToday(), note: '' })
  const action = useAction(onDone)
  const set = (part: Partial<typeof value>) => setValue({ ...value, ...part })
  const typed = parseMoney(value.amount, value.currency)
  const party = value.direction === 'received' ? customer?.id : value.supplierId
  function submit(event: FormEvent) {
    event.preventDefault()
    void action.run(() => admin.addCheque({ id, direction: value.direction as 'received' | 'given', partyId: party!, bank: value.bank.trim(), chequeNumber: value.number.trim(), currency: value.currency, amount: typed.value!, dueDate: value.due, note: value.note.trim() || null }))
  }
  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={submit}>
      <Field><select aria-label={t('web.cheque.direction')} value={value.direction} onChange={(e) => set({ direction: e.target.value })}>
        {mayPick && <option value="received">{t('web.cheque.received')}</option>}{mayBuy && <option value="given">{t('web.cheque.given')}</option>}
      </select></Field>
      <span className="hidden sm:block" />
      {value.direction === 'received' ? <CustomerPicker admin={admin} value={customer} onChange={setCustomer} /> : (
        <Field><select required aria-label={t('web.soon.supplier')} value={value.supplierId} onChange={(e) => set({ supplierId: e.target.value })}><option value="">—</option>{(suppliers.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      )}
      {suppliers.error && <p role="alert" className="text-red-700 sm:col-span-2">{suppliers.error}</p>}
      <Field><input required aria-label={t('web.soon.bank')} maxLength={120} value={value.bank} onChange={(e) => set({ bank: e.target.value })} /></Field>
      <Field><input required aria-label={t('web.cheque.paper')} dir="ltr" maxLength={60} value={value.number} onChange={(e) => set({ number: e.target.value })} /></Field>
      <Field><select aria-label={t('web.daily.currency')} value={value.currency} onChange={(e) => set({ currency: e.target.value })}>{['IQD', 'USD'].map((c) => <option key={c}>{c}</option>)}</select></Field>
      <Field problem={value.amount.trim() && typed.problem ? t(moneyProblemKey(typed.problem), { currency: value.currency }) : null}><input required aria-label={t('web.payments.amount')} inputMode="decimal" dir="ltr" value={value.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
      <Field><input required type="date" aria-label={t('web.soon.dueDate')} value={value.due} onChange={(e) => set({ due: e.target.value })} /></Field>
      <Field><input aria-label={t('web.payments.note')} maxLength={500} value={value.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      <div className="space-y-3 sm:col-span-2">
        <p className="text-slate-600">{t('web.cheque.notMoneyYet')}</p>
        {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
        <button className="tool-button bg-brand-700" disabled={action.busy || !party || !value.bank.trim() || !value.number.trim() || !typed.value || !value.due}>{t('web.places.save')}</button>
      </div>
    </form>
  )
}
