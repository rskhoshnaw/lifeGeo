import { Package, ShoppingCart, Store } from 'lucide-react'
import type { AdminApi, Order } from '../api/admin.ts'
import { t } from '../i18n.ts'
import type { SearchSource } from './PageSearch.tsx'

const most = 6

/** The records the search in the top bar looks through, each through the list the user may already read. The server cannot search orders, so the latest 100 are read once and looked through here (docs/PLANNED-FEATURES.md). */
export function searchSources(admin: AdminApi, may: { customers: boolean; orders: boolean; products: boolean }, open: { customer: (id: string) => void; order: (id: string, number: string) => void; product: (id: string, name: string) => void }): SearchSource[] {
  let latest: { at: number; orders: Promise<Order[]> } | null = null
  const orders = () => {
    if (!latest || Date.now() - latest.at > 60_000) {
      const reading = { at: Date.now(), orders: admin.latestOrders() }
      latest = reading
      reading.orders.catch(() => { if (latest === reading) latest = null })   // a failure is not kept
    }
    return latest.orders
  }
  return [
    ...(may.customers ? [{ id: 'customers', label: t('web.search.customers'), icon: Store, find: async (text: string) => (await admin.customers(undefined, false, text)).slice(0, most).map((c) => ({ id: c.id, title: c.name, note: c.code, open: () => open.customer(c.id) })) }] : []),
    ...(may.orders ? [{ id: 'orders', label: t('web.search.orders'), icon: ShoppingCart, find: async (text: string) => (await orders()).filter((o) => `${o.number} ${o.customerCode} ${o.customerName}`.toLocaleLowerCase().includes(text)).slice(0, most).map((o) => ({ id: o.id, title: `${o.number} · ${o.customerName}`, note: o.createdAt.slice(0, 10), open: () => open.order(o.id, o.number) })) }] : []),
    ...(may.products ? [{ id: 'products', label: t('web.search.products'), icon: Package, find: async (text: string) => (await admin.products(false, text)).slice(0, most).map((p) => ({ id: p.id, title: p.name, note: p.code, open: () => open.product(p.id, p.name) })) }] : []),
  ]
}
