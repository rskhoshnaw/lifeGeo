import { useCallback, useEffect, useState } from 'react'
import type { AdminApi, MapCustomer } from '../api/admin.ts'
import { useLoad } from '../components/useLoad.ts'
import { LiveMapView } from '../components/LiveMapView.tsx'
import { WhatsAppButton } from '../components/WhatsAppButton.tsx'
import { t } from '../i18n.ts'
import { contactAt, leftOpen, problems, status } from './liveStatus.ts'

const refreshMs = 30_000
const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit' })

// Basic live map (plan step 1.19, decision D3): users on shift, refreshed every 30 s. A point older than
// 10 minutes (points arrive about every 3 minutes) is never shown as live. Users without tracking.read see status only; the server sends no coordinates.
export function LiveMapPage({ admin }: { admin: AdminApi }) {
  const live = useLoad(useCallback(() => admin.liveMap(), [admin]))
  const { reload } = live
  useEffect(() => {
    const timer = setInterval(reload, refreshMs)
    return () => clearInterval(timer)
  }, [reload])

  // The customers of the user's area, grouped on the map; the map still works when the user may not read customers.
  const [customers, setCustomers] = useState<MapCustomer[]>([])
  useEffect(() => {
    admin.mapCustomers().then(setCustomers, () => setCustomers([]))
  }, [admin])

  const [focus, setFocus] = useState<{ userId: string; seq: number } | null>(null)
  const entries = live.data ?? []
  const anyPrecise = entries.some((e) => e.precise)
  return (
    <section className="space-y-4 p-6">
      <h2 className="text-xl font-semibold">{t('web.map.title')}</h2>
      {live.error && <p role="alert" className="text-sm text-red-700">{live.error}</p>}
      {customers.length > 0 && anyPrecise && <p className="text-xs text-slate-600">{t('web.map.customers')} · {t('web.map.cooperates')}</p>}
      {live.data && anyPrecise && <LiveMapView entries={entries} customers={customers} focus={focus} />}
      {live.data && !anyPrecise && entries.length > 0 && <p className="text-sm text-slate-600">{t('web.map.statusOnly')}</p>}
      {live.data?.length === 0 && <p className="text-slate-600">{t('web.map.nobody')}</p>}
      {entries.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.map.user')}</th>
              <th>{t('web.map.team')}</th>
              <th>{t('web.map.status')}</th>
              <th>{t('web.map.lastUpdate')}</th>
              <th>{t('web.map.shiftStarted')}</th>
              <th>{t('web.map.phone')}</th>
              <th>{t('web.map.lastCustomer')}</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.userId} className="border-b">
                <td className="py-2">
                  {e.latitude !== null && e.longitude !== null ? (
                    <button className="text-start text-brand-700 underline" title={t('web.map.find')} aria-label={t('web.map.findUser', { user: e.email ?? e.userId })} onClick={() => setFocus({ userId: e.userId, seq: (focus?.seq ?? 0) + 1 })}>
                      {e.email ?? e.userId}
                    </button>
                  ) : (
                    e.email ?? e.userId
                  )}
                  <WhatsAppButton phone={e.phone} who={e.email ?? e.userId} />
                </td>
                <td>{e.teamName ?? '—'}</td>
                <td className={e.isLive ? 'text-green-700' : 'text-slate-500'}>
                  {status(e)}
                  {e.isMocked && <span className="ms-2 text-red-700">{t('web.map.mock')}</span>}
                </td>
                <td>{contactAt(e) ? time.format(new Date(contactAt(e)!)) : '—'}</td>
                <td>
                  {time.format(new Date(e.shiftStartedAt))}
                  {leftOpen(e) && <span className="ms-2 text-amber-700">{t('web.map.leftOpen')}</span>}
                </td>
                <td className="text-xs">
                  {e.health ? (
                    <>
                      <div>{[e.health.platform, e.health.appVersion, e.health.batteryPercent !== null ? `${e.health.batteryPercent}%` : null].filter(Boolean).join(' · ')}</div>
                      {problems(e).map((k) => (
                        <div key={k} className="text-red-700">{t(k)}</div>
                      ))}
                    </>
                  ) : (
                    <span className="text-slate-500">{t('web.map.oldApp')}</span>
                  )}
                </td>
                <td>{e.lastCustomerName ? `${e.lastCustomerName} (${time.format(new Date(e.lastVisitAt!))})` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  )
}
