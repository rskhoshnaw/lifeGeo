import { t, type TextKey } from '../i18n.ts'

// The units of a product (owner decision 2026-11-18): the English word is what is stored; every screen shows it in the panel language. A unit an older product has that is not in the list is shown as it is.
export const productUnits = ['box', 'strip', 'bottle', 'vial', 'ampoule', 'tube', 'sachet', 'pack', 'carton', 'piece'] as const
export type ProductUnit = (typeof productUnits)[number]
export const unitLabel = (unit: string | null | undefined): string => (unit && (productUnits as readonly string[]).includes(unit) ? t(`web.unit.${unit}` as TextKey) : (unit ?? ''))

// Bonus (free units) of a line against the product's bonus percentage (owner request 2026-12-27; the same rule as the server's BonusRules).
// No percentage = no limit = never over. Used to show the line in red while it is typed and when it was saved.
export function bonusOverLimit(bonus: number, quantity: number, percent: number | null | undefined): boolean {
  return percent != null && Number.isFinite(bonus) && bonus > 0 && bonus * 100 > percent * quantity
}

// How close a product's expiry day is: expired (before today), soon (within 90 days, the limit of the stock warning) or fine.
export type ExpiryStatus = 'none' | 'ok' | 'soon' | 'expired'

export function expiryStatus(expiryDate: string | null | undefined, today: Date = new Date()): ExpiryStatus {
  if (!expiryDate) return 'none'
  const day = new Date(`${expiryDate.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(day.getTime())) return 'none'
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const limit = new Date(start)
  limit.setDate(limit.getDate() + 90)
  return day < start ? 'expired' : day <= limit ? 'soon' : 'ok'
}

export interface ProductFilters {
  text: string
  specialty: string
  manufacturer: string
  stock: '' | 'in' | 'out' | 'low'
  expiry?: '' | 'soon' | 'expired'
}

/** At or under the minimum that was set for the product, and not empty; without a minimum nothing is low. */
export const isLow = (p: { stockQty?: number | null; minStock?: number | null }) => p.minStock != null && p.stockQty != null && p.stockQty > 0 && p.stockQty <= p.minStock

// The gallery filters, applied in the browser to the list the server sent (text: code, name or scientific name).
export function filterProducts<T extends { code: string; name: string; scientificName?: string | null; barcode?: string | null; specialty?: string | null; manufacturer?: string | null; inStock?: boolean; stockQty?: number | null; minStock?: number | null; expiryDate?: string | null }>(items: T[], f: ProductFilters): T[] {
  const q = f.text.trim().toLowerCase()
  return items.filter(
    (p) =>
      (!q || [p.code, p.name, p.scientificName, p.barcode].some((v) => v?.toLowerCase().includes(q))) &&
      (!f.specialty || p.specialty === f.specialty) &&
      (!f.manufacturer || (p.manufacturer ?? '').toLowerCase() === f.manufacturer.toLowerCase()) &&
      (!f.stock || (f.stock === 'low' ? isLow(p) : (f.stock === 'in') === !!p.inStock)) &&
      (!f.expiry || expiryStatus(p.expiryDate) === f.expiry),
  )
}
