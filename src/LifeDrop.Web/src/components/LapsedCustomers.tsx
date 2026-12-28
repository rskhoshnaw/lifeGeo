import { useCallback, useState } from 'react'
import { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useLoad } from './useLoad.ts'

const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'short' })

// Customers who have not ordered for a while (plan step 5.88), longest wait first, within what the reader may see. A quiet note when the list cannot be read.
export function LapsedCustomers({ admin }: { admin: AdminApi }) {
  const [days, setDays] = useState(30)
  const list = useLoad(useCallback(() => admin.lapsedCustomers(days), [admin, days]))
  const items = list.data ?? []
  return (
    <section className="space-y-2 rounded border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">{t('web.lapsed.title')}</h3>
        <label className="flex items-center gap-1">
          {t('web.lapsed.days')}
          <select aria-label={t('web.lapsed.days')} className="rounded border px-2 py-1" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[30, 60, 90, 180].map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
      </div>
      {list.error && <p className="text-slate-600">{t('web.lapsed.failed')}</p>}
      {!list.error && list.data && items.length === 0 && <p className="text-slate-600">{t('web.lapsed.none')}</p>}
      {items.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr className="border-b">
              <th className="py-1">{t('web.lapsed.customer')}</th>
              <th>{t('web.lapsed.city')}</th>
              <th>{t('web.lapsed.owner')}</th>
              <th>{t('web.lapsed.lastOrder')}</th>
              <th>{t('web.lapsed.daysSince')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id} className="border-b">
                <td className="py-1">
                  {c.code} · {c.name}
                </td>
                <td>{c.city ?? '—'}</td>
                <td>{c.ownerEmail ?? '—'}</td>
                <td>{c.lastOrderAt ? day.format(new Date(c.lastOrderAt)) : t('web.lapsed.never')}</td>
                <td>{c.daysSince}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  )
}
