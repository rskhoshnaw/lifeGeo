import { useCallback, useState } from 'react'
import { Download } from 'lucide-react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { downloadText } from './download.ts'
import { dailyCashCsv } from './dailyCashCsv.ts'
import { Field } from './Field.tsx'
import { PageHead } from './PageHead.tsx'
import { LoadState } from './states.tsx'
import { useLoad } from './useLoad.ts'

// Cash and credit per Iraq day and currency (step 5.136). The default period is today in Baghdad.
const qty = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const baghdadToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date())

// `page`: it stands alone as a page of the menu; without it, it is one card of the accounting overview.
export function DailyCash({ admin, page = false }: { admin: AdminApi; page?: boolean }) {
  const [from, setFrom] = useState(baghdadToday)
  const [to, setTo] = useState(baghdadToday)
  const rows = useLoad(useCallback(() => admin.dailyCash(from, to), [admin, from, to]))
  const file = rows.data && rows.data.length > 0 && (
    <button type="button" className="tool-button" onClick={() => downloadText(`daily-cash-${from}-${to}.csv`, dailyCashCsv(rows.data ?? []), 'text/csv;charset=utf-8')}><Download className="size-4" aria-hidden="true" />CSV</button>
  )
  return (
    <section className={page ? 'space-y-6 p-6' : 'space-y-4'}>
      {page ? <PageHead title={t('web.daily.title')}>{file}</PageHead> : <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold">{t('web.daily.title')}</h3>{file}</div>}
      <div className={page ? 'toolbar' : 'flex flex-wrap gap-3'}>
        <Field><input type="date" aria-label={t('web.movements.from')} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field><input type="date" aria-label={t('web.movements.to')} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <LoadState load={rows} empty={t('web.daily.none')} />
      {rows.data && rows.data.length > 0 && (
        <div className="table-scroll">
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
