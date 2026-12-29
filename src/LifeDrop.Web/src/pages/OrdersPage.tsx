import { ListFilter, Printer, Truck } from 'lucide-react'
import { Badge } from '../components/Badge.tsx'
import { CustomerPicker } from '../components/CustomerPicker.tsx'
import { OrderRelated } from '../components/OrderRelated.tsx'
import { PrintDialog } from '../components/DocumentSheet.tsx'
import { deliverySheet, invoiceSheet } from '../components/documentData.ts'
import { iraqTime } from '../components/when.ts'
import { AddButton, Facts, LoadMore, PageHead, Status } from '../components/PageHead.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Field } from '../components/Field.tsx'
import { ask, askReason } from '../components/ask.tsx'
import { LoadState, Skeleton } from '../components/states.tsx'
import { OrderStages } from '../components/OrderStages.tsx'
import { BulkBar, BulkResultNote, runEach, SelectAll, useSelection, type BulkResult } from '../components/selection.tsx'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { DeliveryIssues } from '../components/DeliveryIssues.tsx'
import { SavedViews } from '../components/SavedViews.tsx'
import { SignatureView } from '../components/SignatureView.tsx'
import { OrdersExport } from '../components/OrdersExport.tsx'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { AdminApi, can, errorMessage, iraqToday, Permissions, type Customer, type EffectivePrice, type Me, type Order, type OrderDraft, type OrderFilter, type Place, type Warehouse } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { WarehouseStock } from '../components/WarehouseStock.tsx'
import { StockMovements } from '../components/StockMovements.tsx'
import { ExpiringStock } from '../components/ExpiringStock.tsx'
import { ExpiryFlags } from '../components/ExpiryFlags.tsx'
import { StockShortages } from '../components/StockShortages.tsx'
import { CreditWarning, useCredit } from '../components/CustomerCredit.tsx'
import { FinalizeOrder } from '../components/FinalizeOrder.tsx'
import { unitLabel } from './productView.ts'

const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const discountText = (d: { kind: 'percent' | 'amount'; value: number }) => (d.kind === 'percent' ? `-${money(d.value)}%` : `-${money(d.value)}`)

const orderStatuses: Order['status'][] = ['placed', 'preparing', 'ready', 'handed_over', 'picked_up', 'on_the_way', 'delivered', 'delivery_failed', 'cancelled']
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const issues = 'issues'
interface OrderFilters { text: string; seller: string; driver: string; payment: string; from: string; to: string }
const noFilters: OrderFilters = { text: '', seller: '', driver: '', payment: '', from: '', to: '' }

type Paper = 'invoice' | 'delivery'
function PrintOrders({ admin, company, orders, paper, onClose }: { admin: AdminApi; company: string; orders: Order[]; paper: Paper; onClose: () => void }) {
  const load = useCallback(() => Promise.all(orders.map(async (o) => (paper === 'invoice' ? invoiceSheet : deliverySheet)(await admin.order(o.id)))), [admin, orders, paper])   // the list has no lines
  const name = t(paper === 'invoice' ? 'web.statement.kind.invoice' : 'web.soon.docDelivery')
  return <PrintDialog title={`${name} · ${orders.length === 1 ? orders[0]!.number : orders.length}`} admin={admin} company={company} load={load} onClose={onClose} />
}

function PaymentBadge({ order }: { order: Order }) {
  if (order.invoiceNumber == null || !order.paymentStatus) return <span className="text-slate-500">—</span>
  return <Badge tone={order.paymentStatus === 'paid' ? 'good' : order.paymentStatus === 'partial' ? 'warn' : 'bad'}>{t(`web.invoice.status.${order.paymentStatus}` as TextKey)}</Badge>
}

// Orders (plan step 2.2, design guide 4.5): the list, one order with its lines and cancel, and a new order. Prices always come from the server; the form shows what the server gives now, and the server
// sets the final price when the order is placed. Every filter and the counts of the tabs come from the server and are of all orders (step 5.168).
// `startNew` opens the form of a new order at once (Quick create); `openId` opens one order (the search of the top bar).
export function OrdersPage({ admin, me, company = '', startNew = false, openId = null }: { admin: AdminApi; me: Me; company?: string; startNew?: boolean; openId?: string | null }) {
  const [tab, setTab] = useState('')
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [filters, setFilters] = useState(noFilters)
  const [filtering, setFiltering] = useState(false)
  const status = tab === issues ? '' : tab
  const customerId = customer?.id
  const [q, setQ] = useState('')   // what was typed, asked a moment after the last key
  useEffect(() => { if (filters.text.trim() === q) return; const wait = setTimeout(() => { setQ(filters.text.trim()); setMore([]); setDone(false) }, 300); return () => clearTimeout(wait) }, [filters.text, q])
  const { seller, driver, payment, from, to } = filters
  const filter = useMemo((): OrderFilter => ({ customerId, q, sellerId: seller, driverId: driver, payment, from, to }), [customerId, q, seller, driver, payment, from, to])
  const first = useLoad(useCallback(() => admin.orders(undefined, { ...filter, status }), [admin, filter, status]))
  const counts = useLoad(useCallback(() => admin.orderCounts(filter), [admin, filter]))
  const [more, setMore] = useState<Order[]>([])
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(openId)
  const [placed, setPlaced] = useState<string | null>(null)
  const [creating, setCreating] = useState(startNew)
  const [printing, setPrinting] = useState<{ orders: Order[]; paper: Paper } | null>(null)
  const items = [...(first.data ?? []), ...more]
  const selection = useSelection(items.map((o) => o.id))
  const chosen = items.filter((o) => selection.has(o.id))
  const cancellable = chosen.filter((o) => mayCancel(o, me))
  const [bulk, setBulk] = useState<BulkResult | null>(null)
  const [busy, setBusy] = useState(false)
  const filtered = Object.values(filters).some(Boolean) || !!customer
  const set = (change: Partial<OrderFilters>) => { setFilters({ ...filters, ...change }); if (!('text' in change)) startOver() }
  const count = (id: string) => (!counts.data ? undefined : id === '' ? counts.data.total : counts.data.statuses.find((x) => x.status === id)?.count ?? 0)

  function startOver() {
    setMore([])
    setDone(false)
    setError(null)
  }
  async function loadMore() {
    setBusy(true)
    try {
      const page = await admin.orders(items[items.length - 1], { ...filter, status })
      setMore([...more, ...page])
      if (page.length < 50) setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    }
    setBusy(false)
  }

  const refresh = () => {
    startOver()
    first.reload()
    counts.reload()
  }
  function clearFilters() {
    setFilters(noFilters)
    startOver()
    setCustomer(null)
  }

  // One order after the other, with the same call and the same rule as the button in the order itself.
  async function cancelChosen() {
    const rows = cancellable
    const answer = await ask({
      title: t('web.bulk.cancelOrders', { count: rows.length }), text: rows.map((o) => o.number).join('، '), danger: true, confirm: t('web.bulk.cancelOrders', { count: rows.length }),
      fields: [{ label: t('web.ask.reason'), required: true, multiline: true, maxLength: 500 }],
    })
    if (!answer) return
    setBusy(true)
    setBulk(null)
    const result = await runEach(rows, (o) => o.number, (o) => admin.cancelOrder(o.id, answer[0]!))
    setBusy(false)
    setBulk({ done: result.done, problems: result.failed.map((f) => f.text) })
    selection.set(result.failed.map((f) => f.row.id))
    refresh()
  }

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.orders.title')}>
        <OrdersExport admin={admin} />
        {can(me, ...Permissions.createOrders) && <AddButton label={t('web.orders.new')} onClick={() => { setPlaced(null); setCreating(true) }} />}
      </PageHead>
      <Tabs name="orders" label={t('web.orders.status')} value={tab} onChange={(id) => { setTab(id); startOver() }} items={[
        { id: '', label: t('web.returns.all'), count: count('') }, ...orderStatuses.map((s) => ({ id: s, count: count(s), label: capital(t(`web.orders.status.${s}` as TextKey)) })), { id: issues, label: t('web.issues.title') },
      ]} />
      {placed && <p role="status" className="tile text-sm text-green-800">{placed}</p>}
      <BulkResultNote result={bulk} />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {tab === issues && <TabPanel name="orders" id={issues} active><DeliveryIssues admin={admin} /></TabPanel>}
      {tab !== issues && (
        <TabPanel name="orders" id={tab} active className="space-y-5">
          <div className="toolbar">
            <Field wide><input type="search" aria-label={t('web.orders.search')} value={filters.text} onChange={(e) => set({ text: e.target.value })} /></Field>
            <Field><select aria-label={t('web.orders.payment')} value={filters.payment} onChange={(e) => set({ payment: e.target.value })}>
              <option value="">{t('web.export.any')}</option>
              {(['paid', 'partial', 'unpaid'] as const).map((x) => <option key={x} value={x}>{t(`web.invoice.status.${x}`)}</option>)}
            </select></Field>
            <Field><input type="date" aria-label={t('web.export.from')} value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} /></Field>
            <Field><input type="date" aria-label={t('web.export.to')} value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} /></Field>
            <button type="button" className="tool-button" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}><ListFilter className="size-4" aria-hidden="true" />{t('web.orders.moreFilters')}</button>
            {(filtering || customer || seller || driver) && (
              <div className="flex basis-full flex-wrap items-end gap-x-4 gap-y-3">
                {can(me, ...Permissions.customers) && <CustomerPicker admin={admin} value={customer} onChange={(c) => { setCustomer(c); startOver() }} />}
                <Field><select aria-label={t('web.soon.seller')} value={filters.seller} onChange={(e) => set({ seller: e.target.value })}>
                  <option value="">{t('web.export.any')}</option>
                  {counts.data?.sellers.map((x) => <option key={x.id} value={x.id}>{x.email}</option>)}
                </select></Field>
                <Field><select aria-label={t('web.orders.driver')} value={filters.driver} onChange={(e) => set({ driver: e.target.value })}>
                  <option value="">{t('web.export.any')}</option>
                  {counts.data?.drivers.map((x) => <option key={x.id} value={x.id}>{x.email}</option>)}
                </select></Field>
              </div>
            )}
          </div>
          <SavedViews admin={admin} page="orders" value={Object.values(filters).some(Boolean) || tab ? { ...filters, tab } : null} onApply={({ tab: at, ...rest }: OrderFilters & { tab?: string }) => { setFilters({ ...noFilters, ...rest }); setTab(at && at !== issues ? at : ''); startOver() }} />
          <LoadState load={first} empty={t(filtered ? 'web.orders.noMatch' : 'web.orders.none')} action={filtered ? { label: t('web.state.clearFilters'), onClick: clearFilters } : undefined} />
          {items.length > 0 && (
            <div className="table-scroll"><table className="w-full text-start text-sm">
              <thead>
                <tr className="border-b">
                  <th className="tick-cell"><SelectAll ids={items.map((o) => o.id)} ticked={selection.ticked} onChange={selection.set} /></th>
                  <th className="py-2">{t('web.orders.number')}</th>
                  <th>{t('web.orders.customer')}</th>
                  <th>{t('web.orders.warehouse')}</th>
                  <th>{t('web.orders.total')}</th>
                  <th>{t('web.orders.payment')}</th>
                  <th>{t('web.orders.status')}</th>
                  <th>{t('web.orders.sellerAndDriver')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((o) => (
                  <tr key={o.id} className="border-b">
                    <td className="tick-cell"><input type="checkbox" aria-label={t('web.bulk.tick', { name: o.number })} checked={selection.has(o.id)} onChange={() => selection.toggle(o.id)} /></td>
                    <td className="py-2 whitespace-nowrap"><div className="font-semibold">{o.number}</div><div className="text-xs text-slate-600">{iraqTime().format(new Date(o.createdAt))}</div></td>
                    <td className="min-w-40"><div className="font-medium">{o.customerName}</div><div className="text-xs text-slate-600"><bdi>{o.customerCode}</bdi></div></td>
                    <td>{o.warehouseName}</td>
                    <td className="font-semibold whitespace-nowrap">{o.pricesHidden ? '—' : `${money(o.total)} ${o.currency}`}</td>
                    <td><PaymentBadge order={o} /></td>
                    <td><Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status></td>
                    <td><div>{o.createdByEmail ?? '—'}</div>{o.driverEmail && <div className="flex items-center gap-1 text-xs text-slate-600"><Truck className="size-3.5" aria-label={t('web.orders.driver')} />{o.driverEmail}</div>}</td>
                    <td className="space-x-2 text-end whitespace-nowrap">
                      <button className="tool-button" aria-label={t('web.orders.details', { number: o.number })} onClick={() => setOpen(o.id)}>{t('web.orders.view')}</button>
                      <button className="tool-button" aria-label={t('web.orders.printInvoice', { number: o.number })} title={t('web.orders.printInvoice', { number: o.number })} onClick={() => setPrinting({ orders: [o], paper: 'invoice' })}><Printer className="size-4" aria-hidden="true" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          {items.length > 0 && items.length % 50 === 0 && !done && <LoadMore count={items.length} busy={busy} onClick={() => void loadMore()} />}
        </TabPanel>
      )}
      <BulkBar count={chosen.length} onClear={selection.clear}>
        <button className="tool-button" onClick={() => setPrinting({ orders: chosen, paper: 'invoice' })}><Printer className="size-4" aria-hidden="true" />{t('web.orders.printInvoices', { count: chosen.length })}</button>
        <button className="tool-button" onClick={() => downloadCsv('orders.csv', [['number', 'customer_code', 'customer', 'warehouse', 'total', 'currency', 'status', 'date'], ...chosen.map((o) => [o.number, o.customerCode, o.customerName, o.warehouseName, o.total, o.currency, o.status, o.createdAt.slice(0, 10)])])}>{t('web.bulk.csv')}</button>
        {cancellable.length > 0 && <button className="tool-button text-red-700" disabled={busy} onClick={() => void cancelChosen()}>{t('web.bulk.cancelOrders', { count: cancellable.length })}</button>}
      </BulkBar>
      {open && (
        <FormModal title={t('web.orders.details', { number: items.find((o) => o.id === open)?.number ?? '' }).trim()} wide onClose={() => setOpen(null)}>
          <OrderDetails key={open} admin={admin} me={me} orderId={open} onChanged={refresh} onPrint={(order, paper) => setPrinting({ orders: [order], paper })} />
        </FormModal>
      )}
      {printing && <PrintOrders admin={admin} company={company} orders={printing.orders} paper={printing.paper} onClose={() => setPrinting(null)} />}
      {creating && (
        <FormModal title={t('web.orders.new')} wide onClose={() => setCreating(false)}>
          <NewOrderForm admin={admin} onPlaced={(message) => { setCreating(false); setPlaced(message); refresh() }} />
        </FormModal>
      )}
    </section>
  )
}

// Warehouse management has its own tab (owner request 2026-11-27: it was hidden at the bottom of the Orders tab): the list with staff and
// the add form, then the stock of every warehouse.
export function WarehousesPage({ admin, me }: { admin: AdminApi; me: Me }) {
  const manage = can(me, ...Permissions.manageWarehouses)
  const figures = can(me, ...Permissions.manageWarehouses, ...Permissions.reports)
  const [view, setView] = useState(manage ? 'list' : 'stock')
  // The stock keeps the counts typed but not saved yet, so it stays in the page once it was opened; the reports read fresh figures every time.
  const [stockOpened, setStockOpened] = useState(!manage)
  const show = (id: string) => {
    if (id === 'stock') setStockOpened(true)
    setView(id)
  }
  return (
    <section className="space-y-5 p-6">
      <PageHead title={t('web.orders.warehouses')} />
      {(manage || figures) && (
        <Tabs name="warehouses" label={t('web.orders.warehouses')} value={view} onChange={show} items={[
          ...(manage ? [{ id: 'list', label: t('web.orders.warehouses') }] : []),
          ...(figures ? [{ id: 'stock', label: t('web.stock.title') }, { id: 'movements', label: t('web.movements.title') }, { id: 'expiring', label: t('web.expiring.title') }] : []),
          ...(manage ? [{ id: 'shortages', label: t('web.shortages.title') }] : []),
        ]} />
      )}
      {manage && view === 'list' && <TabPanel name="warehouses" id="list" active><Warehouses admin={admin} /></TabPanel>}
      {figures && stockOpened && <TabPanel name="warehouses" id="stock" active={view === 'stock'}><WarehouseStock admin={admin} canEdit={manage} seesValue={can(me, ...Permissions.costs)} /></TabPanel>}
      {figures && view === 'movements' && <TabPanel name="warehouses" id="movements" active><StockMovements admin={admin} /></TabPanel>}
      {figures && view === 'expiring' && (
        <TabPanel name="warehouses" id="expiring" active className="space-y-5">
          <ExpiringStock admin={admin} />
          {manage && <ExpiryFlags admin={admin} />}
        </TabPanel>
      )}
      {manage && view === 'shortages' && <TabPanel name="warehouses" id="shortages" active><StockShortages admin={admin} /></TabPanel>}
    </section>
  )
}

// The creator cancels while it is only placed; a manager until it is handed to a driver.
const mayCancel = (o: Order, me: Me) => (o.status === 'placed' && o.createdBy === me.id) || (['placed', 'preparing', 'ready'].includes(o.status) && can(me, ...Permissions.cancelOrders))

function OrderDetails({ admin, me, orderId, onChanged, onPrint }: { admin: AdminApi; me: Me; orderId: string; onChanged: () => void; onPrint: (order: Order, paper: Paper) => void }) {
  const order = useLoad(useCallback(() => admin.order(orderId), [admin, orderId]))
  const action = useAction(() => {
    order.reload()
    onChanged()
  })
  const o = order.data
  const canCancel = !!o && mayCancel(o, me)

  async function cancel() {
    if (!o) return
    const reason = await askReason(t('web.orders.cancel'), t('web.orders.cancelPrompt', { number: o.number }))
    if (reason) void action.run(() => admin.cancelOrder(o.id, reason))
  }

  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      {(order.error ?? action.error) && <p role="alert" className="text-red-700">{order.error ?? action.error}</p>}
      {!o && !order.error && <Skeleton rows={4} />}
      {o && (
        <>
          <h3 className="font-semibold">{t('web.orders.details', { number: o.number })}</h3>
          <OrderStages order={o} />
          <Facts items={[
            [t('web.orders.customer'), `${o.customerCode} · ${o.customerName}`],
            [t('web.orders.warehouse'), o.warehouseName],
            [t('web.orders.status'), <Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status>],
            [t('web.orders.date'), o.createdAt.slice(0, 10)],
            [t('web.orders.driver'), o.driverEmail],
            [t('web.orders.receiver'), o.delivery?.receiverName && `${o.delivery.receiverName}${o.delivery.deliveryNote ? ` · ${o.delivery.deliveryNote}` : ''}`],
            [t('web.orders.note'), o.note],
          ]} />
          {o.status === 'cancelled' && <p className="text-red-700">{t('web.orders.cancelled', { reason: o.cancelReason ?? '' })}</p>}
          <div className="table-scroll"><table className="w-full text-start">
            <thead>
              <tr className="border-b">
                <th className="py-1">{t('web.orders.product')}</th>
                <th>{t('web.orders.quantity')}</th>
                <th>{t('web.finalize.bonus')}</th>
                <th>{t('web.orders.unitPrice')}</th>
                <th>{t('web.orders.discounts')}</th>
                <th>{t('web.orders.lineTotal')}</th>
                <th>{t('web.orders.prepared')}</th>
                <th>{t('web.orders.deliveredQuantity')}</th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((l) => (
                <tr key={l.lineNo} className="border-b">
                  <td className="py-1">
                    {l.photoKey && <img src={admin.productPhotoUrl(l.photoKey)} alt="" className="me-2 inline h-9 w-9 rounded border bg-slate-100 object-contain" />}
                    {l.productCode} · {l.productName}
                  </td>
                  <td>
                    {money(l.quantity)} {unitLabel(l.unit)}
                  </td>
                  <td className={l.bonusOverLimit ? 'font-semibold text-red-700' : ''} title={l.bonusOverLimit ? t('web.finalize.overLimit') : undefined}>{(l.bonus ?? 0) > 0 ? `+${money(l.bonus!)}` : ''}</td>
                  <td>{money(l.unitPrice)}</td>
                  <td>{l.discounts.map(discountText).join(' ')}</td>
                  <td>{money(l.lineTotal)}</td>
                  <td>{l.preparedQuantity == null ? '' : `${money(l.preparedQuantity)}${l.shortageReason ? ` (${l.shortageReason})` : ''}`}</td>
                  <td>{l.deliveredQuantity == null ? '' : `${money(l.deliveredQuantity)}${l.deliveryReason ? ` (${l.deliveryReason})` : ''}`}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="font-semibold">
            {t('web.orders.total')}: {money(o.total)} {o.currency}
            {(o.discountPercent ?? 0) > 0 && <span className="font-normal text-slate-600"> ({t('web.finalize.discountShown', { percent: o.discountPercent ?? 0, gross: money(o.grossTotal ?? o.total) })})</span>}
          </p>
          {o.invoiceNumber != null && o.paymentStatus && (
            <p className={o.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-red-700'}>
              {t(`web.invoice.status.${o.paymentStatus}` as TextKey)} · {t('web.invoice.paid')}: {money(o.paidAmount ?? 0)} · {t('web.invoice.balance')}: {money(o.balance ?? 0)} {o.currency}
            </p>
          )}
          {can(me, ...Permissions.finalizeOrders) && (o.status === 'placed' || o.status === 'preparing') && <OrderCredit admin={admin} customerId={o.customerId} currency={o.currency} />}
          {can(me, ...Permissions.finalizeOrders) && (o.status === 'placed' || o.status === 'preparing') && <FinalizeOrder key={`${o.id}-${o.finalizedAt ?? ''}`} admin={admin} order={o} onDone={() => { order.reload(); onChanged() }} />}
          <OrderRelated admin={admin} me={me} order={o} />
          {o.status === 'delivered' && <SignatureView admin={admin} orderId={o.id} />}
          {o.delivery?.failureReason && <p className="text-red-700">{t('web.orders.failure', { reason: o.delivery.failureReason })}</p>}
          {o.history && o.history.length > 0 && (
            <div>
              <p className="font-semibold">{t('web.orders.history')}</p>
              {o.history.map((h, i) => (
                <p key={i} className="text-slate-600">
                  {iraqTime().format(new Date(h.at))} · {t(`web.orders.status.${h.status}` as TextKey)} · {h.actorEmail ?? ''}{h.note ? ` · ${h.note}` : ''}{h.distanceMeters != null ? ` · ${t('web.orders.distance', { meters: h.distanceMeters })}` : ''}
                </p>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <button className="tool-button" onClick={() => onPrint(o, 'invoice')}><Printer className="size-4" aria-hidden="true" />{t('web.statement.kind.invoice')}</button>
            <button className="tool-button" onClick={() => onPrint(o, 'delivery')}><Printer className="size-4" aria-hidden="true" />{t('web.soon.docDelivery')}</button>
            {canCancel && <button className="tool-button ms-auto text-red-700" disabled={action.busy} onClick={() => void cancel()}>{t('web.orders.cancel')}</button>}
          </div>
        </>
      )}
    </div>
  )
}

/** Before an invoice is made: is the customer over the limit or late? The order itself is counted already. */
function OrderCredit({ admin, customerId, currency }: { admin: AdminApi; customerId: string; currency: string }) {
  return <CreditWarning credit={useCredit(admin, customerId).data} currency={currency} />
}

interface Line {
  productId: string
  quantity: string
}

// `fixedCustomer`: the order is for this customer only (opened from the customer's file).
export function NewOrderForm({ admin, onPlaced, fixedCustomer }: { admin: AdminApi; onPlaced: (message: string) => void; fixedCustomer?: { id: string; code: string; name: string } }) {
  const customers = useLoad(useCallback(() => admin.customers(), [admin]))
  const [customer, setCustomer] = useState(fixedCustomer?.id ?? '')
  // The warehouses of this customer (step 5.67): the one of his city is chosen already; the sales manager may choose another.
  const warehouses = useLoad(useCallback(() => admin.warehousesForOrder(customer || undefined), [admin, customer]))
  const [picked, setWarehouse] = useState('')
  // Step 5.101: the visitor first chooses WHERE the order goes (the warehouse of his city or a wholesaler) and then which one; the first choice only appears when both exist.
  const allTargets = warehouses.data ?? []
  const hasCompany = allTargets.some((w) => w.kind !== 'wholesaler')
  const hasWholesaler = allTargets.some((w) => w.kind === 'wholesaler')
  const [kindChoice, setKindChoice] = useState<'company' | 'wholesaler' | null>(null)
  const kind: 'company' | 'wholesaler' = kindChoice ?? (hasWholesaler && !hasCompany ? 'wholesaler' : 'company')
  const offered = allTargets.filter((w) => (w.kind === 'wholesaler') === (kind === 'wholesaler'))
  const warehouse = offered.some((w) => w.id === picked) ? picked : (offered.find((w) => w.isDefault)?.id ?? (offered.length === 1 ? offered[0]!.id : ''))
  const [lines, setLines] = useState<Line[]>([])
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  // One reference per order form: a retry of a lost answer returns the same order instead of making a second one.
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID())
  const prices = useLoad(useCallback(() => (customer ? admin.customerPrices(customer, iraqToday()) : Promise.resolve(null)), [admin, customer]))
  const suggestion = useLoad(useCallback(async () => { try { return customer ? await admin.suggestedOrder(customer) : null } catch { return null } }, [admin, customer]))   // step 5.89
  const credit = useCredit(admin, customer || undefined)
  const action = useAction()
  // Orders not sent yet, kept on the server for this user (step 5.173). A draft that is sent goes away.
  const drafts = useLoad(useCallback(() => admin.orderDrafts().catch(() => [] as OrderDraft[]), [admin]))
  const [draftId, setDraftId] = useState<string | null>(null)
  const keep = useAction(drafts.reload)
  const shownDrafts = (drafts.data ?? []).filter((d) => !fixedCustomer || d.customerId === fixedCustomer.id)
  const priceOf = (id: string): EffectivePrice | undefined => prices.data?.find((p) => p.productId === id)
  const approved = (customers.data ?? []).filter((c) => c.approvalStatus === 'approved')

  const rows = lines.map((l) => ({ line: l, price: priceOf(l.productId), amount: Number(l.quantity) }))
  const currencies = new Set(rows.map((r) => r.price?.currency))
  const mixed = currencies.size > 1
  const total = rows.reduce((sum, r) => sum + (r.price ? r.price.price * r.amount : 0), 0)
  const currency = rows[0]?.price?.currency ?? ''
  const ready = customer !== '' && warehouse !== '' && lines.length > 0 && !mixed && rows.every((r) => r.price && r.amount > 0)

  function addLine(e: FormEvent) {
    e.preventDefault()
    if (!productId || !(Number(quantity) > 0) || lines.some((l) => l.productId === productId)) return
    setLines([...lines, { productId, quantity }])
    setProductId('')
    setQuantity('')
  }

  // The products of his last order, or the ones he orders often, with the quantity of the latest time; what is already in the order or cannot be priced now is left out.
  function addSuggested(items: { productId: string; quantity: number }[]) {
    const fresh = items.filter((i) => priceOf(i.productId) && priceOf(i.productId)?.available !== false && !lines.some((l) => l.productId === i.productId))
    if (fresh.length > 0) setLines([...lines, ...fresh.map((i) => ({ productId: i.productId, quantity: String(i.quantity) }))])
  }

  async function saveDraft() {
    const id = draftId ?? crypto.randomUUID()
    if (await keep.run(async () => { await admin.saveOrderDraft(id, customer || null, { warehouseId: warehouse || null, note: note.trim() || null, lines: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })) }); return true })) setDraftId(id)
  }
  function openDraft(d: OrderDraft) {
    setDraftId(d.id)
    setCustomer(d.customerId ?? '')
    const target = allTargets.find((w) => w.id === d.body.warehouseId)
    if (target?.kind) setKindChoice(target.kind === 'wholesaler' ? 'wholesaler' : 'company')
    setWarehouse(d.body.warehouseId ?? '')
    setLines(d.body.lines.map((l) => ({ productId: l.productId, quantity: String(l.quantity) })))
    setNote(d.body.note ?? '')
  }
  async function dropDraft(d: OrderDraft) {
    await keep.run(() => admin.deleteOrderDraft(d.id))
    if (draftId === d.id) setDraftId(null)
  }

  async function place() {
    const created = await action.run(() =>
      admin.createOrder({
        customerId: customer, warehouseId: warehouse, clientRef, note: note.trim() || null,
        items: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
      }),
    )
    if (!created) return
    if (draftId) { void admin.deleteOrderDraft(draftId).then(drafts.reload, () => undefined); setDraftId(null) }
    const placedText = t('web.orders.placed', { number: created.number, total: `${money(created.total)} ${created.currency}` })
    onPlaced([placedText, created.stockWarnings?.length && t('web.orders.stockWarning', { products: created.stockWarnings.join(', ') }),
      created.creditWarnings?.includes('over_limit') && t('web.credit.placedOver'), created.creditWarnings?.includes('overdue') && t('web.credit.placedLate')].filter(Boolean).join(' '))
    setLines([])
    setNote('')
    setClientRef(crypto.randomUUID())
  }

  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{t('web.orders.new')}</h3>
      {(action.error ?? keep.error) && <p role="alert" className="text-red-700">{action.error ?? keep.error}</p>}
      {shownDrafts.length > 0 && (
        <div className="tile space-y-2">
          <div className="font-semibold">{t('web.drafts.title')}</div>
          <ul className="space-y-1">
            {shownDrafts.map((d) => {
              const name = d.customerName ?? t('web.drafts.noCustomer')
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-2">
                  <span className={`me-auto ${d.id === draftId ? 'font-semibold' : ''}`}><bdi>{name}</bdi> · {t('web.drafts.lines', { count: d.body.lines.length })} · <span className="text-xs text-slate-600">{iraqTime().format(new Date(d.updatedAt))}</span></span>
                  <button type="button" className="tool-button" aria-label={t('web.drafts.openOf', { name })} onClick={() => openDraft(d)}>{t('web.drafts.open')}</button>
                  <button type="button" className="tool-button" aria-label={t('web.drafts.deleteOf', { name })} disabled={keep.busy} onClick={() => void dropDraft(d)}>{t('web.drafts.delete')}</button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.orders.customer')} required className="rounded border px-2 py-1" disabled={!!fixedCustomer} value={customer} onChange={(e) => { setCustomer(e.target.value); setLines([]) }}>
          {!fixedCustomer && <option value="">{t('web.orders.chooseCustomer')}</option>}
          {(fixedCustomer ? [fixedCustomer] : approved).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.name}
            </option>
          ))}
        </select></Field>
        {allTargets.length > 0 && (
          <Field><select aria-label={t('web.orders.sendTo')} className="rounded border px-2 py-1" value={kind} onChange={(e) => { setKindChoice(e.target.value as 'company' | 'wholesaler'); setWarehouse('') }}>
            <option value="company">{t('web.orders.toWarehouse')}</option>
            <option value="wholesaler">{t('web.orders.toWholesaler')}</option>
          </select></Field>
        )}
        <Field><select aria-label={t(kind === 'wholesaler' ? 'web.orders.wholesaler' : 'web.orders.warehouse')} required className="rounded border px-2 py-1" value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
          <option value="">{t(kind === 'wholesaler' ? 'web.orders.chooseWholesaler' : 'web.orders.chooseWarehouse')}</option>
          {offered.map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} · {w.name}
            </option>
          ))}
        </select></Field>
        {customer && allTargets.length > 0 && offered.length === 0 && <span role="status" className="text-sm text-amber-700">{t('web.orders.noOfKind')}</span>}
      </div>
      {customer && (
        <form onSubmit={addLine} className="flex flex-wrap items-center gap-2">
          <Field><select aria-label={t('web.orders.product')} className="rounded border px-2 py-1" value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">{t('web.orders.chooseProduct')}</option>
            {(prices.data ?? []).filter((p) => p.available !== false).map((p) => (
              <option key={p.productId} value={p.productId}>
                {p.code} · {p.name} ({money(p.price)} {p.currency})
              </option>
            ))}
          </select></Field>
          <Field><input aria-label={t('web.orders.quantity')} type="number" min={1} step="any" className="w-28 rounded border px-2 py-1" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
          <button type="submit" className="rounded border px-3 py-1" disabled={!productId || !(Number(quantity) > 0)}>
            {t('web.orders.addLine')}
          </button>
        </form>
      )}
      {customer && ((suggestion.data?.lastOrder.length ?? 0) > 0 || (suggestion.data?.frequent.length ?? 0) > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {(suggestion.data?.lastOrder.length ?? 0) > 0 && (
            <button type="button" className="rounded border px-3 py-1" disabled={!prices.data} onClick={() => addSuggested(suggestion.data!.lastOrder)}>
              {t('web.orders.addLast')}
            </button>
          )}
          {(suggestion.data?.frequent.length ?? 0) > 0 && (
            <button type="button" className="rounded border px-3 py-1" disabled={!prices.data} onClick={() => addSuggested(suggestion.data!.frequent)}>
              {t('web.orders.addFrequent')}
            </button>
          )}
        </div>
      )}
      {prices.error && <p role="alert" className="text-red-700">{prices.error}</p>}
      {rows.length > 0 && (
        <>
          <p className="text-slate-600">{t('web.orders.estimate')}</p>
          <div className="table-scroll"><table className="w-full text-start">
            <tbody>
              {rows.map((r) => (
                <tr key={r.line.productId} className="border-b">
                  <td className="py-1">
                    {r.price?.code} · {r.price?.name}
                  </td>
                  <td>
                    {money(r.amount)} × {money(r.price?.price ?? 0)} {r.price?.currency}
                  </td>
                  <td>{r.price ? money(r.price.price * r.amount) : ''}</td>
                  <td className="text-end">
                    <button className="rounded border px-2 py-1" aria-label={t('web.orders.removeLine', { code: r.price?.code ?? '' })} onClick={() => setLines(lines.filter((l) => l.productId !== r.line.productId))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="font-semibold">
            {t('web.orders.total')}: {money(total)} {currency}
          </p>
          <CreditWarning credit={credit.data} currency={currency} more={total} />
          {mixed && <p role="alert" className="text-red-700">{t('web.orders.mixedCurrency')}</p>}
          <Field wide><input aria-label={t('web.orders.note')} maxLength={500} className="w-full rounded border px-2 py-1" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <button className="bg-brand-700 px-4 py-2 text-white" disabled={!ready || action.busy} onClick={() => void place()}>
            {t('web.orders.place')}
          </button>
          <button type="button" className="tool-button ms-2" disabled={keep.busy || rows.some((r) => !(r.amount > 0))} onClick={() => void saveDraft()}>{t(draftId ? 'web.drafts.update' : 'web.drafts.save')}</button>
        </>
      )}
    </div>
  )
}

// The list of the warehouses; a new one, the cities and the staff of one are pop-ups.
export function Warehouses({ admin }: { admin: AdminApi }) {
  const list = useLoad(useCallback(() => admin.warehouses(true), [admin]))
  const action = useAction(list.reload)
  const [creating, setCreating] = useState(false)
  // A wholesaler warehouse is a customer of type Wholesaler (step 5.59): the list of those customers.
  const [wholesalers, setWholesalers] = useState<Customer[]>([])
  useEffect(() => {
    admin.customers(undefined, false, '', { type: 'Wholesaler' }).then(setWholesalers, () => setWholesalers([]))
  }, [admin])
  const [staffFor, setStaffFor] = useState<Warehouse | null>(null)
  // The cities each company warehouse serves (step 5.67): an order for a customer of a city goes to that city's warehouse.
  const served = useLoad(useCallback(() => admin.cityWarehouses(), [admin]))
  const [citiesFor, setCitiesFor] = useState<Warehouse | null>(null)
  const citiesOf = (id: string) => (served.data ?? []).filter((c) => c.warehouseId === id).map((c) => c.cityName)
  const place = (w: Warehouse) => ({ cityId: w.cityId, address: w.address, phone: w.phone, customerId: w.customerId })

  const toggle = (w: Warehouse) => void action.run(() => admin.updateWarehouse(w.id, w.name, w.status === 'active' ? 'inactive' : 'active', place(w)))

  return (
    <div className="space-y-4 text-sm">
      <div className="flex justify-end"><AddButton label={t('web.orders.addWarehouse')} onClick={() => setCreating(true)} /></div>
      {(action.error ?? list.error) && <p role="alert" className="text-red-700">{action.error ?? list.error}</p>}
      {list.data && list.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr>
              <th>{t('web.orders.warehouseName')}</th>
              <th>{t('web.orders.warehouseCode')}</th>
              <th>{t('web.orders.kind')}</th>
              <th>{t('web.orders.warehouseCity')}</th>
              <th>{t('web.orders.cities')}</th>
              <th>{t('web.orders.intakePolicy.label')}</th>
              <th>{t('web.places.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data.map((w) => (
              <tr key={w.id}>
                <td>
                  <div>{w.name}</div>
                  {(w.address || w.phone) && <div className="text-xs font-normal text-slate-600">{w.address}{w.address && w.phone ? ' · ' : ''}{w.phone && <bdi dir="ltr">{w.phone}</bdi>}</div>}
                </td>
                <td>{w.code}</td>
                <td>
                  <div>{t(w.kind === 'wholesaler' ? 'web.orders.kind.wholesaler' : 'web.orders.kind.company')}</div>
                  {w.kind === 'wholesaler' && w.customerName && <div className="text-xs text-slate-600">{w.customerName}</div>}
                  {w.kind === 'wholesaler' && !w.customerId && (
                    <select aria-label={t('web.orders.linkCustomer', { name: w.name })} className="mt-1 max-w-48 rounded border px-2 py-1" value="" disabled={action.busy}
                      onChange={(e) => e.target.value && void action.run(() => admin.updateWarehouse(w.id, w.name, w.status, { ...place(w), customerId: e.target.value }))}>
                      <option value="">{t('web.orders.wholesalerCustomer')}</option>
                      {wholesalers.filter((c) => !(list.data ?? []).some((x) => x.customerId === c.id)).map((c) => (
                        <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                      ))}
                    </select>
                  )}
                </td>
                <td>{w.cityName ?? '—'}</td>
                <td className="max-w-56">{(w.kind !== 'wholesaler' && citiesOf(w.id).join('، ')) || '—'}</td>
                <td>
                  {w.kind === 'wholesaler' ? '—' : (
                    <select aria-label={`${t('web.orders.intakePolicy.label')}: ${w.name}`} title={t(`web.orders.intakePolicy.${w.intakePolicy ?? 'manager_approval'}`)} className="w-64 rounded border px-2 py-1" value={w.intakePolicy ?? 'manager_approval'} disabled={action.busy}
                      onChange={(e) => void action.run(() => admin.updateWarehouse(w.id, w.name, w.status, place(w), e.target.value as 'manager_approval' | 'require_batch'))}>
                      <option value="manager_approval">{t('web.orders.intakePolicy.manager_approval')}</option>
                      <option value="require_batch">{t('web.orders.intakePolicy.require_batch')}</option>
                    </select>
                  )}
                </td>
                <td><Status value={w.status}>{t(`web.places.status.${w.status}`)}</Status></td>
                <td className="space-x-2 text-end">
                  {w.kind !== 'wholesaler' && (
                    <button className="rounded border px-2 py-1" aria-label={t('web.orders.citiesOf', { name: w.name })} onClick={() => setCitiesFor(w)}>
                      {t('web.orders.cities')}
                    </button>
                  )}
                  <button className="rounded border px-2 py-1" aria-label={t('web.orders.staffOf', { name: w.name })} onClick={() => setStaffFor(w)}>
                    {t('web.orders.staff')}
                  </button>
                  <button className="rounded border px-2 py-1" disabled={action.busy} onClick={() => toggle(w)}>
                    {t(w.status === 'active' ? 'web.orders.deactivate' : 'web.orders.activate')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {creating && (
        <FormModal title={t('web.orders.addWarehouse')} wide onClose={() => setCreating(false)}>
          <NewWarehouseForm admin={admin} wholesalers={wholesalers} onCreated={() => { setCreating(false); list.reload() }} />
        </FormModal>
      )}
      {citiesFor && (
        <FormModal title={t('web.orders.citiesOf', { name: citiesFor.name })} wide onClose={() => setCitiesFor(null)}>
          <WarehouseCities admin={admin} warehouse={citiesFor} onSaved={() => { served.reload(); setCitiesFor(null) }} />
        </FormModal>
      )}
      {staffFor && (
        <FormModal title={t('web.orders.staffOf', { name: staffFor.name })} onClose={() => setStaffFor(null)}>
          <WarehouseStaff admin={admin} warehouse={staffFor} />
        </FormModal>
      )}
    </div>
  )
}

function NewWarehouseForm({ admin, wholesalers, onCreated }: { admin: AdminApi; wholesalers: Customer[]; onCreated: () => void }) {
  const action = useAction(onCreated)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'company' | 'wholesaler'>('company')
  const [cityId, setCityId] = useState('')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [customerId, setCustomerId] = useState('')
  // The cities for the form; the list stays empty when the user may not read places.
  const [cities, setCities] = useState<Place[]>([])
  useEffect(() => {
    admin.places(null).then(setCities, () => setCities([]))
  }, [admin])

  function add(e: FormEvent) {
    e.preventDefault()
    void action.run(() => admin.createWarehouse(code.trim(), name.trim(), kind, { cityId, address: address.trim(), phone: phone.trim(), customerId: kind === 'wholesaler' ? customerId : '' }))
  }

  return (
    <form onSubmit={add} className="grid gap-4 text-sm sm:grid-cols-2">
      {action.error && <p role="alert" className="text-red-700 sm:col-span-2">{action.error}</p>}
      <Field><input aria-label={t('web.orders.warehouseCode')} required maxLength={40} className="rounded border px-2 py-1" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      <Field><input aria-label={t('web.orders.warehouseName')} required maxLength={160} className="rounded border px-2 py-1" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field><select aria-label={t('web.orders.kind')} className="rounded border px-2 py-1" value={kind} onChange={(e) => setKind(e.target.value as 'company' | 'wholesaler')}>
        <option value="company">{t('web.orders.kind.company')}</option>
        <option value="wholesaler">{t('web.orders.kind.wholesaler')}</option>
      </select></Field>
      {kind === 'wholesaler' && (
        <Field><select aria-label={t('web.orders.wholesalerCustomer')} className="rounded border px-2 py-1" value={customerId} onChange={(e) => {
          const picked = wholesalers.find((c) => c.id === e.target.value)
          setCustomerId(e.target.value)
          if (picked && !name.trim()) setName(picked.name)
        }}>
          <option value="">{t('web.orders.wholesalerCustomer')}</option>
          {wholesalers.map((c) => (
            <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
          ))}
        </select></Field>
      )}
      <Field><select aria-label={t('web.orders.warehouseCity')} className="rounded border px-2 py-1" value={cityId} onChange={(e) => setCityId(e.target.value)}>
        <option value="">{t('web.orders.warehouseCity')}</option>
        {cities.map((c) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select></Field>
      <Field><input aria-label={t('web.orders.warehouseAddress')} maxLength={300} className="rounded border px-2 py-1" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
      <Field><input aria-label={t('web.orders.warehousePhone')} maxLength={40} className="rounded border px-2 py-1" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      <div className="text-end sm:col-span-2">
        <button type="submit" className="rounded bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !code.trim() || !name.trim()}>
          {t('web.orders.addWarehouse')}
        </button>
      </div>
    </form>
  )
}

// The cities one warehouse serves (plan step 5.67, owner decision 2026-11-27: every province has a warehouse and its cities order from it). A city has one warehouse: ticking a city that
// another warehouse serves moves it here, and the list says which warehouse has it now.
function WarehouseCities({ admin, warehouse, onSaved }: { admin: AdminApi; warehouse: Warehouse; onSaved: () => void }) {
  const cities = useLoad(useCallback(() => admin.places(null), [admin]))
  const served = useLoad(useCallback(() => admin.cityWarehouses(), [admin]))
  const action = useAction(() => {
    onSaved()
    served.reload()
  })
  const provinces = useLoad(useCallback(() => admin.provinces(), [admin]))
  const [chosen, setChosen] = useState<Set<string> | null>(null)
  const ofOthers = new Map((served.data ?? []).filter((c) => c.warehouseId !== warehouse.id).map((c) => [c.cityId, c.warehouseName]))
  const current = chosen ?? new Set((served.data ?? []).filter((c) => c.warehouseId === warehouse.id).map((c) => c.cityId))

  function toggle(id: string) {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChosen(next)
  }

  return (
    <div className="space-y-4 text-sm">
      <p className="text-slate-600">{t('web.orders.citiesHint')}</p>
      {(cities.error ?? served.error ?? action.error) && <p role="alert" className="text-red-700">{cities.error ?? served.error ?? action.error}</p>}
      {(provinces.data ?? []).length > 0 && (
          <Field><select aria-label={t('web.orders.tickProvince')} className="rounded border px-2 py-1" value="" onChange={(e) => {
            const wanted = (cities.data ?? []).filter((c) => c.provinceId === e.target.value).map((c) => c.id)
            if (wanted.length > 0) setChosen(new Set([...current, ...wanted]))
          }}>
            <option value="">—</option>
            {(provinces.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select></Field>
      )}
      <div className="tile grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {(cities.data ?? []).map((c) => (
          <label key={c.id} className="flex items-center gap-1">
            <input type="checkbox" checked={current.has(c.id)} onChange={() => toggle(c.id)} />
            {c.name}
            {ofOthers.has(c.id) && <em className="text-xs text-slate-600">({t('web.orders.cityNow', { warehouse: ofOthers.get(c.id)! })})</em>}
          </label>
        ))}
      </div>
      <button className="rounded bg-brand-700 px-4 py-2 text-white" disabled={action.busy || served.data === undefined} onClick={() => void action.run(() => admin.setWarehouseCities(warehouse.id, [...current]))}>
        {t('web.orders.saveCities')}
      </button>
    </div>
  )
}

// Who works in a warehouse: only users whose role is WarehouseManager can be added (the server checks it).
function WarehouseStaff({ admin, warehouse }: { admin: AdminApi; warehouse: Warehouse }) {
  const staff = useLoad(useCallback(() => admin.warehouseStaff(warehouse.id), [admin, warehouse.id]))
  const users = useLoad(useCallback(() => admin.users(), [admin]))
  const action = useAction(staff.reload)
  const [user, setUser] = useState('')
  const inside = new Set((staff.data ?? []).map((s) => s.userId))
  const candidates = (users.data ?? []).filter((u) => (warehouse.kind === 'wholesaler' ? u.roles.includes('WholesalerOfficer') : u.roles.includes('WarehouseManager') || u.roles.includes('Driver')) && !inside.has(u.id))

  return (
    <div className="space-y-4 text-sm">
      {(action.error ?? staff.error) && <p role="alert" className="text-red-700">{action.error ?? staff.error}</p>}
      {staff.data?.length === 0 && <p className="text-slate-600">{t('web.orders.noStaff')}</p>}
      {staff.data?.map((s) => (
        <div key={s.userId} className="tile flex items-center gap-3">
          <span className="flex-1">{s.email ?? s.userId}</span>
          <button className="rounded border px-2 py-1" aria-label={t('web.orders.removeStaff', { name: s.email ?? s.userId })} disabled={action.busy} onClick={() => void action.run(() => admin.removeWarehouseStaff(warehouse.id, s.userId))}>
            ×
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Field><select aria-label={t('web.orders.chooseStaff')} className="rounded border px-2 py-1" value={user} onChange={(e) => setUser(e.target.value)}>
          <option value="">{t('web.orders.chooseStaff')}</option>
          {candidates.map((u) => (
            <option key={u.id} value={u.id}>
              {u.email ?? u.id}{u.roles.includes('Driver') && !u.roles.includes('WarehouseManager') ? ` (${t('web.orders.driverRole')})` : ''}
            </option>
          ))}
        </select></Field>
        <button className="rounded border px-3 py-1" disabled={action.busy || !user} onClick={() => void action.run(async () => { await admin.addWarehouseStaff(warehouse.id, user); setUser('') })}>
          {t('web.orders.addStaff')}
        </button>
      </div>
    </div>
  )
}
