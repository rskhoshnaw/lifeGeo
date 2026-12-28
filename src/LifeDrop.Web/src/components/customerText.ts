import type { Customer, CustomerHistory } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'

export const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const stamp = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'short', timeStyle: 'short' })
/** Date and time, kept together in a right-to-left line. */
export const when = (iso: string) => `\u2066${stamp.format(new Date(iso))}\u2069`
export const day = (iso: string) => stamp.format(new Date(iso)).split(',')[0]!
/** "name × 3" with the name kept apart, so a name that ends in Latin letters does not pull the number into itself. */
export const times = (name: string, quantity: number) => `\u2068${name}\u2069 × ${quantity.toLocaleString('en-US', { maximumFractionDigits: 3 })}`
export const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', hour: '2-digit', minute: '2-digit' })

export const approvalText = (status: string) => (['approved', 'pending', 'rejected'].includes(status) ? t(`web.approval.${status}` as TextKey) : status)

/** The type in the reader's language; a text the panel does not know (older data) is shown as it is. */
export function typeLabel(type: string): string {
  const key = type === 'MedicalAssistant' ? 'medical_assistant' : type.toLowerCase()
  return ['pharmacy', 'medical_assistant', 'doctor', 'wholesaler', 'other'].includes(key) ? t(`app.type.${key}` as TextKey) : type
}

export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((word) => [...word][0] ?? '').join('\u200c').toUpperCase()
export const placeText = (c: Customer) => (c.placePath ?? []).map((p) => p.name).join(' › ')

type Order = NonNullable<CustomerHistory['orders']>[number]
/** Newest first, whatever order the server sent. */
export const newestOrders = (orders: CustomerHistory['orders'] | undefined): Order[] => [...(orders ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
/** The last visit that really took place (a planned, failed or cancelled one is not a visit to the customer). */
export const lastVisit = (visits: CustomerHistory['visits'] | undefined) => (visits ?? []).filter((v) => v.status.toLowerCase() === 'completed').sort((a, b) => b.date.localeCompare(a.date))[0]
/** What was ordered but not delivered, for orders whose delivery is known. */
export const shortLines = (order: Order) => order.lines.filter((l) => l.deliveredQuantity !== null && l.deliveredQuantity < l.quantity).map((l) => ({ name: l.productName, missing: l.quantity - (l.deliveredQuantity ?? 0) }))
