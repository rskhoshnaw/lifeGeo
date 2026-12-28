import { useEffect, useState } from 'react'
import { AdminApi, type VisitCounts } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { downloadText } from './download.ts'
import { csvCell } from './reportCsv.ts'

// How many times was each customer visited? (plan step 5.114) For the dates and filters of the report above: per customer the completed and failed visits, how many visitors went and the date of the last
// completed visit. Most visited first. A quiet note when the report cannot be loaded.
export function visitCountsCsv(report: VisitCounts): string {
  const head = ['code', 'customer', 'type', 'visits completed', 'visits failed', 'visitors', 'last visit']
  const rows = report.rows.map((r) => [r.code, r.name, r.type, r.completed, r.failed, r.visitors, r.lastVisit ?? ''])
  return `﻿${[head, ...rows].map((row) => row.map((c) => csvCell(c)).join(',')).join('\n')}\n`
}

export function VisitCountsReport({ admin, filter }: { admin: AdminApi; filter: { from: string; to: string; regionId: string; teamId: string; customerType: string } }) {
  const [report, setReport] = useState<VisitCounts | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => admin.visitCounts(filter.from, filter.to, filter.regionId, filter.teamId, filter.customerType))
      .then(
        (r) => active && (setReport(r), setFailed(false)),
        () => active && setFailed(true),
      )
    return () => {
      active = false
    }
  }, [admin, filter.from, filter.to, filter.regionId, filter.teamId, filter.customerType])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 text-lg font-semibold">{t('web.visitCounts.title')}</h3>
        {report && report.rows.length > 0 && (
          <button className="tool-button" onClick={() => downloadText(`visit-counts-${report.from}-${report.to}.csv`, visitCountsCsv(report), 'text/csv;charset=utf-8')}>
            {t('web.visitCounts.excel')}
          </button>
        )}
      </div>
      <p className="text-xs text-slate-600">{t('web.visitCounts.note')}</p>
      {failed && <p className="text-sm text-slate-600">{t('web.visitCounts.failed')}</p>}
      {report && report.rows.length === 0 && <p className="panel p-8 text-center text-slate-600">{t('web.visitCounts.none')}</p>}
      {report && report.rows.length > 0 && (
        <>
          <p className="text-sm">{t('web.visitCounts.summary', { customers: report.customers, completed: report.completed, failed: report.failed })}</p>
          {report.truncated && <p className="text-xs text-slate-600">{t('web.visitCounts.truncated')}</p>}
          <div className="table-scroll"><table className="w-full text-start text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-2">{t('web.visitCounts.customer')}</th>
                <th>{t('web.visitCounts.completed')}</th>
                <th>{t('web.visitCounts.failedVisits')}</th>
                <th>{t('web.visitCounts.visitors')}</th>
                <th>{t('web.visitCounts.last')}</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.customerId} className="border-b">
                  <td className="py-2">{r.code} · {r.name}</td>
                  <td>{r.completed}</td>
                  <td>{r.failed}</td>
                  <td>{r.visitors}</td>
                  <td>{r.lastVisit ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </>
      )}
    </div>
  )
}
