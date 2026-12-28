import type { RouteHistory, RoutePoint } from '../api/admin.ts'
import { routeView } from './routeShifts.ts'
import { summary, toGpx } from './routeSummary.ts'

const at = (minute: number, longitude: number, shiftId: string, isMocked = false): RoutePoint => ({ latitude: 0, longitude, accuracyMeters: 5, capturedAt: `2026-10-05T04:${String(minute).padStart(2, '0')}:00Z`, isMocked, shiftId })
const day: RouteHistory = {
  userId: 'u', email: 'a<b>@t1', date: '2026-10-05', truncated: false, stops: [],
  shifts: [{ shiftId: 's1', startedAt: '2026-10-05T04:00:00Z', endedAt: '2026-10-05T04:10:00Z', pointCount: 3, pointsPurged: false }, { shiftId: 's2', startedAt: '2026-10-05T04:20:00Z', endedAt: null, pointCount: 2, pointsPurged: false }],
  points: [at(0, 0, 's1'), at(5, 5, 's1', true), at(10, 0.01, 's1'), at(20, 1, 's2'), at(30, 1.01, 's2')],
  events: [
    { kind: 'check_in', accepted: true, rejectionReason: null, capturedAt: '2026-10-05T04:02:00Z', latitude: 0, longitude: 0, customerName: 'A', radiusMeters: 50, isMocked: false },
    { kind: 'check_in', accepted: false, rejectionReason: 'far', capturedAt: '2026-10-05T04:03:00Z', latitude: 0, longitude: 0, customerName: 'A', radiusMeters: 50, isMocked: false },
  ],
}

describe('figures of a route', () => {
  it('measures each shift alone and leaves fake positions out', () => {
    const s = summary(routeView(day, ''))
    expect(Math.round(s.meters)).toBe(2224)   // twice 0.01 degree at the equator; the fake point and the way between the shifts would add hundreds of kilometres
    expect(s.seconds).toBe(30 * 60)
    expect(s.visits).toBe(1)
  })

  it('writes one GPX segment per shift and escapes the name', () => {
    const gpx = toGpx(day, routeView(day, ''))
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2)
    expect(gpx.match(/<trkpt /g)).toHaveLength(5)
    expect(gpx).not.toContain('a<b>')
    expect(new DOMParser().parseFromString(gpx, 'application/xml').querySelector('parsererror')).toBeNull()
  })
})
