import { useCallback, useState } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type MoneyAccount, type Reconciliation, type StatementEntry } from '../api/admin.ts'
import { parseMoney } from '../pages/moneyInput.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { entryKind } from './ledger.ts'
import { FormModal } from './Modal.tsx'
import { money } from './money.ts'
import { AddButton } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { LoadFailed, LoadState, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

const key = (l: StatementEntry) => `${l.entryId}:${l.lineNo}`
const thousandths = (value: number) => Math.round(value * 1000)
/** A balance may be zero or below zero, unlike an amount. */
export function parseBalance(text: string, currency: string) {
  const minus = /^\s*[-−]/.test(text)
  const rest = text.replace(/^\s*[-−]\s*/, '').trim()
  if (/^[0۰٠]+$/.test(rest)) return 0
  const value = parseMoney(rest, currency).value
  return value === undefined ? undefined : minus ? -value : value
}

/** A money account beside the statement of the bank: which lines stood on it, saved only when both agree (plan step 5.161). */
export function BankMatch({ admin, me }: { admin: AdminApi; me: Me }) {
  const post = can(me, ...Permissions.postJournals)
  const load = useLoad(useCallback(async () => { const [rows, accounts] = await Promise.all([admin.reconciliations(), admin.moneyAccounts()]); return { rows, accounts } }, [admin]))
  const action = useAction(load.reload)
  const [open, setOpen] = useState<'new' | Reconciliation | null>(null)
  const [saved, setSaved] = useState(false)
  const cancel = async (of: Reconciliation) => {
    const values = await ask({ title: t('web.match.cancel'), text: t('web.match.cancelText'), confirm: t('web.match.cancel'), danger: true, fields: [{ label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 }] })
    if (values) void action.run(() => admin.cancelReconciliation(of.id, values[0]!))
  }
  const rows = load.data?.rows ?? []
  return (
    <Block title={t('web.soon.reconcile')} hint={t('web.match.hint')} end={post && (load.data?.accounts.length ?? 0) > 0 && <AddButton label={t('web.soon.reconcile')} onClick={() => { setSaved(false); setOpen('new') }} />}>
      {saved && <p role="status" className="text-sm text-green-800">{t('web.match.done')}</p>}
      {load.data && rows.length === 0 ? <p className="text-sm text-slate-600">{t('web.match.none')}</p> : <LoadState load={{ ...load, data: load.data ? rows : null }} />}
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.reconcile')}>
          <thead><tr><th>{t('web.soon.statementDate')}</th><th>{t('web.soon.statementBalance')}</th><th>{t('web.soon.account')}</th><th>{t('web.soon.sectionLines')}</th><th>{t('web.acc.by')}</th>{post && <th />}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className={r.cancelReason ? 'text-slate-600' : ''}>
              <td><bdi dir="ltr" className="whitespace-nowrap">{r.date}</bdi></td><td className="whitespace-nowrap">{money(r.balance, r.currency)}</td><td>{r.accountName}</td>
              <td><button type="button" className="text-brand-800 underline" onClick={() => setOpen(r)}>{t('web.match.count', { count: r.lines })}</button></td>
              <td><bdi dir="ltr">{r.createdBy ?? '—'}</bdi>{r.note && <span className="block text-slate-600">{r.note}</span>}{r.cancelReason && <span className="block"><Badge tone="warn">{t('web.match.cancelled')}</Badge> {r.cancelReason}</span>}</td>
              {post && <td>{r.mayCancel && <button type="button" className="tool-button" disabled={action.busy} onClick={() => void cancel(r)}>{t('web.match.cancel')}</button>}</td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      {open === 'new' && load.data && <FormModal title={t('web.soon.reconcile')} wide onClose={() => setOpen(null)}><MatchForm admin={admin} accounts={load.data.accounts} onDone={() => { setOpen(null); setSaved(true); load.reload() }} /></FormModal>}
      {open && open !== 'new' && <FormModal title={`${open.accountName} · ${open.date}`} wide onClose={() => setOpen(null)}><MatchedLines admin={admin} of={open} /></FormModal>}
    </Block>
  )
}

function MatchedLines({ admin, of }: { admin: AdminApi; of: Reconciliation }) {
  const load = useLoad(useCallback(() => admin.reconciledLines(of.id), [admin, of.id]))
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  return load.data ? <Lines lines={load.data} currency={of.currency} /> : <Skeleton />
}

function Lines({ lines, currency, ticked, onTick }: { lines: StatementEntry[]; currency: string; ticked?: Set<string>; onTick?: (line: StatementEntry) => void }) {
  return (
    <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.match.lines')}>
      <thead><tr>{onTick && <th />}<th>{t('web.payments.date')}</th><th>{t('web.match.in')}</th><th>{t('web.match.out')}</th><th>{t('web.gl.kind')}</th><th>{t('web.gl.description')}</th></tr></thead>
      <tbody>{lines.map((l) => (
        <tr key={key(l)}>
          {onTick && <td><input type="checkbox" aria-label={`${l.entryNumber} · ${money(l.amount, currency)}`} checked={ticked!.has(key(l))} onChange={() => onTick(l)} /></td>}
          <td><bdi dir="ltr" className="whitespace-nowrap">{l.date}</bdi><span className="block text-slate-600"><bdi dir="ltr" className="whitespace-nowrap">{l.entryNumber}</bdi></span></td>
          <td className="whitespace-nowrap">{l.amount > 0 ? money(l.amount, currency) : ''}</td><td className="whitespace-nowrap">{l.amount < 0 ? money(-l.amount, currency) : ''}</td>
          <td>{entryKind({ kind: 'manual', event: l.event })}</td><td>{[l.description, l.reference].filter(Boolean).join(' · ') || '—'}</td>
        </tr>
      ))}</tbody>
    </table></div>
  )
}

function MatchForm({ admin, accounts, onDone }: { admin: AdminApi; accounts: MoneyAccount[]; onDone: () => void }) {
  const [id] = useState(() => crypto.randomUUID())
  const today = iraqToday()
  const [value, setValue] = useState({ accountId: '', date: today, balance: '', note: '' })
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const action = useAction()
  const account = accounts.find((a) => a.id === value.accountId)
  const ready = account !== undefined && value.date !== '' && value.date <= today
  const open = useLoad(useCallback(async () => (ready ? admin.openStatement(value.accountId, value.date) : null), [admin, ready, value.accountId, value.date]))
  const currency = account?.currency ?? 'IQD'
  const balance = value.balance.trim() ? parseBalance(value.balance, currency) : undefined
  const lines = open.data?.lines ?? []
  const chosen = lines.filter((l) => ticked.has(key(l)))
  const sum = chosen.reduce((all, l) => all + thousandths(l.amount), 0)
  const left = open.data && balance !== undefined ? thousandths(balance) - thousandths(open.data.lastBalance) - sum : null
  const tick = (l: StatementEntry) => { const next = new Set(ticked); if (!next.delete(key(l))) next.add(key(l)); setTicked(next) }
  const change = (next: Partial<typeof value>) => { setTicked(new Set()); setValue({ ...value, ...next }) }
  const save = async () => {
    if (await action.run(async () => (await admin.reconcile({ id, accountId: value.accountId, date: value.date, balance: balance!, note: value.note.trim() || null, lines: chosen.map(({ entryId, lineNo }) => ({ entryId, lineNo })) }), true))) onDone()
  }
  return (
    <div className="space-y-5 text-sm">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field><select aria-label={t('web.soon.account')} value={value.accountId} onChange={(e) => change({ accountId: e.target.value })}><option value="">—</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}</select></Field>
        <Field><input type="date" aria-label={t('web.soon.statementDate')} max={today} min={open.data?.lastDate ?? undefined} value={value.date} onChange={(e) => change({ date: e.target.value })} /></Field>
        <Field problem={value.balance.trim() && balance === undefined ? t('web.money.invalid') : null}><input aria-label={t('web.soon.statementBalance')} inputMode="decimal" dir="ltr" value={value.balance} onChange={(e) => setValue({ ...value, balance: e.target.value })} /></Field>
        <Field><input aria-label={t('web.payments.note')} maxLength={300} value={value.note} onChange={(e) => setValue({ ...value, note: e.target.value })} /></Field>
      </div>
      {open.error && <LoadFailed message={open.error} onRetry={open.reload} />}
      {ready && !open.data && !open.error && <Skeleton />}
      {open.data && <>
        {lines.length === 0 ? <p className="text-slate-600">{t('web.match.noLines')}</p> : <>
          <button type="button" className="tool-button" onClick={() => setTicked(new Set(lines.map(key)))}>{t('web.match.tickAll')}</button>
          <Lines lines={lines} currency={currency} ticked={ticked} onTick={tick} />
        </>}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['web.match.last', open.data.lastBalance], ['web.match.ticked', sum / 1000], ['web.start.inBooks', open.data.booksBalance]] as const).map(([name, amount]) => <div key={name}><dt className="text-slate-600">{t(name)}</dt><dd className="font-semibold">{money(amount, currency)}</dd></div>)}
          <div><dt className="text-slate-600">{t('web.match.left')}</dt><dd role="status" className={`font-semibold ${left === 0 ? 'text-green-800' : 'text-amber-800'}`}>{left === null ? '—' : left === 0 ? t('web.match.agrees') : money(left / 1000, currency)}</dd></div>
        </dl>
      </>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <button type="button" className="tool-button bg-brand-700" disabled={action.busy || left !== 0} onClick={() => void save()}>{t('web.match.save')}</button>
    </div>
  )
}
