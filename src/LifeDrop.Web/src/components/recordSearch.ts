import { AdminApi, can, Permissions, type Me } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'

export type RecordKind = 'customer' | 'order' | 'product'
export interface RecordHit { kind: RecordKind; id: string; title: string; detail: string }
export interface RecordResult { hits: RecordHit[]; failed: RecordKind[] }
export type RecordSearch = (text: string) => Promise<RecordResult>

export const minSearch = 2
const perKind = 5

/** The kinds of records this user may look for: the page must be in the menu and the server's own read permission must be there. */
export function searchKinds(me: Me | null, pages: string[]): RecordKind[] {
  return [
    ...(pages.includes('customers') && can(me, ...Permissions.customers) ? ['customer' as const] : []),
    ...(pages.includes('orders') && can(me, 'orders.read') ? ['order' as const] : []),
    ...(pages.includes('catalog') && can(me, ...Permissions.catalog) ? ['product' as const] : []),
  ]
}

/** Searches the records on the server. A kind that cannot be read is named, the others still show. */
export function createRecordSearch(admin: AdminApi, kinds: RecordKind[]): RecordSearch {
  const find: Record<RecordKind, (text: string) => Promise<RecordHit[]>> = {
    customer: async (text) => (await admin.customers(undefined, false, text)).slice(0, perKind).map((c) => ({ kind: 'customer', id: c.id, title: c.name, detail: [c.code, c.placePath?.[0]?.name].filter(Boolean).join(' · ') })),
    order: async (text) => (await admin.findOrders(text)).slice(0, perKind).map((o) => ({ kind: 'order', id: o.id, title: o.number, detail: `${o.customerName} · ${t(`web.orders.status.${o.status}` as TextKey)}` })),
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
