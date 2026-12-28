import { Field } from './Field.tsx'
import { Download, Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AdminApi, type Place, type Province, type VisitList, type VisitListRow } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { Card } from './PageHead.tsx'
import { downloadText } from './download.ts'
import { csvCell } from './reportCsv.ts'

// Every visit with what was written about it (plan step 5.119): the dates and filters of the report above, plus visitor, province, city, status and outcome.
// "PDF" is the browser's print dialog on this table alone: it draws Kurdish and Arabic text correctly and can save as PDF.
const outcomes = ['products_presented', 'order_intent', 'follow_up_needed', 'no_interest', 'other', 'order_placed'] as const
const outcomeText = (outcome: string | null) => (outcome === null ? t('web.visitList.noReport') : t(`app.outcome.${outcome}` as TextKey))
const statusText = (status: string) => t(status === 'Completed' ? 'web.visitList.completed' : 'web.visitList.failedStatus')
const timeOf = (at: string | null) => (at ? new Date(at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit' }) : '')
const head = (): string[] =>
  (['web.visitList.date', 'web.visitList.time', 'web.reports.user', 'web.reports.team', 'web.visitList.code', 'web.visitList.customer', 'web.export.city', 'web.visitList.status', 'web.visitList.outcome', 'web.visitList.note'] as const).map((key) => t(key))
const cells = (r: VisitListRow) => [r.date, timeOf(r.arrivedAt), r.email ?? r.userId, r.teamName ?? '', r.code, r.name, r.city ?? '', statusText(r.status), outcomeText(r.outcome), r.note ?? '']
const statusColumn = 7
const noteColumn = 9

export function visitListCsv(report: VisitList): string {
  return `\ufeff${[head(), ...report.rows.map(cells)].map((row) => row.map((c) => csvCell(c)).join(',')).join('\r\n')}\r\n`
}

export function printVisits() {
  document.body.classList.add('print-visits')
  window.addEventListener('afterprint', () => document.body.classList.remove('print-visits'), { once: true })
  window.print()
}

export function VisitListReport({ admin, users, filter }: {
  admin: AdminApi
  users: { id: string; email: string | null }[]
  filter: { from: string; to: string; regionId: string; teamId: string; customerType: string }
}) {
  const [userId, setUser] = useState('')
  const [provinceId, setProvince] = useState('')
  const [cityId, setCity] = useState('')
  const [status, setStatus] = useState('')
  const [outcome, setOutcome] = useState('')
  const [cities, setCities] = useState<Place[]>([])
  const [provinces, setProvinces] = useState<Province[]>([])
  const [report, setReport] = useState<VisitList | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    Promise.resolve().then(() => admin.places(null)).then(setCities, () => setCities([]))
    Promise.resolve().then(() => admin.provinces()).then(setProvinces, () => setProvinces([]))
  }, [admin])

  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => admin.visitList({ ...filter, userId, provinceId, cityId, status, outcome }))
      .then(
        (r) => active && (setReport(r), setFailed(false)),
        () => active && setFailed(true),
      )
    return () => {
      active = false
    }
    // The filter object is made anew on every render; its five values are what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, filter.from, filter.to, filter.regionId, filter.teamId, filter.customerType, userId, provinceId, cityId, status, outcome])

  const select = (label: TextKey, value: string, change: (value: string) => void, options: { value: string; label: string }[]) => (
    <Field><select aria-label={t(label)} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">{t('web.reports.all')}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select></Field>
  )

  return (
    <Card
      className="print-area"
      title={t('web.visitList.title')}
      actions={report && report.rows.length > 0 && (
        <>
          <button className="tool-button" onClick={() => downloadText(`visits-${report.from}-${report.to}.csv`, visitListCsv(report), 'text/csv;charset=utf-8')}>
            <Download className="size-4" aria-hidden="true" />{t('web.visitCounts.excel')}
          </button>
          <button className="tool-button" onClick={printVisits}>
            <Printer className="size-4" aria-hidden="true" />{t('web.visitList.pdf')}
          </button>
        </>
      )}
    >
      <div className="no-print flex flex-wrap">
        {select('web.reports.user', userId, setUser, users.map((u) => ({ value: u.id, label: u.email ?? u.id })))}
        {select('web.visitList.province', provinceId, (v) => (setProvince(v), setCity('')), provinces.map((p) => ({ value: p.id, label: p.name })))}
        {select('web.export.city', cityId, setCity, cities.filter((c) => !provinceId || c.provinceId === provinceId).map((c) => ({ value: c.id, label: c.name })))}
        {select('web.visitList.status', status, setStatus, ['Completed', 'Failed'].map((s) => ({ value: s, label: statusText(s) })))}
        {select('web.visitList.outcome', outcome, setOutcome, [...outcomes.map((o) => ({ value: o as string, label: outcomeText(o) })), { value: 'none', label: t('web.visitList.noReport') }])}
      </div>
      {failed && <p className="text-sm text-slate-600">{t('web.visitList.loadFailed')}</p>}
      {report && report.rows.length === 0 && <p className="text-sm text-slate-600">{t('web.visitCounts.none')}</p>}
      {report && report.rows.length > 0 && (
        <>
          <p className="text-xs text-slate-600">
            <bdi dir="ltr">{report.from} – {report.to}</bdi> · {report.rows.length}
            {report.truncated && ` · ${t('web.visitList.truncated')}`}
          </p>
          <div className="table-scroll"><table className="w-full text-start text-sm">
            <thead>
              <tr className="border-b">
                {head().map((label) => (
                  <th key={label} className="py-2 text-start">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((r) => (
                <tr key={r.visitId} className="border-b align-top">
                  {cells(r).map((c, i) => (
                    <td key={i} className={i === noteColumn ? 'min-w-64' : 'whitespace-nowrap'}>{i === statusColumn ? <Badge tone={r.status === 'Completed' ? 'good' : 'bad'}>{c}</Badge> : c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table></div>
        </>
      )}
    </Card>
  )
}
