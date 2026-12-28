import { PageHead } from '../components/PageHead.tsx'
import { LoadState } from '../components/states.tsx'
import { Field } from '../components/Field.tsx'
import { useCallback, useState } from 'react'
import { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { downloadText } from '../components/download.ts'
import { ordersCsv, ordersText, productsCsv, productsText, whatsappLink } from '../components/wholesalerSheet.ts'
import { unitLabel } from './productView.ts'

const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

// Orders of the wholesalers (plan step 5.6) for the wholesaler officer: choose the wholesaler, press "dispatched" when the order is sent, print the
// list or save it as a PDF (the browser print dialog). No preparation and no driver. The server allows only the officer's own wholesalers.
export function WholesalerPage({ admin }: { admin: AdminApi }) {
  const [warehouseId, setWarehouseId] = useState('')
  const [sent, setSent] = useState(false)
  const [view, setView] = useState<'orders' | 'products'>('orders')
  const wholesalers = useLoad(useCallback(() => admin.wholesalers(), [admin]))
  const orders = useLoad(useCallback(() => admin.wholesalerOrders(warehouseId, sent ? 'dispatched' : ''), [admin, warehouseId, sent]))
  const products = useLoad(useCallback(() => (view === 'products' ? admin.wholesalerProducts() : Promise.resolve([])), [admin, view]))
  const chosen = (wholesalers.data ?? []).find((w) => w.id === warehouseId)
  const list = view === 'products' ? (products.data ?? []) : (orders.data ?? [])
  const text = view === 'products' ? productsText(t('web.wholesaler.messageProducts', { name: chosen?.name ?? '' }), products.data ?? []) : ordersText(t('web.wholesaler.messageOrders', { name: chosen?.name ?? '' }), orders.data ?? [])
  const whatsapp = chosen && list.length ? whatsappLink(chosen.phone, text, t(view === 'products' ? 'web.wholesaler.messageProducts' : 'web.wholesaler.messageOrders', { name: chosen.name }), t('web.wholesaler.fileAttached')) : null
  const action = useAction(() => {
    orders.reload()
    wholesalers.reload()
  })

  return (
    <section className="space-y-6 p-6">
      <div className="print:hidden"><PageHead title={t('web.wholesaler.title')} /></div>
      <div className="toolbar print:hidden">
        <Field><select aria-label={t('web.wholesaler.choose')} className="rounded border px-2 py-1 text-sm" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
          <option value="">{t('web.wholesaler.all')}</option>
          {(wholesalers.data ?? []).map((w) => (
            <option key={w.id} value={w.id}>
              {w.name} ({w.openOrders})
            </option>
          ))}
        </select></Field>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={sent} onChange={(e) => setSent(e.target.checked)} />
          {t('web.wholesaler.showSent')}
        </label>
        <button className="tool-button" aria-pressed={view === 'products'} onClick={() => setView(view === 'products' ? 'orders' : 'products')}>
          {view === 'products' ? t('web.wholesaler.showOrders') : t('web.wholesaler.productList')}
        </button>
        <button className="tool-button" disabled={!list.length} onClick={() => window.print()}>
          {t('web.wholesaler.print')}
        </button>
        <button className="tool-button" disabled={!list.length} onClick={() => downloadText(view === 'products' ? 'medicines.csv' : 'orders.csv', view === 'products' ? productsCsv(products.data ?? []) : ordersCsv(orders.data ?? []), 'text/csv;charset=utf-8')}>
          {t('web.wholesaler.excel')}
        </button>
        {whatsapp ? (
          <a className="tool-button" href={whatsapp.href} target="_blank" rel="noreferrer" onClick={() => { if (whatsapp.short) downloadText(view === 'products' ? 'medicines.csv' : 'orders.csv', view === 'products' ? productsCsv(products.data ?? []) : ordersCsv(orders.data ?? []), 'text/csv;charset=utf-8') }}>
            {t('web.wholesaler.whatsapp')}
          </a>
        ) : (
          <span className="text-xs text-slate-500">{chosen ? t('web.wholesaler.noPhone') : t('web.wholesaler.chooseForWhatsapp')}</span>
        )}
      </div>
      {(wholesalers.error ?? action.error) && <p role="alert" className="text-sm text-red-700">{wholesalers.error ?? action.error}</p>}
      {view === 'products' ? <LoadState load={products} empty={t('web.catalog.noResults')} /> : <LoadState load={orders} empty={t('web.wholesaler.none')} action={warehouseId ? { label: t('web.state.clearFilters'), onClick: () => setWarehouseId('') } : undefined} />}
      {view === 'products' && products.data && products.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <caption className="pb-2 text-start font-semibold">{t('web.wholesaler.productsTitle', { name: chosen?.name ?? '' })}</caption>
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.wholesaler.code')}</th>
              <th>{t('web.orders.product')}</th>
              <th>{t('web.wholesaler.unit')}</th>
              <th>{t('web.wholesaler.manufacturer')}</th>
            </tr>
          </thead>
          <tbody>
            {products.data.map((p) => (
              <tr key={p.code} className="border-b">
                <td className="py-1">{p.code}</td>
                <td>{p.name}{p.scientificName ? <span className="text-slate-500"> · {p.scientificName}</span> : null}</td>
                <td>{unitLabel(p.unit)}</td>
                <td>{p.manufacturer ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {view === 'orders' && orders.data && orders.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.orders.customer')}</th>
              <th>{t('web.wholesaler.address')}</th>
              <th>{t('web.orders.product')}</th>
              <th>{t('web.orders.quantity')}</th>
              <th>{t('web.orders.date')}</th>
              <th className="print:hidden">{t('web.wholesaler.price')}</th>
              <th>{t('web.wholesaler.phone')}</th>
              <th className="print:hidden" />
            </tr>
          </thead>
          <tbody>
            {orders.data.map((o) => (
              <tr key={o.id} className="border-b align-top">
                <td className="py-2">
                  {o.customerName}
                  <br />
                  <span className="text-slate-500">{o.wholesalerName} · {o.number}</span>
                </td>
                <td>{[o.place, o.address].filter(Boolean).join(' · ')}</td>
                <td>
                  {o.lines.map((l) => (
                    <div key={l.productCode}>{l.productName}</div>
                  ))}
                </td>
                <td>
                  {o.lines.map((l) => (
                    <div key={l.productCode}>
                      {money(l.quantity)} {unitLabel(l.unit)}
                    </div>
                  ))}
                </td>
                <td>{o.createdAt.slice(0, 10)}</td>
                <td className="print:hidden">
                  {money(o.total)} {o.currency}
                </td>
                <td>{[o.phone, o.phone2].filter(Boolean).join(' / ')}</td>
                <td className="text-end print:hidden">
                  {o.status === 'placed' && (
                    <button className="tool-button bg-brand-700" disabled={action.busy} aria-label={t('web.wholesaler.dispatchOf', { number: o.number })} onClick={() => void action.run(() => admin.dispatchOrder(o.id))}>
                      {t('web.wholesaler.dispatch')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  )
}
