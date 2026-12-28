import type { DailyCashRow } from '../api/admin.ts'
import type { TextKey } from '../i18n.ts'

export interface FlowMonth { month: string; inflow: number; outflow: number }

/** The last `count` months up to today's, oldest first, e.g. 2026-07 … 2026-12. */
export function lastMonths(today: string, count: number): string[] {
  const at = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1
  return Array.from({ length: count }, (_, i) => {
    const m = at - count + 1 + i
    return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`
  })
}

/** Money from customers against money paid back to them, per month and in one currency; a month without rows is a real zero. */
export function monthlyFlow(rows: DailyCashRow[], months: string[], currency: string): FlowMonth[] {
  return months.map((month) => {
    const own = rows.filter((r) => r.currency === currency && r.day.startsWith(month))
    return { month, inflow: own.reduce((sum, r) => sum + r.received, 0), outflow: own.reduce((sum, r) => sum + r.paidOut, 0) }
  })
}

/** The rows of the ageing table; their amounts have no API yet. */
export const ageing: { name: TextKey; kind?: 'total' }[] = [{ name: 'web.soon.age30' }, { name: 'web.soon.age60' }, { name: 'web.soon.ageOver' }, { name: 'web.orders.total', kind: 'total' }]
