import type { KpiRow } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { MIN_PLANNED, scoreVisitors } from './teamScore.ts'

const pct = (value: number | null) => (value === null ? '—' : `${value}%`)

// The team scoreboard (plan step 5.99): visitors ranked by the habits they control (completed visits, visits on time, follow-ups not overdue), never by the amount sold. Built from the KPI
// report above, for the same days and filters.
export function TeamScoreboard({ users }: { users: KpiRow[] }) {
  const rows = scoreVisitors(users)
  if (rows.length === 0) return null
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">{t('web.score.title')}</h3>
      <p className="text-xs text-slate-600">{t('web.score.note', { min: MIN_PLANNED })}</p>
      <div className="table-scroll"><table className="w-full text-start text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-2">#</th>
            <th>{t('web.newCustomers.visitor')}</th>
            <th>{t('web.score.score')}</th>
            <th>{t('web.score.completion')}</th>
            <th>{t('web.score.onTime')}</th>
            <th>{t('web.score.followUps')}</th>
            <th>{t('web.score.planned')}</th>
            <th>{t('web.score.newCustomers')}</th>
            <th>{t('web.score.orders')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.userId} className="border-b">
              <td className="py-2">{r.rank ?? '—'}</td>
              <td>{r.email ?? r.userId}</td>
              <td className="font-semibold">{pct(r.score)}</td>
              <td>{pct(r.completion)}</td>
              <td>{pct(r.onTime)}</td>
              <td>{pct(r.followUps)}</td>
              <td>{r.planned}</td>
              <td>{r.newCustomers}</td>
              <td>{r.orders}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  )
}
