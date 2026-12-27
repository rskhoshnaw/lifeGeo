import { useCallback, useState } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { downloadText } from './download.ts'
import { movementsCsv } from './movementsCsv.ts'
import { useLoad } from './useLoad.ts'

// The warehouse movement report (step 5.134): for each warehouse and product, the balance before the period, what came in, what went out and the balance after it.
const qty = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

export function StockMovements({ admin }: { admin: AdminApi }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const rows = useLoad(useCallback(() => admin.warehouseMovements(from, to), [admin, from, to]))
  return (
    <section className="mt-6">
      <div className="flex items-center gap-3">
        <h3 className="font-semibold">{t('web.movements.title')}</h3>
        {rows.data && rows.data.length > 0 && (
          <button type="button" className="text-sm underline" onClick={() => downloadText(`stock-movements-${from || 'all'}-${to || 'all'}.csv`, movementsCsv(rows.data ?? []), 'text/csv;charset=utf-8')}>CSV</button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
        <label className="grid gap-1">{t('web.movements.from')}<input type="date" className="rounded border px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="grid gap-1">{t('web.movements.to')}<input type="date" className="rounded border px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {rows.data && rows.data.length === 0 && <p className="mt-2 text-sm text-slate-600">{t('web.movements.none')}</p>}
      {rows.data && rows.data.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-1">{t('web.movements.warehouse')}</th>
                <th>{t('web.movements.product')}</th>
                <th>{t('web.movements.opening')}</th>
                <th>{t('web.movements.incoming')}</th>
                <th>{t('web.movements.outgoing')}</th>
                <th>{t('web.movements.closing')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={`${r.warehouseId}-${r.productId}`} className="border-b">
                  <td className="py-1">{r.warehouseCode} {r.warehouseName}</td>
                  <td>{r.productCode} {r.productName} ({r.unit})</td>
                  <td>{qty(r.opening)}</td>
                  <td>{qty(r.in)}</td>
                  <td>{qty(r.out)}</td>
                  <td className="font-semibold">{qty(r.closing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
