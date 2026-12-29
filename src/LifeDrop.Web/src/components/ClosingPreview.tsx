import { useCallback } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { accountLabel } from './ledger.ts'
import { money } from './money.ts'
import { ltr } from './purchaseParts.tsx'
import { useLoad } from './useLoad.ts'

/** What closing a month will write, before it is closed (step 5.165). Nothing is shown while the accounting is not started: then nothing is written. */
export function ClosingPreview({ admin, periodId }: { admin: AdminApi; periodId: string }) {
  const load = useLoad(useCallback(() => admin.periodClosing(periodId), [admin, periodId]))
  if (load.error) return <span role="alert" className="block text-red-700">{load.error}</span>
  const p = load.data
  if (!p?.writes) return null
  return (
    <span className="mt-3 block space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
      {p.rows.length === 0 && <span className="block">{t('web.stat.noRevaluation')}</span>}
      {p.rows.length > 0 && p.rate === null && <strong className="block text-red-700">{t('web.stat.rateNeeded', { date: ltr(p.day) })}</strong>}
      {p.rows.length > 0 && p.rate !== null && (
        <>
          <span className="block">{t('web.stat.revaluation', { rate: money(p.rate, 'IQD'), date: ltr(p.day) })}</span>
          {p.rows.map((r) => <span key={r.accountId} className="flex flex-wrap justify-between gap-x-4"><span>{accountLabel(r)} · {money(r.balance, r.currency)}</span><strong>{money(r.difference ?? 0, 'IQD')}</strong></span>)}
        </>
      )}
      {p.yearProfit !== null && <span className="block">{t(p.yearProfit < 0 ? 'web.stat.yearLoss' : 'web.stat.yearProfit', { amount: money(Math.abs(p.yearProfit), 'IQD') })}</span>}
    </span>
  )
}
