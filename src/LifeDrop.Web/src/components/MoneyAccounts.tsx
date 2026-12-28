import { useCallback, useState, type FormEvent } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type MoneyAccount, type MoneyTransfer } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { money } from './money.ts'
import { AddButton, LoadMore } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { EmptyState, LoadState, NoAccess } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { moneyProblemKey, parseMoney, type MoneyParse } from '../pages/moneyInput.ts'

const methods = ['cash', 'fastpay', 'fib', 'other'] as const
const kinds = ['cash', 'bank', 'wallet'] as const
const pageSize = 50
const label = (a: MoneyAccount) => `${a.name} · ${a.currency}`

/** Cash boxes, bank accounts and wallets, the account of every payment method, and money moved between them (plan step 5.150). */
export function MoneyAccounts({ admin, me, onLedger }: { admin: AdminApi; me: Me; onLedger: (accountId: string) => void }) {
  if (!can(me, ...Permissions.finance)) return <NoAccess text={t('web.acc.noAccess')} />
  return <Accounts admin={admin} me={me} onLedger={onLedger} />
}

function Accounts({ admin, me, onLedger }: { admin: AdminApi; me: Me; onLedger: (accountId: string) => void }) {
  const manage = can(me, ...Permissions.manageFinance)
  const post = can(me, ...Permissions.postJournals)
  const list = useLoad(useCallback(() => admin.moneyAccounts(), [admin]))
  const [editing, setEditing] = useState<MoneyAccount | 'new' | null>(null)
  const [moving, setMoving] = useState(false)
  const [version, setVersion] = useState(0)
  const accounts = list.data ?? []
  const active = accounts.filter((a) => a.isActive)
  const done = () => { setEditing(null); setMoving(false); setVersion((v) => v + 1); list.reload() }
  return (
    <>
      <Block title={t('web.soon.bankAccounts')} hint={t('web.soon.bankHint')} end={
        <div className="flex flex-wrap gap-2 text-sm">
          {manage && <AddButton label={t('web.soon.newBank')} onClick={() => setEditing('new')} />}
          {post && active.length > 1 && <AddButton label={t('web.treasury.move')} onClick={() => setMoving(true)} />}
        </div>
      }>
        <LoadState load={list} empty={t('web.treasury.none')} />
        {accounts.length > 0 && (
          <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.bankAccounts')}>
            <thead><tr><th>{t('web.soon.accountName')}</th><th>{t('web.statement.balance')}</th><th /><th>{t('web.treasury.kind')}</th><th>{t('web.soon.bank')}</th><th>{t('web.soon.accountNumber')}</th></tr></thead>
            <tbody>{accounts.map((a) => (
              <tr key={a.id}>
                <td className="font-semibold">{a.name}{!a.isActive && <> <Badge>{t('web.gl.inactive')}</Badge></>}</td>
                <td className={`whitespace-nowrap ${a.balance < 0 ? 'text-red-700' : ''}`}>{money(a.balance, a.currency)}</td>
                <td><span className="flex flex-wrap gap-1">
                  <button className="tool-button" aria-label={t('web.gl.openLedger', { code: a.glCode })} onClick={() => onLedger(a.glAccountId)}>{t('web.gl.ledger')}</button>
                  {manage && <button className="tool-button" aria-label={t('web.gl.editAccount', { code: a.glCode })} onClick={() => setEditing(a)}>{t('web.gl.edit')}</button>}
                </span></td>
                <td>{t(`web.treasury.kind.${a.kind}`)}</td><td>{a.institution ?? '—'}</td><td>{a.accountNumber ? <bdi dir="ltr">{a.accountNumber}</bdi> : '—'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {accounts.length > 0 && <p className="text-sm text-slate-600">{t('web.treasury.openingHint')}</p>}
      </Block>
      {accounts.length > 0 && <Defaults admin={admin} manage={manage} accounts={active} />}
      {accounts.length > 0 && <Transfers key={version} admin={admin} post={post} onChanged={done} />}
      {editing && (
        <FormModal title={editing === 'new' ? t('web.soon.newBank') : editing.name} onClose={() => setEditing(null)}><AccountForm admin={admin} account={editing === 'new' ? null : editing} onDone={done} /></FormModal>
      )}
      {moving && <FormModal title={t('web.treasury.move')} onClose={() => setMoving(false)}><MoveForm admin={admin} accounts={active} onDone={done} /></FormModal>}
    </>
  )
}

function AccountForm({ admin, account, onDone }: { admin: AdminApi; account: MoneyAccount | null; onDone: () => void }) {
  const [id] = useState(() => account?.id ?? crypto.randomUUID())
  const [value, setValue] = useState({ kind: account?.kind ?? 'cash', name: account?.name ?? '', institution: account?.institution ?? '', accountNumber: account?.accountNumber ?? '', currency: account?.currency ?? 'IQD', isActive: account?.isActive ?? true })
  const action = useAction()
  async function submit(event: FormEvent) {
    event.preventDefault()
    const texts = { name: value.name.trim(), institution: value.institution.trim() || null, accountNumber: value.accountNumber.trim() || null }
    const saved = await action.run(async () => {
      await (account ? admin.updateMoneyAccount(id, { ...texts, isActive: value.isActive }) : admin.createMoneyAccount({ id, kind: value.kind, currency: value.currency, ...texts }))
      return true
    })
    if (saved) onDone()
  }
  return (
    <form className="grid gap-4 text-sm" onSubmit={(e) => void submit(e)}>
      <Field><input aria-label={t('web.soon.accountName')} maxLength={100} required value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} /></Field>
      {!account && <div className="grid gap-4 sm:grid-cols-2">
        <Field><select aria-label={t('web.treasury.kind')} value={value.kind} onChange={(e) => setValue({ ...value, kind: e.target.value as MoneyAccount['kind'] })}>{kinds.map((k) => <option key={k} value={k}>{t(`web.treasury.kind.${k}`)}</option>)}</select></Field>
        <Field><select aria-label={t('web.daily.currency')} value={value.currency} onChange={(e) => setValue({ ...value, currency: e.target.value })}><option>IQD</option><option>USD</option></select></Field>
      </div>}
      {value.kind !== 'cash' && <>
        <Field><input aria-label={t('web.soon.bank')} maxLength={100} value={value.institution} onChange={(e) => setValue({ ...value, institution: e.target.value })} /></Field>
        <Field><input aria-label={t('web.soon.accountNumber')} dir="ltr" maxLength={60} value={value.accountNumber} onChange={(e) => setValue({ ...value, accountNumber: e.target.value })} /></Field>
      </>}
      {account ? <label className="flex items-center gap-2"><input type="checkbox" checked={value.isActive} onChange={(e) => setValue({ ...value, isActive: e.target.checked })} />{t('web.gl.active')}</label>
        : <p className="text-slate-600">{t('web.treasury.fixedHint')}</p>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div><button className="tool-button bg-brand-700" disabled={action.busy || !value.name.trim()}>{t('web.places.save')}</button></div>
    </form>
  )
}

function MoveForm({ admin, accounts, onDone }: { admin: AdminApi; accounts: MoneyAccount[]; onDone: () => void }) {
  const [id] = useState(() => crypto.randomUUID())
  const today = iraqToday()
  const [value, setValue] = useState({ from: '', to: '', out: '', in: '', date: today, note: '' })
  const action = useAction()
  const from = accounts.find((a) => a.id === value.from)
  const to = accounts.find((a) => a.id === value.to)
  const exchange = from && to && from.currency !== to.currency
  const outTyped = parseMoney(value.out, from?.currency ?? 'IQD')
  const inTyped = parseMoney(value.in, to?.currency ?? 'IQD')
  const out = outTyped.value || null
  const into = exchange ? inTyped.value || null : out
  const wrong = (text: string, found: MoneyParse, currency = 'IQD') => (text.trim() && found.problem ? t(moneyProblemKey(found.problem), { currency }) : null)
  const choose = (name: 'from' | 'to', other: string) => (
    <Field><select aria-label={t(name === 'from' ? 'web.treasury.from' : 'web.treasury.to')} required value={value[name]} onChange={(e) => setValue({ ...value, [name]: e.target.value })}>
      <option value="">—</option>{accounts.filter((a) => a.id !== other).map((a) => <option key={a.id} value={a.id}>{label(a)}</option>)}
    </select></Field>
  )
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await action.run(async () => (await admin.moveMoney({ id, date: value.date, fromAccountId: value.from, toAccountId: value.to, amountOut: out!, amountIn: into!, note: value.note.trim() || null }), true))) onDone()
  }
  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      {choose('from', value.to)}{choose('to', value.from)}
      <Field problem={wrong(value.out, outTyped, from?.currency)}><input aria-label={exchange ? t('web.treasury.amountOut', { currency: from.currency }) : t('web.payments.amount')} inputMode="decimal" dir="ltr" required value={value.out} onChange={(e) => setValue({ ...value, out: e.target.value })} /></Field>
      {exchange && <Field problem={wrong(value.in, inTyped, to?.currency)}><input aria-label={t('web.treasury.amountIn', { currency: to.currency })} inputMode="decimal" dir="ltr" required value={value.in} onChange={(e) => setValue({ ...value, in: e.target.value })} /></Field>}
      <Field><input type="date" aria-label={t('web.payments.date')} max={today} required value={value.date} onChange={(e) => setValue({ ...value, date: e.target.value })} /></Field>
      <Field wide><input aria-label={t('web.payments.note')} maxLength={300} value={value.note} onChange={(e) => setValue({ ...value, note: e.target.value })} /></Field>
      <div className="space-y-3 sm:col-span-2">
        {from && out !== null && out > from.balance && <p role="status" className="text-amber-800">{t('web.treasury.below', { balance: money(from.balance, from.currency) })}</p>}
        {exchange && <p className="text-slate-600">{t('web.treasury.exchangeHint')}</p>}
        {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
        <button className="tool-button bg-brand-700" disabled={action.busy || !from || !to || out === null || into === null || !value.date || value.date > today}>{t('web.treasury.move')}</button>
      </div>
    </form>
  )
}

function Defaults({ admin, manage, accounts }: { admin: AdminApi; manage: boolean; accounts: MoneyAccount[] }) {
  const load = useLoad(useCallback(() => admin.moneyDefaults(), [admin]))
  const action = useAction(load.reload)
  return (
    <Block title={t('web.treasury.defaults')} hint={t('web.treasury.defaultsHint')}>
      <LoadState load={load} />
      {load.data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {methods.flatMap((method) => ['IQD', 'USD'].map((currency) => (
            <Field key={method + currency}><select aria-label={`${t(`web.payments.method.${method}`)} · ${currency}`} disabled={!manage || action.busy} value={load.data!.find((d) => d.method === method && d.currency === currency)?.accountId ?? ''}
              onChange={(e) => void action.run(() => admin.setMoneyDefault(method, currency, e.target.value || null))}>
              <option value="">—</option>{accounts.filter((a) => a.currency === currency).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select></Field>
          )))}
        </div>
      )}
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
    </Block>
  )
}

function Transfers({ admin, post, onChanged }: { admin: AdminApi; post: boolean; onChanged: () => void }) {
  const first = useLoad(useCallback(() => admin.moneyTransfers(), [admin]))
  const [older, setOlder] = useState<MoneyTransfer[]>([])
  const [full, setFull] = useState(true)
  const action = useAction()
  const rows = [...(first.data ?? []), ...older]
  const more = async () => {
    const got = await action.run(() => admin.moneyTransfers(rows[rows.length - 1]!.seq))
    if (got) { setOlder([...older, ...got]); setFull(got.length === pageSize) }
  }
  async function back(of: MoneyTransfer) {
    const today = iraqToday()
    const values = await ask({
      title: t('web.treasury.backOf', { number: of.number }), text: t('web.treasury.backText'), confirm: t('web.gl.reverse'), danger: true,
      fields: [
        { label: t('web.gl.reverseDate'), type: 'date', required: true, initial: today, check: (day) => (day < of.date || day > today ? t('web.gl.reverseEarly') : null) },
        { label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 },
      ],
    })
    if (values && await action.run(async () => (await admin.moveMoneyBack(of.id, { id: crypto.randomUUID(), date: values[0]!, reason: values[1]! }), true))) onChanged()
  }
  return (
    <Block title={t('web.treasury.transfers')}>
      {first.data?.length === 0 ? <EmptyState text={t('web.treasury.noTransfers')} /> : <LoadState load={first} />}
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.treasury.transfers')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.payments.amount')}</th><th>{t('web.treasury.from')}</th><th>{t('web.treasury.to')}</th><th>{t('web.payments.note')}</th>{post && <th />}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><bdi dir="ltr" className="font-semibold whitespace-nowrap">{r.number}</bdi><span className="block whitespace-nowrap font-normal text-slate-600"><bdi dir="ltr">{r.date}</bdi></span></td>
              <td className="whitespace-nowrap">{money(r.amountOut, r.fromCurrency)}{r.fromCurrency !== r.toCurrency && <span className="block text-slate-600">{t('web.treasury.became', { amount: money(r.amountIn, r.toCurrency) })}</span>}</td>
              <td>{r.fromName}</td><td>{r.toName}</td>
              <td>{r.note ?? '—'}{(r.reversedById || r.reversesId) && <> <Badge tone={r.reversedById ? 'warn' : 'info'}>{t(r.reversedById ? 'web.treasury.movedBack' : 'web.treasury.isBack')}</Badge></>}</td>
              {post && <td>{!r.reversedById && !r.reversesId && <button className="tool-button" disabled={action.busy} aria-label={t('web.treasury.backOf', { number: r.number })} onClick={() => void back(r)}>{t('web.gl.reverse')}</button>}</td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      {full && rows.length >= pageSize && <LoadMore count={rows.length} busy={action.busy} onClick={() => void more()} />}
    </Block>
  )
}
