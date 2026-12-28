import type { KpiCounts, SalesReport } from '../api/admin.ts'
import { sumMoney, type Money } from './dashboardData.ts'

/** Average order amount. Orders are counted together for all currencies, so with two currencies there is no honest average: null. */
export function averageOrder(c: KpiCounts): Money | null {
  const [only, second] = sumMoney(c.orderTotals)
  return only && !second && c.orders > 0 ? { currency: only.currency, total: only.total / c.orders } : null
}

/** Approved returns as a part of the orders of the same currency, in percent with one decimal; null without orders. */
export function returnRate(c: KpiCounts, currency: string): number | null {
  const of = (list: Money[] | null | undefined) => sumMoney(list).find((m) => m.currency === currency)?.total ?? 0
  const orders = of(c.orderTotals)
  return orders > 0 ? Math.round((of(c.returnTotals) / orders) * 1000) / 10 : null
}

export interface Bar { key: string; name: string | null; now: number; before: number }
/** Net sales per place in one currency, this period beside the one before; the largest first, and a place that sold only before is kept. */
export function compareBars(now: SalesReport, before: SalesReport, currency: string): Bar[] {
  const of = (list: Money[]) => list.find((m) => m.currency === currency)?.total ?? 0
  const bars = new Map<string, Bar>()
  for (const r of now.rows) bars.set(r.id ?? '', { key: r.id ?? '', name: r.name, now: of(r.netSales), before: 0 })
  for (const r of before.rows) bars.set(r.id ?? '', { ...(bars.get(r.id ?? '') ?? { key: r.id ?? '', name: r.name, now: 0 }), before: of(r.netSales) })
  return [...bars.values()].filter((b) => b.now !== 0 || b.before !== 0).sort((a, b) => b.now - a.now || b.before - a.before)
}
