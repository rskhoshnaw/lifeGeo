import { useCallback, useState } from 'react'
import { can, ledgerPageSize, Permissions, type AccountLedger, type AdminApi, type Me } from '../api/admin.ts'
import { BookDates, thisYear, type Dates } from '../components/BookDates.tsx'
import { Field } from '../components/Field.tsx'
import { accountLabel, accountTree, balanceText } from '../components/ledger.ts'
import { amount, money } from '../components/money.ts'
import { LoadMore, PageHead } from '../components/PageHead.tsx'
import { Figures } from '../components/Planned.tsx'
import { EmptyState, LoadFailed, Skeleton } from '../components/states.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { t } from '../i18n.ts'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { EntryWindow } from './JournalsPage.tsx'

/** The ledger of one account (plan step 5.149): what stood on it before, every line of the time chosen with the balance after it, and what stands on it at the end. */
export function LedgerPage({ admin, me, initialAccount }: { admin: AdminApi; me: Me; initialAccount?: string }) {
  const [accountId, setAccountId] = useState(initialAccount ?? '')
  const [dates, setDates] = useState<Dates>(thisYear)
  const accounts = useLoad(useCallback(() => admin.glAccounts(), [admin]))
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.tab.ledger')} note={t('web.gl.ledgerNote')} />
      {accounts.error && <LoadFailed message={accounts.error} onRetry={accounts.reload} />}
      {!accounts.data && !accounts.error && <Skeleton rows={2} />}
      {accounts.data && (
        <div className="toolbar">
          <Field><select aria-label={t('web.soon.account')} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">{t('web.gl.choose')}</option>
            {accountTree(accounts.data).map(({ account, depth }) => <option key={account.id} value={account.id}>{'\u2003'.repeat(depth) + accountLabel(account)}</option>)}
          </select></Field>
          <BookDates value={dates} onChange={setDates} />
        </div>
      )}
      {accounts.data && !accountId && <EmptyState text={t('web.gl.ledgerChoose')} />}
      {accountId && <Lines key={`${accountId} ${dates.from} ${dates.to}`} admin={admin} mayPost={can(me, ...Permissions.postJournals)} accountId={accountId} dates={dates} />}
    </section>
  )
}

function Lines({ admin, mayPost, accountId, dates }: { admin: AdminApi; mayPost: boolean; accountId: string; dates: Dates }) {
  const first = useLoad(useCallback(() => admin.accountLedger(accountId, dates.from, dates.to), [admin, accountId, dates.from, dates.to]))
  const [older, setOlder] = useState<AccountLedger['rows']>([])
  const [full, setFull] = useState(true)
  const [open, setOpen] = useState<string | null>(null)
  const more = useAction()
  if (first.error) return <LoadFailed message={first.error} onRetry={first.reload} />
  if (!first.data) return <Skeleton />
  const { account, opening, debit, credit, closing } = first.data
  const rows = [...first.data.rows, ...older]
  const next = async () => {
    const got = await more.run(() => admin.accountLedger(accountId, dates.from, dates.to, rows[rows.length - 1]!.lineId))
    if (got) { setOlder([...older, ...got.rows]); setFull(got.rows.length === ledgerPageSize) }
  }
  const reload = () => { setOpen(null); setOlder([]); setFull(true); first.reload() }
  return (
    <>
      <Figures items={[
        { label: t('web.gl.opening'), value: balanceText(opening), note: <bdi dir="ltr">{dates.from}</bdi> }, { label: t('web.soon.debitTotal'), value: money(debit, 'IQD'), note: '' },
        { label: t('web.soon.creditTotal'), value: money(credit, 'IQD'), note: '' }, { label: t('web.gl.closing'), value: balanceText(closing), note: <bdi dir="ltr">{dates.to}</bdi> },
      ]} />
      {rows.length === 0 ? <EmptyState text={t('web.gl.ledgerNone')} /> : (
        <>
          <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={accountLabel(account)}>
            <thead><tr>
              <th>{t('web.payments.number')}</th><th className="max-sm:hidden">{t('web.payments.date')}</th><th>{t('web.soon.debit')}</th><th>{t('web.soon.credit')}</th><th>{t('web.statement.balance')}</th>
              {account.isGroup && <th>{t('web.soon.account')}</th>}<th>{t('web.gl.description')}</th><th>{t('web.gl.original')}</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.lineId}>
                <td><button className="font-semibold whitespace-nowrap text-brand-800 underline" onClick={() => setOpen(r.entryId)}><bdi dir="ltr">{r.number}</bdi></button><span className="block text-slate-600 sm:hidden"><bdi dir="ltr">{r.date}</bdi></span></td>
                <td className="max-sm:hidden"><bdi dir="ltr" className="whitespace-nowrap">{r.date}</bdi></td><td>{r.debit > 0 ? amount(r.debit) : ''}</td><td>{r.credit > 0 ? amount(r.credit) : ''}</td><td className="font-semibold whitespace-nowrap">{balanceText(r.balance)}</td>
                {account.isGroup && <td>{accountLabel({ code: r.accountCode, name: r.accountName, systemKey: r.accountSystemKey })}</td>}
                <td>{[r.description, r.note].filter(Boolean).join(' · ') || '—'}</td><td className="whitespace-nowrap">{r.currency === 'IQD' ? '—' : money(r.amount, r.currency)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          {more.error && <p role="alert" className="text-sm text-red-700">{more.error}</p>}
          {full && rows.length >= ledgerPageSize
            ? <LoadMore count={rows.length} busy={more.busy} onClick={() => void next()} />
            : <button type="button" className="tool-button text-sm" onClick={() => downloadCsv(`ledger-${account.code}.csv`, [['number', 'date', 'account', 'debit', 'credit', 'balance', 'description', 'note', 'currency', 'amount'],
              ...rows.map((r) => [r.number, r.date, r.accountCode, r.debit, r.credit, r.balance, r.description, r.note, r.currency, r.amount])])}>{t('web.gl.csv')}</button>}
        </>
      )}
      {open && <EntryWindow key={open} admin={admin} id={open} mayPost={mayPost} onOpen={setOpen} onClose={() => setOpen(null)} onReversed={reload} />}
    </>
  )
}
