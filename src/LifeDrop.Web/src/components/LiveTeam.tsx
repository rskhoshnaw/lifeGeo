import { useRef, useState } from 'react'
import { Map as MapIcon } from 'lucide-react'
import type { LiveMapEntry } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { status } from '../pages/liveStatus.ts'
import { LiveMapView } from './LiveMapView.tsx'

// The live map on the dashboard (owner request 2026-12-28): the team on the map, and beside it who is on shift, the live ones first. A name flies to that person.
// Only the team is drawn here; the customers, the phones and the shifts are on the full page. Without tracking.read the server sends no positions and only the list shows.
export function LiveTeam({ entries, error, onOpen }: { entries: LiveMapEntry[] | null; error: string | null; onOpen: () => void }) {
  const [focus, setFocus] = useState<{ userId: string; seq: number } | null>(null)
  const pressed = useRef<{ x: number; y: number } | null>(null)
  const people = [...(entries ?? [])].sort((a, b) => Number(b.isLive) - Number(a.isLive))
  const precise = people.some((e) => e.precise)
  const row = (e: LiveMapEntry) => (
    <>
      <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${e.isLive ? 'bg-green-700' : 'bg-slate-400'}`} />
      <span className="min-w-0 flex-1 text-start">
        <span className="block truncate font-medium"><bdi>{e.email ?? e.userId}</bdi></span>
        <span className="block truncate text-xs text-slate-600">{status(e)}{e.lastCustomerName && <> · <bdi>{e.lastCustomerName}</bdi></>}</span>
      </span>
    </>
  )
  return (
    <article className="panel min-w-0 p-6" aria-label={t('web.map.title')}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{t('web.map.title')}</h3>
        <button className="tool-button text-sm" onClick={onOpen}><MapIcon className="size-4" aria-hidden="true" />{t('web.dash.openMap')}</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {entries?.length === 0 && <p className="text-sm text-slate-600">{t('web.map.nobody')}</p>}
      {people.length > 0 && !precise && <p className="mb-3 text-sm text-slate-600">{t('web.map.statusOnly')}</p>}
      {people.length > 0 && (
        <div className={precise ? 'grid gap-4 lg:grid-cols-12' : ''}>
          {precise && (
            // A click on the map opens the full page (owner request); dragging it and its zoom buttons still work here. The button above does the same for the keyboard.
            <div
              className="map-link min-w-0 lg:col-span-8"
              title={t('web.dash.openMap')}
              onPointerDown={(e) => { pressed.current = { x: e.clientX, y: e.clientY } }}
              onClick={(e) => {
                const from = pressed.current
                const dragged = from !== null && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 5
                if (!dragged && !(e.target as Element).closest('.maplibregl-ctrl')) onOpen()
              }}
            >
              <LiveMapView entries={people} focus={focus} />
            </div>
          )}
          <ul className="max-h-96 space-y-2 overflow-y-auto text-sm lg:col-span-4">
            {people.map((e) => (
              <li key={e.userId}>
                {e.latitude !== null && e.longitude !== null
                  ? <button className="tile flex w-full items-center gap-3 hover:bg-slate-100" title={t('web.map.find')} onClick={() => setFocus({ userId: e.userId, seq: (focus?.seq ?? 0) + 1 })}>{row(e)}</button>
                  : <div className="tile flex items-center gap-3">{row(e)}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  )
}
