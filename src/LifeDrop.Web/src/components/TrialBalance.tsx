import { useCallback, useState } from 'react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { BookDates, thisYear, type Dates } from './BookDates.tsx'
import { accountLabel } from './ledger.ts'
import { amount } from './money.ts'
import { Block } from './Planned.tsx'
import { EmptyState, LoadFailed, NoAccess, Skeleton } from './states.tsx'
import { useLoad } from './useLoad.ts'

/** The trial balance (plan step 5.149): every account that has an entry, with what stood on it, what came on it and what stands on it now. The sums come from the server. */
export function TrialBalance({ admin, me, onLedger }: { admin: AdminApi; me: Me; onLedger: (accountId: string) => void }) {
  const [dates, setDates] = useState<Dates>(thisYear)
  if (!can(me, ...Permissions.finance)) return <NoAccess text={t('web.acc.noAccess')} />
  return (
    <Block title={t('web.soon.trialBalance')} hint={t('web.gl.trialHint')}>
      <div className="flex flex-wrap items-start gap-4 text-sm"><BookDates value={dates} onChange={setDates} /></div>
      <Table key={`${dates.from} ${dates.to}`} admin={admin} dates={dates} onLedger={onLedger} />
    </Block>
  )
}

const shown = (value: number) => (value > 0 ? amount(value) : '')

function Table({ admin, dates, onLedger }: { admin: AdminApi; dates: Dates; onLedger: (accountId: string) => void }) {
  const load = useLoad(useCallback(() => admin.trialBalance(dates.from, dates.to), [admin, dates.from, dates.to]))
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!load.data) return <Skeleton />
  const { rows, totals: s } = load.data
  if (rows.length === 0) return <EmptyState text={t('web.gl.trialNone')} />
  const equal = s.openingDebit === s.openingCredit && s.debit === s.credit && s.closingDebit === s.closingCredit
  const sides = <><th>{t('web.soon.debit')}</th><th>{t('web.soon.credit')}</th></>
  return (
    <>
      <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.trialBalance')}>
        <thead>
          <tr><th rowSpan={2}>{t('web.soon.account')}</th><th colSpan={2} scope="colgroup">{t('web.gl.closing')}</th><th colSpan={2} scope="colgroup">{t('web.gl.turnover')}</th><th colSpan={2} scope="colgroup">{t('web.gl.opening')}</th></tr>
          <tr>{sides}{sides}{sides}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.accountId}>
              <td><button className="text-start text-brand-800 underline" onClick={() => onLedger(r.accountId)}>{accountLabel(r)}</button></td>
              <td>{shown(r.closing)}</td><td>{shown(-r.closing)}</td><td>{shown(r.debit)}</td><td>{shown(r.credit)}</td><td>{shown(r.opening)}</td><td>{shown(-r.opening)}</td>
            </tr>
          ))}
          <tr className="bg-brand-50 font-semibold"><td>{t('web.orders.total')}</td>{[s.closingDebit, s.closingCredit, s.debit, s.credit, s.openingDebit, s.openingCredit].map((x, i) => <td key={i}>{amount(x)}</td>)}</tr>
        </tbody>
      </table></div>
      <p role={equal ? 'status' : 'alert'} className={`text-sm font-medium ${equal ? 'text-green-800' : 'text-red-700'}`}>{t(equal ? 'web.gl.balanced' : 'web.error.journalNotBalanced')}</p>
      <button type="button" className="tool-button text-sm" onClick={() => downloadCsv(`trial-balance-${dates.from}-${dates.to}.csv`, [['code', 'account', 'opening', 'debit', 'credit', 'closing'], ...rows.map((r) => [r.code, accountLabel(r), r.opening, r.debit, r.credit, r.closing])])}>{t('web.gl.csv')}</button>
    </>
  )
}
