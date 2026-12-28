import { useCallback, useState } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { CustomerLocationMap } from './CustomerLocationMap.tsx'
import { useAction, useLoad } from './useLoad.ts'

type Position = { latitude: number; longitude: number }

// The position of one customer on a map (plan step 5.13). It comes from the customer map of the user's area; a user who may move customers (customers.location.write)
// clicks the map to choose a new spot and saves it.
export function CustomerPosition({ admin, customerId, canMove }: { admin: AdminApi; customerId: string; canMove: boolean }) {
  const located = useLoad(useCallback(async () => {
    const found = (await admin.mapCustomers()).find((c) => c.id === customerId)
    return { position: found ? ({ latitude: found.latitude, longitude: found.longitude } as Position) : null }
  }, [admin, customerId]))
  const [picked, setPicked] = useState<Position | null>(null)
  const [saved, setSaved] = useState(false)
  const action = useAction(() => {
    setSaved(true)
    located.reload()
  })
  const stored = located.data?.position ?? null
  const position = picked ?? stored
  const error = action.error ?? located.error
  return (
    <div className="space-y-2 text-sm">
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <CustomerLocationMap position={position} canMove={canMove} onPick={(latitude, longitude) => { setSaved(false); setPicked({ latitude, longitude }) }} />
      {located.data && !position && <p className="text-slate-600">{t('web.customers.noLocation')}</p>}
      {canMove && <p className="text-xs text-slate-600">{t('web.customers.pickOnMap')}</p>}
      {saved && <p role="status" className="text-green-700">{t('web.customers.locationSaved')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {canMove && picked && !saved && (
          <button className="bg-brand-700 px-3 py-1 text-white" disabled={action.busy} onClick={() => void action.run(() => admin.setCustomerLocation(customerId, picked.latitude, picked.longitude))}>{t('web.customers.saveLocation')}</button>
        )}
        {stored && !picked && (
          <a className="text-brand-700 underline" href={`https://www.google.com/maps/search/?api=1&query=${stored.latitude},${stored.longitude}`} target="_blank" rel="noopener noreferrer">{t('web.c360.directions')}</a>
        )}
      </div>
    </div>
  )
}
