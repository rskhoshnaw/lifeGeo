import { useCallback, useState } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { downloadText } from './download.ts'
import { dailyCashCsv } from './dailyCashCsv.ts'
import { useLoad } from './useLoad.ts'

// Cash and credit per Iraq day and currency (step 5.136). The default period is today in Baghdad.
const qty = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const baghdadToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date())

export function DailyCash({ admin }: { admin: AdminApi }) {
  const [from, setFrom] = useState(baghdadToday)
  const [to, setTo] = useState(baghdadToday)
  const rows = useLoad(useCallback(() => admin.dailyCash(from, to), [admin, from, to]))
  return (
    <section className="mt-6">
      <div className="flex items-center gap-3">
        <h3 className="font-semibold">{t('web.daily.title')}</h3>
        {rows.data && rows.data.length > 0 && (
          <button type="button" className="text-sm underline" onClick={() => downloadText(`daily-cash-${from}-${to}.csv`, dailyCashCsv(rows.data ?? []), 'text/csv;charset=utf-8')}>CSV</button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
        <label className="grid gap-1">{t('web.movements.from')}<input type="date" className="rounded border px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="grid gap-1">{t('web.movements.to')}<input type="date" className="rounded border px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {rows.data && rows.data.length === 0 && <p className="mt-2 text-sm text-slate-600">{t('web.daily.none')}</p>}
      {rows.data && rows.data.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-1">{t('web.daily.day')}</th>
                <th>{t('web.daily.currency')}</th>
                <th>{t('web.daily.cashSales')}</th>
                <th>{t('web.daily.creditSales')}</th>
                <th>{t('web.daily.received')}</th>
                <th>{t('web.daily.paidOut')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={`${r.day}-${r.currency}`} className="border-b">
                  <td className="py-1">{r.day}</td>
                  <td>{r.currency}</td>
                  <td>{qty(r.cashSales)}</td>
                  <td>{qty(r.creditSales)}</td>
                  <td>{qty(r.received)}</td>
                  <td>{qty(r.paidOut)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
