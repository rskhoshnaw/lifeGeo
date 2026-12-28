import type { RouteHistory } from '../api/admin.ts'
import { formatDuration } from '../api/geo.ts'
import { t, type TextKey } from '../i18n.ts'
import type { RouteView } from '../pages/routeShifts.ts'
import { summary, summaryRows } from '../pages/routeSummary.ts'
import type { DocSheet, Drawing } from './documentData.ts'

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit' })
const at = (iso: string) => clock.format(new Date(iso))
const width = 640
const height = 320
const edge = 16

/** The way of the day drawn to scale, north up, without streets: the map tiles belong to the map and are not copied to paper. Fake positions are left out, as in the distance. */
export function routeDrawing(view: RouteView): Drawing | undefined {
  const lines = view.groups.map((g) => ({ color: g.color, points: g.points.filter((p) => !p.isMocked) }))
  const all = [...lines.flatMap((l) => l.points), ...view.stops]
  if (all.length < 2) return undefined
  const lats = all.map((p) => p.latitude)
  const lngs = all.map((p) => p.longitude)
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)]
  const narrow = Math.cos((((south + north) / 2) * Math.PI) / 180)   // a degree of longitude is shorter than one of latitude
  const scale = Math.min((width - 2 * edge) / Math.max((east - west) * narrow, 1e-5), (height - 2 * edge) / Math.max(north - south, 1e-5))
  const place = (p: { latitude: number; longitude: number }): [number, number] => [
    Math.round((width / 2 + (p.longitude - (west + east) / 2) * narrow * scale) * 10) / 10,
    Math.round((height / 2 - (p.latitude - (south + north) / 2) * scale) * 10) / 10,
  ]
  return {
    label: t('web.route.drawing'), width, height,
    lines: lines.map((l) => ({ color: l.color, points: l.points.map(place) })),
    marks: view.stops.map((s, i) => { const [x, y] = place(s); return { text: String(i + 1), x, y } }),
  }
}

/** A day of a route as a paper: the figures, the drawing, and the stops and visits in the order they happened. */
export function routeSheet(route: Pick<RouteHistory, 'email' | 'userId' | 'date' | 'truncated'>, view: RouteView): DocSheet {
  const rows = [
    ...view.stops.map((s, i) => ({ at: s.from, row: [`${at(s.from)} – ${at(s.to)}`, `${t('web.route.stopCount')} ${i + 1}`, s.customerName ?? '—', formatDuration(s.seconds)] })),
    ...view.events.map((e) => ({ at: e.capturedAt, row: [at(e.capturedAt), t(`web.route.event.${e.kind}` as TextKey), e.customerName ?? '—', e.accepted ? '' : t('web.route.refused', { reason: e.rejectionReason ?? '' })] })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  return {
    title: t('web.route.title'), number: route.date, date: '',
    ...(route.truncated ? { warning: t('web.route.truncated') } : {}),
    partyLabel: t('web.route.user'), party: route.email ?? route.userId,
    refs: summaryRows(summary(view)), drawing: routeDrawing(view),
    columns: [t('web.route.time'), t('web.route.what'), t('web.payments.customer'), t('web.payments.note')],
    rows: rows.map((r) => r.row), totals: [], note: t('web.route.distanceNote'), signatures: [],
  }
}
