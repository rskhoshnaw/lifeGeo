import { useEffect, useState } from 'react'
import { AdminApi, type VisitImpact } from '../api/admin.ts'
import { t } from '../i18n.ts'

// Do visits lead to orders? (plan step 5.98) For the days and filters of the report above: per visitor the completed visits, the ones whose window after the visit is over and the share of those
// followed by an order of the customer. A recent visit is not counted until its window is over. A quiet note when the report cannot be loaded.
export function VisitImpactReport({ admin, filter }: { admin: AdminApi; filter: { from: string; to: string; regionId: string; teamId: string; customerType: string } }) {
  const [days, setDays] = useState(7)
  const [report, setReport] = useState<VisitImpact | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => admin.visitImpact(filter.from, filter.to, days, filter.regionId, filter.teamId, filter.customerType))
      .then(
        (r) => active && (setReport(r), setFailed(false)),
        () => active && setFailed(true),
      )
    return () => {
      active = false
    }
  }, [admin, days, filter.from, filter.to, filter.regionId, filter.teamId, filter.customerType])

  const rate = (r: { rate: number | null }) => (r.rate === null ? '—' : `${r.rate}%`)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 text-lg font-semibold">{t('web.impact.title')}</h3>
        <label className="flex items-center gap-1 text-sm">
          {t('web.impact.window')}
          <select aria-label={t('web.impact.window')} className="rounded border px-2 py-1" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 14, 30].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-slate-600">{t('web.impact.note', { days })}</p>
      {failed && <p className="text-sm text-slate-600">{t('web.impact.failed')}</p>}
      {report && report.rows.length === 0 && <p className="panel p-8 text-center text-slate-600">{t('web.impact.none')}</p>}
      {report && report.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.newCustomers.visitor')}</th>
              <th>{t('web.impact.completed')}</th>
              <th>{t('web.impact.matured')}</th>
              <th>{t('web.impact.withOrder')}</th>
              <th>{t('web.impact.rate')}</th>
            </tr>
          </thead>
          <tbody>
            {[...report.rows, report.total].map((r, i) => (
              <tr key={i === report.rows.length ? 'total' : r.userId} className={`border-b ${i === report.rows.length ? 'font-semibold' : ''}`}>
                <td className="py-2">{i === report.rows.length ? t('web.reports.total') : (r.email ?? r.userId)}</td>
                <td>{r.completed}</td>
                <td>{r.matured}</td>
                <td>{r.withOrder}</td>
                <td>{rate(r)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </div>
  )
}
