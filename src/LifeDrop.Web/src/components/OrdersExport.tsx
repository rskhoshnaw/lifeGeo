import { useState } from 'react'
import { Download } from 'lucide-react'
import { ApiError, customerTypes, errorMessage, type AdminApi, type Customer, type Place, type Product, type UserSummary, type Warehouse } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { downloadText } from './download.ts'
import { FormModal } from './Modal.tsx'
import { useLoad } from './useLoad.ts'

const statuses = ['placed', 'preparing', 'ready', 'handed_over', 'picked_up', 'on_the_way', 'delivered', 'delivery_failed', 'cancelled']

// Plan step 5.105: the managers' Excel export of orders. Filters: dates, status, warehouse, city, visitor, driver, customer, customer type, product;
// one row per order or one row per product line. The file is a CSV with a byte order mark, which Excel opens with the right letters.
export function OrdersExport({ admin }: { admin: AdminApi }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="tool-button" onClick={() => setOpen(true)}><Download className="size-4" aria-hidden="true" />{t('web.export.open')}</button>
      {open && <FormModal title={t('web.export.open')} wide onClose={() => setOpen(false)}><ExportForm admin={admin} /></FormModal>}
    </>
  )
}

function ExportForm({ admin }: { admin: AdminApi }) {
  const [f, setF] = useState<Record<string, string>>({ layout: 'order' })
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<Customer[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const warehouses = useLoad<Warehouse[]>(() => admin.warehouses())
  const users = useLoad<UserSummary[]>(() => admin.users())
  const products = useLoad<Product[]>(() => admin.products(false))
  const cities = useLoad<Place[]>(() => admin.places(null))
  const set = (key: string, value: string) => setF({ ...f, [key]: value })

  async function findCustomers() {
    try {
      setFound(await admin.customers(undefined, false, search.trim()))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function download() {
    setError(null)
    setMessage(null)
    try {
      const csv = await admin.exportOrders(f)
      downloadText(`orders-${f.layout}.csv`, csv, 'text/csv;charset=utf-8')
      setMessage(t('web.export.done'))
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? t('web.export.tooMany') : errorMessage(e))
    }
  }

  const select = (key: string, label: string, options: { value: string; label: string }[]) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <select className="rounded border px-2 py-1" value={f[key] ?? ''} onChange={(e) => set(key, e.target.value)}>
        <option value="">{t('web.export.any')}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="space-y-3 rounded border p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          {t('web.export.from')}
          <input type="date" className="rounded border px-2 py-1" value={f.from ?? ''} onChange={(e) => set('from', e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t('web.export.to')}
          <input type="date" className="rounded border px-2 py-1" value={f.to ?? ''} onChange={(e) => set('to', e.target.value)} />
        </label>
        {select('status', t('web.orders.status'), statuses.map((s) => ({ value: s, label: t(`web.orders.status.${s}` as TextKey) })))}
        {select('warehouseId', t('web.orders.warehouse'), (warehouses.data ?? []).map((w) => ({ value: w.id, label: w.name })))}
        {select('cityId', t('web.export.city'), (cities.data ?? []).filter((p) => p.kind === 'city').map((p) => ({ value: p.id, label: p.name })))}
        {select('visitorId', t('web.export.visitor'), (users.data ?? []).map((u) => ({ value: u.id, label: u.email ?? u.id })))}
        {select('driverId', t('web.export.driver'), (users.data ?? []).filter((u) => u.roles.includes('Driver')).map((u) => ({ value: u.id, label: u.email ?? u.id })))}
        {select('customerType', t('web.export.customerType'), customerTypes.map((c) => ({ value: c, label: c })))}
        {select('productId', t('web.orders.product'), (products.data ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          {t('web.export.customerSearch')}
          <input className="rounded border px-2 py-1" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <button className="rounded border px-3 py-1 text-sm" onClick={() => void findCustomers()}>
          {t('web.action.search')}
        </button>
        {found.length > 0 && select('customerId', t('web.orders.customer'), found.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })))}
      </div>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend>{t('web.export.layout')}</legend>
        {(['order', 'line'] as const).map((l) => (
          <label key={l} className="flex items-center gap-2">
            <input type="radio" name="export-layout" checked={f.layout === l} onChange={() => set('layout', l)} />
            {t(`web.export.layout.${l}` as TextKey)}
          </label>
        ))}
      </fieldset>
      {message && <p role="status" className="text-sm text-green-700">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button className="tool-button bg-brand-700" onClick={() => void download()}>
        {t('web.export.download')}
      </button>
    </div>
  )
}
