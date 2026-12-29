import { useCallback, useState, type FormEvent } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Expense, type Me } from '../api/admin.ts'
import { moneyProblemKey, parseMoney } from '../pages/moneyInput.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { accountLabel, accountName } from './ledger.ts'
import { FormModal } from './Modal.tsx'
import { money } from './money.ts'
import { AddButton, LoadMore } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { LoadFailed, LoadState, NoAccess, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

const pageSize = 50
const noFilter = { from: '', to: '', accountId: '' }

/** What was paid from a box or bank for rent, fuel, salaries … (plan step 5.161). `adding`: the page itself opened the form. */
export function ExpensesPanel({ admin, me, adding, onAdding }: { admin: AdminApi; me: Me; adding: boolean; onAdding: (open: boolean) => void }) {
  if (!can(me, ...Permissions.finance)) return <NoAccess text={t('web.acc.noAccess')} />
  return <ExpenseList admin={admin} post={can(me, ...Permissions.postJournals)} adding={adding} onAdding={onAdding} />
}

function ExpenseList({ admin, post, adding, onAdding }: { admin: AdminApi; post: boolean; adding: boolean; onAdding: (open: boolean) => void }) {
  const [filter, setFilter] = useState(noFilter)
  const first = useLoad(useCallback(() => admin.expenses(filter), [admin, filter]))
  const kinds = useLoad(useCallback(() => admin.glAccounts(), [admin]))
  const [older, setOlder] = useState<Expense[]>([])
  const [full, setFull] = useState(true)
  const action = useAction()
  const rows = [...(first.data ?? []), ...older]
  const again = () => { setOlder([]); setFull(true); first.reload() }
  const show = (next: typeof noFilter) => { setOlder([]); setFull(true); setFilter(next) }
  const more = async () => {
    const got = await action.run(() => admin.expenses({ ...filter, before: rows[rows.length - 1]!.seq }))
    if (got) { setOlder([...older, ...got]); setFull(got.length === pageSize) }
  }
  async function back(of: Expense) {
    const today = iraqToday()
    const values = await ask({
      title: t('web.expense.backOf', { number: of.number }), text: t('web.expense.backText'), confirm: t('web.gl.reverse'), danger: true,
      fields: [
        { label: t('web.gl.reverseDate'), type: 'date', required: true, initial: today, check: (day) => (day < of.date || day > today ? t('web.gl.reverseEarly') : null) },
        { label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 },
      ],
    })
    if (values && await action.run(async () => (await admin.reverseExpense(of.id, { id: crypto.randomUUID(), date: values[0]!, reason: values[1]! }), true))) again()
  }
  const filtered = Boolean(filter.from || filter.to || filter.accountId)
  return (
    <Block title={t('web.soon.tabExpenses')} hint={t('web.soon.expensesHint')} end={post && <AddButton label={t('web.soon.newExpense')} onClick={() => onAdding(true)} />}>
      <div className="toolbar">
        <Field><select aria-label={t('web.soon.expenseKind')} value={filter.accountId} onChange={(e) => show({ ...filter, accountId: e.target.value })}>
          <option value="">{t('web.expense.allKinds')}</option>{(kinds.data ?? []).filter((a) => a.type === 'expense' && !a.isGroup).map((a) => <option key={a.id} value={a.id}>{accountLabel(a)}</option>)}
        </select></Field>
        <Field><input type="date" aria-label={t('web.acc.from')} value={filter.from} max={filter.to || undefined} onChange={(e) => show({ ...filter, from: e.target.value })} /></Field>
        <Field><input type="date" aria-label={t('web.acc.to')} value={filter.to} min={filter.from || undefined} onChange={(e) => show({ ...filter, to: e.target.value })} /></Field>
        {filtered && <button type="button" className="tool-button" onClick={() => show(noFilter)}>{t('web.state.clearFilters')}</button>}
      </div>
      <LoadState load={first} empty={t(filtered ? 'web.expense.noneFound' : 'web.expense.none')} />
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.tabExpenses')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.payments.amount')}</th><th>{t('web.soon.expenseKind')}</th><th>{t('web.soon.fromAccount')}</th><th>{t('web.payments.note')}</th>{post && <th />}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><bdi dir="ltr" className="font-semibold whitespace-nowrap">{r.number}</bdi><span className="block whitespace-nowrap font-normal text-slate-600"><bdi dir="ltr">{r.date}</bdi></span></td>
              <td className="whitespace-nowrap">{r.reversesId && '− '}{money(r.amount, r.currency)}</td>
              <td>{accountName(r.accountName, r.accountSystemKey)}</td><td>{r.paidFrom}</td>
              <td>{[r.note, r.receiptNumber].filter(Boolean).join(' · ') || '—'}{(r.reversedById || r.reversesId) && <> <Badge tone={r.reversedById ? 'warn' : 'info'}>{t(r.reversedById ? 'web.expense.takenBack' : 'web.expense.isBack')}</Badge></>}</td>
              {post && <td>{!r.reversedById && !r.reversesId && <button className="tool-button" disabled={action.busy} aria-label={t('web.expense.backOf', { number: r.number })} onClick={() => void back(r)}>{t('web.gl.reverse')}</button>}</td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      {full && rows.length >= pageSize && <LoadMore count={rows.length} busy={action.busy} onClick={() => void more()} />}
      {adding && <FormModal title={t('web.soon.newExpense')} onClose={() => onAdding(false)}><ExpenseForm admin={admin} onDone={() => { onAdding(false); again() }} /></FormModal>}
    </Block>
  )
}

function ExpenseForm({ admin, onDone }: { admin: AdminApi; onDone: () => void }) {
  const [id] = useState(() => crypto.randomUUID())
  const today = iraqToday()
  const load = useLoad(useCallback(async () => { const [accounts, boxes] = await Promise.all([admin.glAccounts(), admin.moneyAccounts()]); return { accounts, boxes } }, [admin]))
  const [value, setValue] = useState({ accountId: '', from: '', amount: '', date: today, receipt: '', note: '' })
  const action = useAction()
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!load.data) return <Skeleton />
  const kinds = load.data.accounts.filter((a) => a.type === 'expense' && !a.isGroup && a.isActive && a.manualPosting)
  const boxes = load.data.boxes.filter((b) => b.isActive)
  const from = boxes.find((b) => b.id === value.from)
  const typed = parseMoney(value.amount, from?.currency ?? 'IQD')
  if (boxes.length === 0) return <p className="text-sm text-amber-800">{t('web.expense.needsBox')}</p>
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await action.run(async () => (await admin.createExpense({ id, date: value.date, accountId: value.accountId, moneyAccountId: value.from, amount: typed.value!, receiptNumber: value.receipt.trim() || null, note: value.note.trim() || null }), true))) onDone()
  }
  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <div><Field><select aria-label={t('web.soon.expenseKind')} required value={value.accountId} onChange={(e) => setValue({ ...value, accountId: e.target.value })}>
        <option value="">—</option>{kinds.map((a) => <option key={a.id} value={a.id}>{accountLabel(a)}</option>)}
      </select></Field><p className="mt-1 text-xs text-slate-600">{t('web.expense.kindHint')}</p></div>
      <Field><select aria-label={t('web.soon.fromAccount')} required value={value.from} onChange={(e) => setValue({ ...value, from: e.target.value })}>
        <option value="">—</option>{boxes.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.currency}</option>)}
      </select></Field>
      <Field problem={value.amount.trim() && typed.problem ? t(moneyProblemKey(typed.problem), { currency: from?.currency ?? 'IQD' }) : null}><input aria-label={t('web.payments.amount')} inputMode="decimal" dir="ltr" required value={value.amount} onChange={(e) => setValue({ ...value, amount: e.target.value })} /></Field>
      <Field><input type="date" aria-label={t('web.payments.date')} max={today} required value={value.date} onChange={(e) => setValue({ ...value, date: e.target.value })} /></Field>
      <Field><input aria-label={t('web.soon.receiptNumber')} dir="ltr" maxLength={80} value={value.receipt} onChange={(e) => setValue({ ...value, receipt: e.target.value })} /></Field>
      <Field wide><input aria-label={t('web.payments.note')} maxLength={300} value={value.note} onChange={(e) => setValue({ ...value, note: e.target.value })} /></Field>
      <div className="space-y-3 sm:col-span-2">
        {from && typed.value !== undefined && typed.value > from.balance && <p role="status" className="text-amber-800">{t('web.treasury.below', { balance: money(from.balance, from.currency) })}</p>}
        {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
        <button className="tool-button bg-brand-700" disabled={action.busy || !value.accountId || !from || !typed.value || !value.date || value.date > today}>{t('web.places.save')}</button>
      </div>
    </form>
  )
}
