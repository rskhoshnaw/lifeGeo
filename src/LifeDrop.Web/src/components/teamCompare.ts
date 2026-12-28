import type { KpiRow } from '../api/admin.ts'
import type { TextKey } from '../i18n.ts'

type Counts = KpiRow['counts']
const count = (label: TextKey, value: (c: Counts) => number) => ({ id: label as string, label, currency: null as string | null, value })

/** What the visitors can be compared by. Money is one entry per currency, because two currencies never share a scale. */
export function teamMeasures(users: KpiRow[]) {
  const sales = (c: Counts) => c.netSales ?? c.orderTotals
  const currencies = [...new Set(users.flatMap((u) => sales(u.counts).map((m) => m.currency)))].sort()
  return [
    ...currencies.map((currency) => ({ id: `net-${currency}`, label: 'web.reports.netSales' as TextKey, currency: currency as string | null, value: (c: Counts) => sales(c).find((m) => m.currency === currency)?.total ?? 0 })),
    count('web.reports.orders', (c) => c.orders),
    count('web.team.visitsDone', (c) => c.visitsCompleted),
    count('web.reports.newCustomers', (c) => c.approvedNewCustomers),
  ]
}
export type TeamMeasure = ReturnType<typeof teamMeasures>[number]

/** The visitors by one measure, the largest first; the same value, the same place. */
export function rankTeam(users: KpiRow[], measure: TeamMeasure) {
  const rows = users.map((u) => ({ userId: u.userId, name: u.email ?? u.userId, value: measure.value(u.counts) })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
  return rows.map((r) => ({ ...r, rank: 1 + rows.filter((x) => x.value > r.value).length }))
}

/** From planned visits to delivered orders, for all of them together. Orders are counted by their own day, also those taken without a visit. */
export const visitSteps = (total: Counts): [TextKey, number][] => [
  ['web.team.visitsPlanned', total.visitsPlanned], ['web.team.visitsDone', total.visitsCompleted], ['web.reports.orders', total.orders], ['web.team.ordersDelivered', total.ordersDelivered],
]
