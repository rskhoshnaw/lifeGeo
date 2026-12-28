import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, Download, GitCompareArrows, MapPin, Pause, Play, Printer } from 'lucide-react'
import { Badge } from '../components/Badge.tsx'
import { downloadText } from '../components/download.ts'
import { Field } from '../components/Field.tsx'
import { Modal } from '../components/Modal.tsx'
import { PrintDialog } from '../components/DocumentSheet.tsx'
import { routeSheet } from '../components/routeSheet.ts'
import { PageHead } from '../components/PageHead.tsx'
import { EmptyState, LoadFailed } from '../components/states.tsx'
import { AdminApi, iraqToday, type MapCustomer, type TrackableUser } from '../api/admin.ts'
import { formatDuration, nextIndex } from '../api/geo.ts'
import { useLoad } from '../components/useLoad.ts'
import { RouteMapView, type RouteFocus } from '../components/RouteMapView.tsx'
import { RouteCalendar } from '../components/RouteCalendar.tsx'
import { t, type TextKey } from '../i18n.ts'
import { summary, summaryRows, toGpx, type RouteSummary } from './routeSummary.ts'
import { routeView, shiftColor } from './routeShifts.ts'
import { errorMessage, type RouteDay, type RouteHistory } from '../api/admin.ts'

const playMs = 150
const speeds = [1, 2, 4]
const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const minutes = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit' })

// Route history and playback (plan step 2.11, decision D6): one user, one day; the line, the stops, the check-ins and a slider with a play button.
// Needs tracking.read and a user inside the reader's area. Exact points are kept for 90 days; every opening is audited by the server.
// `initialUser`: opened from a person on the live map.
export function RouteHistoryPage({ admin, initialUser = '', company = '' }: { admin: AdminApi; initialUser?: string; company?: string }) {
  const users = useLoad(useCallback(() => admin.trackingUsers(), [admin]))
  const [user, setUser] = useState(initialUser)
  // The customers of the reader's area on the map (as on the live map); the route works when the reader may not read customers.
  const [customers, setCustomers] = useState<MapCustomer[]>([])
  useEffect(() => {
    admin.mapCustomers().then(setCustomers, () => setCustomers([]))
  }, [admin])
  const [date, setDate] = useState(iraqToday())
  const [focus, setFocus] = useState<RouteFocus | null>(null)
  const [month, setMonth] = useState(`${iraqToday().slice(0, 7)}-01`)
  const [days, setDays] = useState<RouteDay[]>([])
  const [route, setRoute] = useState<RouteHistory | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [picking, setPicking] = useState(false)
  const [comparing, setComparing] = useState(false)
  const [printing, setPrinting] = useState(false)
  // '' = all shifts of the day together, otherwise the id of one shift (plan step 5.24).
  const [shiftId, setShiftId] = useState('')

  // Choosing another user or day clears the route and the playback; the route is then loaded for the new choice.
  const reset = () => {
    setRoute(null)
    setIndex(0)
    setPlaying(false)
    setShiftId('')
  }

  useEffect(() => {
    if (!user) return
    let active = true
    admin.routeHistory(user, date).then(
      (r) => active && (setRoute(r), setError(null)),
      (e: unknown) => active && setError(errorMessage(e)),
    )
    return () => {
      active = false
    }
  }, [admin, user, date])

  // The days of the month that have a route, for the calendar; a failure only leaves the calendar uncoloured.
  useEffect(() => {
    if (!user) return
    let active = true
    admin.routeDays(user, month).then(
      (d) => active && setDays(d),
      () => active && setDays([]),
    )
    return () => {
      active = false
    }
  }, [admin, user, month])

  const view = useMemo(() => (route ? routeView(route, shiftId) : null), [route, shiftId])
  const count = view?.points.length ?? 0
  useEffect(() => {
    if (!playing || index >= count - 1) return
    const timer = setTimeout(() => {
      const next = nextIndex(index, count)
      setIndex(next)
      if (next >= count - 1) setPlaying(false)
    }, playMs / speed)
    return () => clearTimeout(timer)
  }, [playing, index, count, speed])

  const loadSheet = useCallback(() => Promise.resolve(route && view ? [routeSheet(route, view)] : []), [route, view])
  const point = view?.points[index]
  const figures = view && count > 0 ? summary(view) : null
  const chooseShift = (id: string) => {
    setShiftId(id)
    setIndex(0)
    setPlaying(false)
  }
  const show = (kind: RouteFocus['kind'], i: number) => setFocus({ kind, index: i, seq: (focus?.seq ?? 0) + 1 })
  const row = (kind: RouteFocus['kind'], i: number, mark: ReactNode, text: ReactNode) => (
    <button className={`tile flex w-full items-center gap-3 text-start hover:bg-slate-100 ${focus?.kind === kind && focus.index === i ? 'border-brand-700 bg-brand-50' : ''}`} title={t('web.route.showOnMap')} onClick={() => show(kind, i)}>
      {mark}<span className="min-w-0 flex-1">{text}</span><MapPin className="size-4 shrink-0 text-slate-500" aria-hidden="true" />
    </button>
  )
  return (
    <section className="space-y-5 p-4 lg:p-6">
      <PageHead title={t('web.route.title')} note={t('web.route.retention')} />
      {users.error && <LoadFailed message={users.error} onRetry={users.reload} />}
      {error && <p role="alert" className="tile text-sm text-red-700">{error}</p>}
      <div className="toolbar">
        <Field><select aria-label={t('web.route.user')} value={user} onChange={(e) => (reset(), setUser(e.target.value))}>
          <option value="">{t('web.route.chooseUser')}</option>
          {(users.data ?? []).map((u: TrackableUser) => (
            <option key={u.id} value={u.id}>
              {u.email ?? u.id}
              {u.teamName ? ` · ${u.teamName}` : ''}
            </option>
          ))}
        </select></Field>
        <div className="field">
          <span>{t('web.route.date')}</span>
          <button className="tool-button min-h-[2.6rem] w-full" aria-haspopup="dialog" aria-label={`${t('web.route.chooseDay')}: ${date}`} onClick={() => setPicking(true)}><CalendarDays className="size-4" aria-hidden="true" /><bdi>{date}</bdi></button>
        </div>
        {route && view && count > 0 && (
          <>
            <button className="tool-button" onClick={() => downloadText(`route-${route.date}.gpx`, toGpx(route, view), 'application/gpx+xml')}><Download className="size-4" aria-hidden="true" />{t('web.route.gpx')}</button>
            <button className="tool-button" onClick={() => setPrinting(true)}><Printer className="size-4" aria-hidden="true" />{t('web.route.pdf')}</button>
            <button className="tool-button" onClick={() => setComparing(true)}><GitCompareArrows className="size-4" aria-hidden="true" />{t('web.route.compare')}</button>
          </>
        )}
      </div>
      {picking && (
        <Modal label={t('web.route.chooseDay')} title={t('web.route.chooseDay')} onClose={() => setPicking(false)} className="max-w-md">
          <div className="route-calendar p-5"><RouteCalendar month={month} days={user ? days : []} selected={date} today={iraqToday()} onPick={(d) => (reset(), setDate(d), setPicking(false))} onMonth={(m) => (setMonth(m), setDays([]))} /></div>
        </Modal>
      )}
      {printing && figures && <PrintDialog title={`${t('web.route.title')} · ${date}`} admin={admin} company={company} load={loadSheet} onClose={() => setPrinting(false)} />}
      {comparing && figures && <CompareDays admin={admin} user={user} day={date} figures={summary(routeView(route!, ''))} onClose={() => setComparing(false)} />}
      {!user && !users.error && <EmptyState text={t('web.route.start0')} />}
      {route && route.shifts.length > 1 && (
        <div className="space-y-2 text-sm" role="group" aria-label={t('web.route.shifts')}>
          <p className="font-medium">{t('web.route.shiftsOfDay', { count: route.shifts.length })}</p>
          <div className="segments flex-wrap rounded-lg">
            <button aria-pressed={shiftId === ''} onClick={() => chooseShift('')}>{t('web.route.allShifts')}</button>
            {route.shifts.map((s, i) => (
              <button key={s.shiftId} aria-pressed={shiftId === s.shiftId} onClick={() => chooseShift(s.shiftId)}>
                <span aria-hidden className="me-1 inline-block h-2 w-4 rounded" style={{ backgroundColor: shiftColor(i) }} />
                {t('web.route.shiftLabel', { number: i + 1, from: minutes.format(new Date(s.startedAt)), to: s.endedAt ? minutes.format(new Date(s.endedAt)) : t('web.route.open'), points: s.pointCount })}
              </button>
            ))}
          </div>
        </div>
      )}
      {route && route.shifts.some((s) => s.pointsPurged) && <p className="tile text-sm text-amber-800">{t('web.route.purged')}</p>}
      {route && route.truncated && <p className="tile text-sm text-amber-800">{t('web.route.truncated')}</p>}
      {route && count === 0 && <EmptyState text={t('web.route.nopoints')} />}
      {route && view && figures && (
        <div className="grid items-start gap-5 lg:grid-cols-12">
          <div className="min-w-0 space-y-3 lg:sticky lg:top-32 lg:col-span-8">
            <div className="panel h-[clamp(20rem,64vh,46rem)] overflow-hidden"><RouteMapView points={view.points} stops={view.stops} events={view.events} index={index} focus={focus} groups={view.groups} customers={customers} /></div>
            <details className="text-xs text-slate-600"><summary className="cursor-pointer font-medium">{t('web.route.about')}</summary><p className="mt-1">{t('web.route.legend')}</p></details>
          </div>
          <div className="min-w-0 space-y-4 lg:col-span-4">
            <article className="panel space-y-3 p-4 text-sm" aria-label={t('web.route.playback')}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold">{t('web.route.playback')}</h3>
                <div className="segments" role="group" aria-label={t('web.route.speed')}>
                  {speeds.map((x) => <button key={x} type="button" aria-pressed={speed === x} onClick={() => setSpeed(x)}><bdi>{x}×</bdi></button>)}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-700 text-white" aria-label={playing ? t('web.route.pause') : t('web.route.play')} title={playing ? t('web.route.pause') : t('web.route.play')} onClick={() => (index >= count - 1 ? (setIndex(0), setPlaying(true)) : setPlaying(!playing))}>
                  {playing ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
                </button>
                <input type="range" aria-label={t('web.route.position')} className="min-w-0 flex-1 accent-brand-700" min={0} max={count - 1} value={index} onChange={(e) => (setPlaying(false), setIndex(Number(e.target.value)))} />
              </div>
              <p className="text-xs text-slate-600">
                {t('web.route.point', { index: index + 1, count })}
                {point ? ` · ${time.format(new Date(point.capturedAt))} · ${t('web.route.accuracy', { meters: Math.round(point.accuracyMeters) })}` : ''}
                {point?.isMocked && <strong className="ms-2 text-red-700">{t('web.route.mock')}</strong>}
              </p>
            </article>
            <dl className="grid grid-cols-2 gap-3">
              {summaryRows(figures).map(([label, value]) => <div key={label} className="panel p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="text-lg font-bold">{value}</dd></div>)}
            </dl>
            <p className="text-xs text-slate-600">{t('web.route.distanceNote')}</p>
            <article className="panel space-y-3 p-4 text-sm">
              <h3 className="text-base font-semibold">{t('web.route.stops')}</h3>
              {view.stops.length === 0 && <p className="text-slate-600">{t('web.route.noStops')}</p>}
              <ol className="space-y-2">
                {view.stops.map((s, i) => (
                  <li key={s.from}>
                    {row('stop', i, <span className="grid size-7 shrink-0 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-800" aria-hidden="true">{i + 1}</span>, <>
                      {t('web.route.stop', { from: minutes.format(new Date(s.from)), to: minutes.format(new Date(s.to)), duration: formatDuration(s.seconds) })}
                      {s.customerName ? ` · ${t('web.route.nearCustomer', { customer: s.customerName, meters: s.customerDistanceMeters ?? 0 })}` : ''}
                    </>)}
                  </li>
                ))}
              </ol>
            </article>
            <article className="panel space-y-3 p-4 text-sm">
              <h3 className="text-base font-semibold">{t('web.route.events')}</h3>
              {view.events.length === 0 && <p className="text-slate-600">{t('web.route.noEvents')}</p>}
              <ul className="space-y-2">
                {view.events.map((e, i) => (
                  <li key={`${e.kind}-${e.capturedAt}`}>
                    {row('event', i, <Badge tone={e.accepted ? 'good' : 'bad'}>{minutes.format(new Date(e.capturedAt))}</Badge>, <>
                      {t(`web.route.event.${e.kind}` as TextKey)} · {e.customerName ?? ''}
                      {!e.accepted ? ` · ${t('web.route.refused', { reason: e.rejectionReason ?? '' })}` : ''}
                    </>)}
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </div>
      )}
    </section>
  )
}

/** The figures of the open day beside those of another day of the same person. */
function CompareDays({ admin, user, day, figures, onClose }: { admin: AdminApi; user: string; day: string; figures: RouteSummary; onClose: () => void }) {
  const [other, setOther] = useState('')
  const [result, setResult] = useState<{ day: string; figures: RouteSummary | null; error: string | null } | null>(null)
  useEffect(() => {
    if (!other) return
    let active = true
    admin.routeHistory(user, other).then(
      (r) => active && setResult({ day: other, figures: r.points.length > 0 ? summary(routeView(r, '')) : null, error: null }),
      (e: unknown) => active && setResult({ day: other, figures: null, error: errorMessage(e) }),
    )
    return () => {
      active = false
    }
  }, [admin, user, other])
  const second = result?.day === other ? result : null
  const others = second?.figures ? summaryRows(second.figures) : null
  return (
    <Modal label={t('web.route.compare')} title={t('web.route.compare')} form onClose={onClose}>
      <div className="space-y-4 p-5 text-sm">
        <Field><input type="date" aria-label={t('web.route.compareWith')} max={iraqToday()} value={other} onChange={(e) => setOther(e.target.value)} /></Field>
        <p className="text-xs text-slate-600">{t('web.route.compareNote')}</p>
        {second?.error && <p role="alert" className="text-red-700">{second.error}</p>}
        {second && !second.error && !others && <p role="status" className="text-slate-600">{t('web.route.nopoints')}</p>}
        <div className="table-scroll"><table className="w-full">
          <thead><tr><th /><th>{day}</th><th>{other || '—'}</th></tr></thead>
          <tbody>{summaryRows(figures).map(([label, value], i) => <tr key={label}><td>{label}</td><td>{value}</td><td>{others?.[i]![1] ?? '—'}</td></tr>)}</tbody>
        </table></div>
      </div>
    </Modal>
  )
}
