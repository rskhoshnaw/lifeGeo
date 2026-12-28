import { Field } from './Field.tsx'
import { useEffect, useState } from 'react'
import { AdminApi, iraqToday, type NewCustomerRow, type NewCustomersReport } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { downloadText } from './download.ts'
import { csvCell } from './reportCsv.ts'

const typeKey = (type: string) => (type === 'MedicalAssistant' ? 'medical_assistant' : type.toLowerCase())
const monthsBack = (month: string, back: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 - back, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

// The customers each visitor added, month by month (plan step 5.95): all visitors of the report above, or one chosen. Per row: all, already approved, who cooperate, who do not, with a position
// on the map, and the types. The first row of a month is the total of that month.
export function NewCustomersReportView({ admin, users, filter }: { admin: AdminApi; users: { id: string; email: string | null }[]; filter: { regionId: string; teamId: string } }) {
  const thisMonth = iraqToday().slice(0, 7)
  const [from, setFrom] = useState(monthsBack(thisMonth, 5))
  const [to, setTo] = useState(thisMonth)
  const [userId, setUserId] = useState('')
  const [report, setReport] = useState<NewCustomersReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    if (!from || !to || to < from) return
    Promise.resolve().then(() => admin.newCustomersReport(from, to, userId, filter.regionId, filter.teamId)).then(
      (r) => active && (setReport(r), setError(null)),
      () => active && setError('x'),
    )
    return () => {
      active = false
    }
  }, [admin, from, to, userId, filter.regionId, filter.teamId])

  const types = (r: NewCustomerRow) => Object.entries(r.byType).map(([type, n]) => `${t(`app.type.${typeKey(type)}` as TextKey)}: ${n}`).join(' · ')
  const monthOf = (r: NewCustomerRow) => r.month.slice(0, 7)
  const download = () => {
    if (!report) return
    const head = ['month', 'visitor', 'new customers', 'approved', 'cooperates', 'does not cooperate', 'with position', 'types']
    const line = (r: NewCustomerRow, who: string) => [monthOf(r), who, r.total, r.approved, r.cooperates, r.notCooperates, r.withLocation, Object.entries(r.byType).map(([k, n]) => `${k}: ${n}`).join('; ')].map(csvCell).join(',')
    const lines = report.months.flatMap((m) => [line(m, 'TOTAL'), ...report.rows.filter((r) => monthOf(r) === monthOf(m)).map((r) => line(r, r.email ?? r.userId))])
    downloadText(`new-customers-${from}-${to}.csv`, ['\ufeff' + head.map(csvCell).join(','), ...lines].join('\r\n') + '\r\n', 'text/csv;charset=utf-8')
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 text-lg font-semibold">{t('web.newCustomers.title')}</h3>
        <label className="flex items-center gap-1">
          {t('web.newCustomers.from')}
          <input type="month" aria-label={t('web.newCustomers.from')} className="rounded border px-2 py-1 text-sm" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex items-center gap-1">
          {t('web.newCustomers.to')}
          <input type="month" aria-label={t('web.newCustomers.to')} className="rounded border px-2 py-1 text-sm" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </label>
        <Field><select aria-label={t('web.newCustomers.visitor')} className="rounded border px-2 py-1 text-sm" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">{t('web.newCustomers.all')}</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.email ?? u.id}
            </option>
          ))}
        </select></Field>
        {report && report.rows.length > 0 && (
          <button className="tool-button" onClick={download}>
            {t('web.reports.download')}
          </button>
        )}
      </div>
      {error && <p className="text-sm text-slate-600">{t('web.newCustomers.failed')}</p>}
      {report && report.rows.length === 0 && <p className="panel p-8 text-center text-slate-600">{t('web.newCustomers.none')}</p>}
      {report && report.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.newCustomers.month')}</th>
              <th>{t('web.newCustomers.visitor')}</th>
              <th>{t('web.newCustomers.total')}</th>
              <th>{t('web.newCustomers.approved')}</th>
              <th>{t('web.newCustomers.cooperates')}</th>
              <th>{t('web.newCustomers.notCooperates')}</th>
              <th>{t('web.newCustomers.withPosition')}</th>
              <th>{t('web.newCustomers.types')}</th>
            </tr>
          </thead>
          <tbody>
            {report.months.flatMap((m) => [
              <tr key={`m-${monthOf(m)}`} className="border-b bg-slate-50 font-semibold">
                <td className="py-2">{monthOf(m)}</td>
                <td>{t('web.reports.total')}</td>
                <td>{m.total}</td>
                <td>{m.approved}</td>
                <td>{m.cooperates}</td>
                <td>{m.notCooperates}</td>
                <td>{m.withLocation}</td>
                <td>{types(m)}</td>
              </tr>,
              ...report.rows
                .filter((r) => monthOf(r) === monthOf(m))
                .map((r) => (
                  <tr key={`${monthOf(m)}-${r.userId}`} className="border-b">
                    <td className="py-2" />
                    <td>{r.email ?? r.userId}</td>
                    <td>{r.total}</td>
                    <td>{r.approved}</td>
                    <td>{r.cooperates}</td>
                    <td>{r.notCooperates}</td>
                    <td>{r.withLocation}</td>
                    <td>{types(r)}</td>
                  </tr>
                )),
            ])}
          </tbody>
        </table></div>
      )}
    </div>
  )
}
