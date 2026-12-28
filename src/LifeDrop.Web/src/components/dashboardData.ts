import type { DailyCashRow, ExpiringBatchRow, WarehouseStockRow } from '../api/admin.ts'
import { parseCsv } from './csv.ts'

// The numbers behind the dashboard (plan step 5.144, stage 2). Everything comes from the existing API; nothing is estimated.
export type Money = { currency: string; total: number }
export type Period = 'today' | 'week' | 'month' | 'quarter'
export interface Range { from: string; to: string }

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The Iraq days of a period that ends today, and the days of the same length just before it. */
export function rangeOf(period: Period, today: string): { now: Range; before: Range } {
  const month = Number(today.slice(5, 7))
  const from = period === 'today' ? today
    : period === 'week' ? addDays(today, -6)
    : period === 'month' ? `${today.slice(0, 7)}-01`
    : `${today.slice(0, 4)}-${String(month - ((month - 1) % 3)).padStart(2, '0')}-01`
  const length = Math.round((Date.parse(today) - Date.parse(from)) / 86_400_000) + 1
  return { now: { from, to: today }, before: { from: addDays(from, -length), to: addDays(from, -1) } }
}

export type Compare = 'month' | 'lastMonth' | 'quarter'
/** The two periods that are compared; "last month" is a full month against the full month before it. */
export function periods(compare: Compare, today: string): { now: Range; before: Range } {
  if (compare !== 'lastMonth') return rangeOf(compare, today)
  const lastDay = addDays(`${today.slice(0, 7)}-01`, -1)
  const lastBefore = addDays(`${lastDay.slice(0, 7)}-01`, -1)
  return { now: { from: `${lastDay.slice(0, 7)}-01`, to: lastDay }, before: { from: `${lastBefore.slice(0, 7)}-01`, to: lastBefore } }
}

/** Adds money lists per currency (never across currencies), dinars first. */
export function sumMoney(...lists: (Money[] | null | undefined)[]): Money[] {
  const totals = new Map<string, number>()
  for (const m of lists.flatMap((l) => l ?? [])) totals.set(m.currency, (totals.get(m.currency) ?? 0) + m.total)
  return [...totals].map(([currency, total]) => ({ currency, total })).sort((a, b) => a.currency.localeCompare(b.currency))
}

/** Change in whole percent, or null when there is nothing to compare with. */
export function changePercent(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null
}

export interface TrendDay { day: string; sales: number; received: number }

/** One point for every day of the range; a day without rows is a real zero. */
export function trendOf(rows: DailyCashRow[], range: Range, currency: string): TrendDay[] {
  const days: TrendDay[] = []
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    const row = rows.find((r) => r.day === day && r.currency === currency)
    days.push({ day, sales: (row?.cashSales ?? 0) + (row?.creditSales ?? 0), received: row?.received ?? 0 })
  }
  return days
}

/** A round top for the axis, so the lines never touch the frame. */
export function niceMax(value: number): number {
  if (value <= 0) return 1
  const unit = 10 ** Math.floor(Math.log10(value))
  return [1, 1.5, 2, 3, 4, 5, 7.5, 10].map((x) => x * unit).find((x) => x >= value) ?? value
}

export interface TopProduct { code: string; name: string; unit: string; currency: string; quantity: number; revenue: number; priced: boolean }

/** The best sellers of an order-lines export: cancelled orders left out, the discount of the order taken off each line. */
export function topProducts(csv: string, currency: string, count = 5): TopProduct[] {
  const [header, ...records] = parseCsv(csv)
  if (!header) return []
  const at = Object.fromEntries(header.map((name, i) => [name, i]))
  const products = new Map<string, TopProduct>()
  for (const r of records) {
    const cell = (name: string) => (r[at[name] ?? -1] ?? '').replace(/^'(?=[=+\-@])/, '')
    if (cell('status') === 'cancelled' || cell('currency') !== currency) continue
    const code = cell('product_code')
    const p = products.get(code) ?? { code, name: cell('product'), unit: cell('unit'), currency, quantity: 0, revenue: 0, priced: true }
    p.quantity += Number(cell('quantity'))
    p.revenue += Number(cell('line_total')) * (1 - Number(cell('discount_percent')) / 100)
    if (cell('line_total') === '') p.priced = false   // this reader may not see the price of that customer
    products.set(code, p)
  }
  return [...products.values()].sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity).slice(0, count)
}

/** Same rule as the Warehouses page: counted stock at or below the product's limit. */
export const lowStock = (rows: WarehouseStockRow[]) => rows.filter((r) => r.counted && r.minStock != null && r.quantity <= r.minStock)
export const expired = (rows: ExpiringBatchRow[]) => rows.filter((r) => r.daysLeft < 0)
