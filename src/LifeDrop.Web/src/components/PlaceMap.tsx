import { useCallback, useMemo } from 'react'
import type { AdminApi, Customer, LiveMapEntry, Place } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { LiveMapView } from './LiveMapView.tsx'
import { LoadFailed } from './states.tsx'
import { useLoad } from './useLoad.ts'

const nobody: LiveMapEntry[] = []
const page = 100
const most = 1000

/** The customers of a place and of everything below it, page by page; `more`: there are more than are read here. */
export async function customersOf(admin: AdminApi, placeId: string): Promise<{ ids: Set<string>; more: boolean }> {
  const ids = new Set<string>()
  let last: Customer | undefined
  while (ids.size < most) {
    const rows: Customer[] = await admin.customers(last, false, '', { placeId })
    rows.forEach((c) => ids.add(c.id))
    last = rows[rows.length - 1]
    if (rows.length < page) return { ids, more: false }
  }
  return { ids, more: true }
}

// The map beside the tree of places (design guide 4.14): where the customers of the open place are. The server has no borders of places, so none are drawn.
export function PlaceMap({ admin, place }: { admin: AdminApi; place: Place | null }) {
  const located = useLoad(useCallback(() => admin.mapCustomers(), [admin]))
  const id = place?.id ?? null
  // The answer keeps the place it belongs to, so the customers of one place never stand under the name of another.
  const inside = useLoad(useCallback(async () => ({ id, found: id ? await customersOf(admin, id) : null }), [admin, id]))
  const found = inside.data?.id === id ? inside.data.found : null
  const ready = located.data !== null && inside.data?.id === id
  const shown = useMemo(() => (!ready ? [] : found ? located.data!.filter((c) => found.ids.has(c.id)) : located.data!), [ready, found, located.data])
  const name = place?.name ?? t('web.places.allCities')
  const failed = located.error ? located : inside.error ? inside : null
  return (
    <article className="panel min-w-0 overflow-hidden xl:sticky xl:top-32" aria-label={t('web.places.mapOf', { name })}>
      <div className="space-y-1 border-b px-4 py-3">
        <h3 className="font-semibold">{t('web.places.mapOf', { name })}</h3>
        {ready && !failed && (
          <p role="status" className="text-xs text-slate-600">
            {found ? t('web.places.onMapOf', { shown: shown.length, count: found.ids.size }) : t('web.places.onMap', { shown: shown.length })}
            {found?.more && ` ${t('web.places.mapMore', { count: found.ids.size })}`}
          </p>
        )}
      </div>
      {failed ? <div className="p-4"><LoadFailed message={failed.error!} onRetry={failed.reload} /></div> : <div className="h-[clamp(20rem,60vh,42rem)]"><LiveMapView entries={nobody} customers={shown} fill fitCustomers /></div>}
    </article>
  )
}
