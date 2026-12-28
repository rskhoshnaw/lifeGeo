import { AdminApi, can, Permissions, type Me, type Order } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'

export type RecordKind = 'customer' | 'order' | 'product'
export interface RecordHit { kind: RecordKind; id: string; title: string; detail: string }
export interface RecordResult { hits: RecordHit[]; failed: RecordKind[] }
export type RecordSearch = (text: string) => Promise<RecordResult>

export const minSearch = 2
const perKind = 5
const latin = (text: string) => text.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))

/** The kinds of records this user may look for: the page must be in the menu and the server's own read permission must be there. */
export function searchKinds(me: Me | null, pages: string[]): RecordKind[] {
  return [
    ...(pages.includes('customers') && can(me, ...Permissions.customers) ? ['customer' as const] : []),
    ...(pages.includes('orders') && can(me, 'orders.read') ? ['order' as const] : []),
    ...(pages.includes('catalog') && can(me, ...Permissions.catalog) ? ['product' as const] : []),
  ]
}

/** Searches the records with the calls that exist. Customers and products are searched by the server. The server has no text search for orders, so the latest 100 are read once
 *  and looked through here; the list says so. A kind that cannot be read is named, the others still show. */
export function createRecordSearch(admin: AdminApi, kinds: RecordKind[]): RecordSearch {
  let latest: Promise<Order[]> | null = null
  const orders = () => (latest ??= admin.latestOrders().catch((e: unknown) => {
    latest = null
    throw e
  }))
  const find: Record<RecordKind, (text: string) => Promise<RecordHit[]>> = {
    customer: async (text) => (await admin.customers(undefined, false, text)).slice(0, perKind).map((c) => ({ kind: 'customer', id: c.id, title: c.name, detail: [c.code, c.placePath?.[0]?.name].filter(Boolean).join(' · ') })),
    order: async (text) => {
      const wanted = latin(text).toLocaleLowerCase()
      return (await orders()).filter((o) => latin(`${o.number} ${o.customerCode} ${o.customerName}`).toLocaleLowerCase().includes(wanted)).slice(0, perKind)
        .map((o) => ({ kind: 'order', id: o.id, title: o.number, detail: `${o.customerName} · ${t(`web.orders.status.${o.status}` as TextKey)}` }))
    },
    product: async (text) => (await admin.products(false, text)).slice(0, perKind).map((p) => ({ kind: 'product', id: p.id, title: p.name, detail: p.code })),
  }
  return async (text) => {
    const results = await Promise.allSettled(kinds.map((k) => find[k](text)))
    return {
      hits: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
      failed: kinds.filter((_, i) => results[i]!.status === 'rejected'),
    }
  }
}
