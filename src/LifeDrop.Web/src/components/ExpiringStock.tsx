import { useCallback, useState } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { downloadText } from './download.ts'
import { expiringCsv } from './expiringCsv.ts'
import { useLoad } from './useLoad.ts'

// Batches that expire within the chosen days (step 5.135), soonest first; the expired ones are shown with a negative number of days left.
const qty = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

export function ExpiringStock({ admin }: { admin: AdminApi }) {
  const [days, setDays] = useState(90)
  const rows = useLoad(useCallback(() => admin.expiringBatches(days), [admin, days]))
  return (
    <section className="mt-6">
      <div className="flex items-center gap-3">
        <h3 className="font-semibold">{t('web.expiring.title')}</h3>
        {rows.data && rows.data.length > 0 && (
          <button type="button" className="text-sm underline" onClick={() => downloadText(`expiring-stock-${days}-days.csv`, expiringCsv(rows.data ?? []), 'text/csv;charset=utf-8')}>CSV</button>
        )}
      </div>
      <label className="mt-2 grid w-fit gap-1 text-sm">{t('web.expiring.days')}
        <input type="number" min={0} max={3650} className="w-28 rounded border px-2 py-1" value={days} onChange={(e) => setDays(Math.max(0, Math.min(3650, Number(e.target.value) || 0)))} />
      </label>
      {rows.data && rows.data.length === 0 && <p className="mt-2 text-sm text-slate-600">{t('web.expiring.none')}</p>}
      {rows.data && rows.data.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-1">{t('web.movements.warehouse')}</th>
                <th>{t('web.movements.product')}</th>
                <th>{t('web.expiring.batch')}</th>
                <th>{t('web.expiring.expiry')}</th>
                <th>{t('web.expiring.left')}</th>
                <th>{t('web.movements.closing')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={`${r.warehouseId}-${r.productId}-${r.batchNumber}-${r.expiryDate}`} className={`border-b ${r.daysLeft < 0 ? 'text-red-700' : ''}`}>
                  <td className="py-1">{r.warehouseCode} {r.warehouseName}</td>
                  <td>{r.productCode} {r.productName} ({r.unit})</td>
                  <td>{r.batchNumber}</td>
                  <td>{r.expiryDate}</td>
                  <td>{r.daysLeft}</td>
                  <td className="font-semibold">{qty(r.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
