import type { RouteHistory, RoutePoint } from '../api/admin.ts'
import { formatDuration } from '../api/geo.ts'
import { t } from '../i18n.ts'
import type { RouteView } from './routeShifts.ts'

const radius = 6_371_000
const rad = (degrees: number) => (degrees * Math.PI) / 180

export function metersBetween(a: Pick<RoutePoint, 'latitude' | 'longitude'>, b: Pick<RoutePoint, 'latitude' | 'longitude'>): number {
  const dLat = rad(b.latitude - a.latitude)
  const dLng = rad(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(h))
}

export interface RouteSummary { meters: number; stops: number; seconds: number; visits: number }

/** The figures of a day, counted from the points the server sent. Each shift is measured on its own, so the way between two shifts is not counted; fake positions are left out. */
export function summary(view: RouteView): RouteSummary {
  const lines = view.groups.map((g) => g.points.filter((p) => !p.isMocked))
  const meters = lines.reduce((sum, line) => sum + line.slice(1).reduce((n, p, i) => n + metersBetween(line[i]!, p), 0), 0)
  const first = view.points[0]
  const last = view.points[view.points.length - 1]
  return {
    meters,
    stops: view.stops.length,
    seconds: first && last ? (Date.parse(last.capturedAt) - Date.parse(first.capturedAt)) / 1000 : 0,
    visits: view.events.filter((e) => e.kind === 'check_in' && e.accepted).length,
  }
}

/** The same figures with their names, for the page and for the paper. */
export const summaryRows = (s: RouteSummary): [string, string][] => [
  [t('web.route.distance'), t('web.route.km', { km: (s.meters / 1000).toFixed(1) })],
  [t('web.route.stopCount'), String(s.stops)],
  [t('web.route.totalTime'), formatDuration(s.seconds)],
  [t('web.route.visitCount'), String(s.visits)],
]

const xml = (text: string) => text.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** The route as a GPX 1.1 file: one track, one segment per shift. The names are escaped. */
export function toGpx(route: Pick<RouteHistory, 'email' | 'date'>, view: RouteView): string {
  const point = (p: RoutePoint) => `      <trkpt lat="${p.latitude}" lon="${p.longitude}"><time>${xml(p.capturedAt)}</time></trkpt>`
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="LifeDrop" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk>', `    <name>${xml(`${route.email ?? ''} ${route.date}`.trim())}</name>`,
    ...view.groups.map((g) => `    <trkseg>\n${g.points.map(point).join('\n')}\n    </trkseg>`),
    '  </trk>', '</gpx>', '',
  ].join('\n')
}
