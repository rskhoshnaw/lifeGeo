import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LocateFixed, Maximize, Minimize, Phone, RefreshCw, Route, Search, TriangleAlert } from 'lucide-react'
import { can, Permissions, type AdminApi, type LiveMapEntry, type MapCustomer, type Me } from '../api/admin.ts'
import { useLoad } from '../components/useLoad.ts'
import { Badge, type Tone } from '../components/Badge.tsx'
import { initials } from '../components/mapPins.ts'
import { LiveMapView } from '../components/LiveMapView.tsx'
import { PageHead } from '../components/PageHead.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { WhatsAppButton } from '../components/WhatsAppButton.tsx'
import { t } from '../i18n.ts'
import { contactAt, leftOpen, presence, problems, status, type Presence } from './liveStatus.ts'

const refreshMs = 30_000
const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit' })
const tones: Record<Presence, Tone> = { live: 'good', stale: 'warn', none: 'neutral' }
const dots: Record<Presence, string> = { live: 'bg-green-700', stale: 'bg-amber-500', none: 'bg-slate-400' }
const nobody: LiveMapEntry[] = []

// The live map (plan step 1.19, decision D3; layout of step 5.144): users on shift, refreshed every 30 s, on a large map with the filters over it and a card for each person below. A point
// older than 10 minutes (points arrive about every 3 minutes) is never shown as live. Users without tracking.read see status only; the server sends no coordinates.
// The answer has no roles and does not say who moves; the role filter shows only for somebody who may read the users, and there is no "idle" state.
export function LiveMapPage({ admin, me, onRoute }: { admin: AdminApi; me: Me; onRoute: (userId: string) => void }) {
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
  const mayUsers = can(me, ...Permissions.users)
  const users = useLoad(useCallback(() => (mayUsers ? admin.users().catch(() => []) : Promise.resolve([])), [admin, mayUsers]))
  const rolesOf = useMemo(() => new Map((users.data ?? []).map((u) => [u.id, u.roles])), [users.data])

  const [focus, setFocus] = useState<{ userId: string; seq: number } | null>(null)
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [tab, setTab] = useState<'all' | Presence>('all')
  const frame = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement !== null && document.fullscreenElement === frame.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const entries = live.data ?? nobody
  const roles = [...new Set(entries.flatMap((e) => rolesOf.get(e.userId) ?? []))].sort()
  const matched = useMemo(() => {
    const wanted = text.trim().toLowerCase()
    return entries.filter((e) => (!wanted || `${e.email ?? ''} ${e.teamName ?? ''} ${e.lastCustomerName ?? ''}`.toLowerCase().includes(wanted)) && (!role || (rolesOf.get(e.userId) ?? []).includes(role)))
  }, [entries, text, role, rolesOf])
  const shown = useMemo(() => (tab === 'all' ? matched : matched.filter((e) => presence(e) === tab)), [matched, tab])
  const sorted = [...shown].sort((a, b) => Number(b.isLive) - Number(a.isLive))
  const count = (p: Presence) => matched.filter((e) => presence(e) === p).length
  const anyPrecise = entries.some((e) => e.precise)
  const chosen = focus ? shown.find((e) => e.userId === focus.userId) : undefined
  const find = (userId: string) => setFocus({ userId, seq: (focus?.seq ?? 0) + 1 })
  const card = (e: LiveMapEntry) => <PersonCard key={e.userId} entry={e} roles={rolesOf.get(e.userId) ?? []} selected={focus?.userId === e.userId} onFind={() => find(e.userId)} onRoute={can(me, ...Permissions.routeHistory) ? () => onRoute(e.userId) : undefined} />

  const filters = (
    <>
      <label className="relative block w-full sm:w-64">
        <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto size-4 text-slate-500" aria-hidden="true" />
        <input type="search" aria-label={t('web.map.search')} placeholder={t('web.map.search')} className="map-search w-full" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {roles.length > 1 && (
        <div className="segments shadow-sm" role="group" aria-label={t('web.map.role')}>
          {['', ...roles].map((r) => <button key={r} type="button" aria-pressed={role === r} onClick={() => setRole(r)}>{r || t('web.map.allRoles')}</button>)}
        </div>
      )}
    </>
  )
  const refresh = <button className="tool-button" onClick={reload}><RefreshCw className="size-4" aria-hidden="true" />{t('web.map.refresh')}</button>

  return (
    <section className="space-y-5 p-4 lg:p-6">
      <PageHead title={t('web.map.title')} note={live.data && !anyPrecise && entries.length > 0 ? t('web.map.statusOnly') : undefined}>{refresh}</PageHead>
      {live.error && <p role="alert" className="text-sm text-red-700">{live.error}</p>}
      {live.data?.length === 0 && <p className="panel p-6 text-slate-600">{t('web.map.nobody')}</p>}
      {anyPrecise ? (
        <div ref={frame} className="panel relative flex flex-col overflow-hidden bg-white">
          <div className="z-10 flex flex-wrap items-center gap-2 p-3 lg:pointer-events-none lg:absolute lg:inset-x-0 lg:top-0 lg:[&>*]:pointer-events-auto">
            {filters}
            {document.fullscreenEnabled && (
              <button className="tool-button ms-auto text-sm" onClick={() => void (full ? document.exitFullscreen() : frame.current?.requestFullscreen())}>
                {full ? <Minimize className="size-4" aria-hidden="true" /> : <Maximize className="size-4" aria-hidden="true" />}{full ? t('web.map.exitFullscreen') : t('web.map.fullscreen')}
              </button>
            )}
          </div>
          <div className={full ? 'min-h-0 flex-1' : 'h-[clamp(20rem,62vh,44rem)]'}><LiveMapView entries={shown} customers={customers} focus={focus} fill /></div>
          <div className="flex flex-wrap items-end gap-3 p-3 lg:pointer-events-none lg:absolute lg:bottom-6 lg:start-0">
            {chosen && (
              <div className="popover flex items-center gap-3 px-3 py-2 text-sm" role="status">
                <span className="avatar" aria-hidden="true">{initials(chosen.email, chosen.userId)}</span>
                <span className="min-w-0"><bdi className="block truncate font-semibold">{chosen.email ?? chosen.userId}</bdi><span className="text-xs text-slate-600">{status(chosen)}</span></span>
              </div>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-full border bg-white px-3 py-1.5 text-xs text-slate-700">
              {(['live', 'stale'] as const).map((p) => <span key={p} className="flex items-center gap-1.5"><span className={`size-2.5 rounded-full ${dots[p]}`} aria-hidden="true" />{t(p === 'live' ? 'web.map.live' : 'web.map.tabStale')}</span>)}
            </div>
          </div>
        </div>
      ) : entries.length > 0 && <div className="flex flex-wrap gap-2">{filters}</div>}
      {customers.length > 0 && anyPrecise && <p className="text-xs text-slate-600">{t('web.map.customers')} · {t('web.map.cooperates')}</p>}
      {entries.length > 0 && (
        <article className="panel min-w-0 space-y-4 p-4 lg:p-6" aria-label={t('web.map.people')}>
          <h3 className="flex items-center gap-2 text-lg font-semibold"><span className="size-2.5 rounded-full bg-green-700" aria-hidden="true" />{t('web.map.people')}</h3>
          <Tabs name="live" label={t('web.map.status')} value={tab} onChange={(id) => setTab(id as typeof tab)} items={[
            { id: 'all', label: t('web.map.tabAll'), count: matched.length },
            { id: 'live', label: t('web.map.live'), count: count('live') },
            { id: 'stale', label: t('web.map.tabStale'), count: count('stale') },
            { id: 'none', label: t('web.map.tabNone'), count: count('none') },
          ]} />
          <TabPanel name="live" id={tab} active>
            {sorted.length === 0 ? <p className="text-sm text-slate-600">{t('web.map.noMatch')}</p> : <ul className="person-cards">{sorted.map(card)}</ul>}
          </TabPanel>
        </article>
      )}
    </section>
  )
}

function PersonCard({ entry: e, roles, selected, onFind, onRoute }: { entry: LiveMapEntry; roles: string[]; selected: boolean; onFind: () => void; onRoute?: () => void }) {
  const who = e.email ?? e.userId
  const at = presence(e)
  const contact = contactAt(e)
  const phoneLine = e.health && [e.health.platform, e.health.appVersion, e.health.batteryPercent !== null ? `${e.health.batteryPercent}%` : null].filter(Boolean).join(' · ')
  const fact = (label: string, value: ReactNode) => <div className="flex justify-between gap-3"><dt className="shrink-0 text-slate-600">{label}</dt><dd className="min-w-0 text-end">{value}</dd></div>
  return (
    <li className={`flex min-w-0 flex-col gap-3 rounded-lg border bg-white p-4 text-sm ${selected ? 'border-brand-700 ring-1 ring-brand-700' : ''}`}>
      <div className="flex items-start gap-3">
        <span className="avatar relative" aria-hidden="true">{initials(e.email, e.userId)}<span className={`absolute -bottom-0.5 -end-0.5 size-3 rounded-full ring-2 ring-white ${dots[at]}`} /></span>
        <div className="min-w-0 flex-1">
          <bdi className="block truncate font-semibold" title={who}>{who}</bdi>
          <span className="block truncate text-xs text-slate-600">{[e.teamName, ...roles].filter(Boolean).join(' · ') || '—'}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5"><Badge tone={tones[at]}>{status(e)}</Badge>{e.isMocked && <Badge tone="bad">{t('web.map.mock')}</Badge>}</div>
      <dl className="space-y-1 text-xs">
        {fact(t('web.map.lastUpdate'), contact ? time.format(new Date(contact)) : '—')}
        {fact(t('web.map.shiftStarted'), <>{time.format(new Date(e.shiftStartedAt))}{leftOpen(e) && <span className="ms-1 text-amber-800">{t('web.map.leftOpen')}</span>}</>)}
        {fact(t('web.map.lastCustomer'), e.lastCustomerName ? `${e.lastCustomerName} (${time.format(new Date(e.lastVisitAt!))})` : '—')}
        {fact(t('web.map.phone'), phoneLine ? <bdi>{phoneLine}</bdi> : t('web.map.oldApp'))}
      </dl>
      {problems(e).map((k) => <p key={k} className="flex gap-1.5 text-xs text-red-700"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{t(k)}</p>)}
      <div className="mt-auto flex gap-1.5 border-t pt-3" role="group" aria-label={t('web.map.actions', { user: who })}>
        <WhatsAppButton phone={e.phone} who={who} compact />
        {e.phone && <a href={`tel:${e.phone.replace(/[^\d+]/g, '')}`} className="card-action" aria-label={t('web.map.callUser', { user: who })} title={t('web.map.callUser', { user: who })}><Phone className="size-4" aria-hidden="true" /></a>}
        {onRoute && <button className="card-action" aria-label={t('web.map.routeOf', { user: who })} title={t('web.map.routeOf', { user: who })} onClick={onRoute}><Route className="size-4" aria-hidden="true" /></button>}
        {e.latitude !== null && e.longitude !== null && <button className="card-action is-main" aria-label={t('web.map.findUser', { user: who })} title={t('web.map.find')} onClick={onFind}><LocateFixed className="size-4" aria-hidden="true" /></button>}
      </div>
    </li>
  )
}
