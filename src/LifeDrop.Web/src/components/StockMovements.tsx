import { unitLabel } from '../pages/productView.ts'
import { useCallback, useState } from 'react'
import { Download } from 'lucide-react'
import { Loaded } from './States.tsx'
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
    <section className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex-1 text-lg font-semibold">{t('web.movements.title')}</h3>
        {rows.data && rows.data.length > 0 && (
          <button type="button" className="tool-button" onClick={() => downloadText(`stock-movements-${from || 'all'}-${to || 'all'}.csv`, movementsCsv(rows.data ?? []), 'text/csv;charset=utf-8')}><Download className="size-4" aria-hidden="true" />CSV</button>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">{t('web.movements.from')}<input type="date" className="rounded border px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="grid gap-1">{t('web.movements.to')}<input type="date" className="rounded border px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <Loaded load={rows} none={t('web.movements.none')}>{(list) => (
        <div className="table-scroll">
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
              {list.map((r) => (
                <tr key={`${r.warehouseId}-${r.productId}`} className="border-b">
                  <td className="py-1">{r.warehouseCode} {r.warehouseName}</td>
                  <td>{r.productCode} {r.productName} ({unitLabel(r.unit)})</td>
                  <td><bdi dir="ltr">{qty(r.opening)}</bdi></td>
                  <td><bdi dir="ltr">{qty(r.in)}</bdi></td>
                  <td><bdi dir="ltr">{qty(r.out)}</bdi></td>
                  <td className="font-semibold"><bdi dir="ltr">{qty(r.closing)}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}</Loaded>
    </section>
  )
}
