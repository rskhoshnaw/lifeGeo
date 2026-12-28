import { iraqTime } from '../components/when.ts'
import type { PageStart } from '../components/pageStart.ts'
import { AddButton, Facts, PageHead, Status } from '../components/PageHead.tsx'
import { askReason } from '../components/ask.tsx'
import { Download } from 'lucide-react'
import { BulkBar, BulkResult, each, Tick, TickAll, useTicks } from '../components/Bulk.tsx'
import { OrderSteps } from '../components/OrderSteps.tsx'
import { csvText } from '../components/reportCsv.ts'
import { downloadText } from '../components/download.ts'
import { ListState, Loaded } from '../components/States.tsx'
import { Views, type View } from '../components/Tabs.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Field } from '../components/Field.tsx'
import { DeliveryIssues } from '../components/DeliveryIssues.tsx'
import { OrdersExport } from '../components/OrdersExport.tsx'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AdminApi, can, errorMessage, iraqToday, Permissions, type Customer, type EffectivePrice, type Me, type Order, type Place, type Warehouse } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { WarehouseStock } from '../components/WarehouseStock.tsx'
import { StockMovements } from '../components/StockMovements.tsx'
import { ExpiringStock } from '../components/ExpiringStock.tsx'
import { ExpiryFlags } from '../components/ExpiryFlags.tsx'
import { StockShortages } from '../components/StockShortages.tsx'
import { FinalizeOrder } from '../components/FinalizeOrder.tsx'
import { unitLabel } from './productView.ts'

const time = iraqTime()
const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const discountText = (d: { kind: 'percent' | 'amount'; value: number }) => (d.kind === 'percent' ? `-${money(d.value)}%` : `-${money(d.value)}`)

// The creator cancels while it is only placed; a manager until it is handed to a driver.
const mayCancel = (o: Order, me: Me) => (o.status === 'placed' && o.createdBy === me.id) || (['placed', 'preparing', 'ready'].includes(o.status) && can(me, ...Permissions.cancelOrders))

// Orders (plan step 2.2): the list, one order with its lines and cancel, a new order, and the warehouses. Prices always come from the
// server; the form shows what the server gives now, and the server sets the final price when the order is placed.
export function OrdersPage({ admin, me, start }: { admin: AdminApi; me: Me; start?: PageStart }) {
  const first = useLoad(useCallback(() => admin.orders(), [admin]))
  const [more, setMore] = useState<Order[]>([])
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<{ id: string; number: string } | null>(start?.open ? { id: start.open.id, number: start.open.label } : null)
  const [placed, setPlaced] = useState<string | null>(null)
  const [creating, setCreating] = useState(start?.create ?? false)
  const items = [...(first.data ?? []), ...more]
  const ticks = useTicks(items)
  const [bulk, setBulk] = useState<{ done: number; failed: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  // Only orders this user could also cancel one by one.
  const cancellable = ticks.chosen.filter((o) => mayCancel(o, me))

  async function cancelChosen() {
    const reason = await askReason(t('web.bulk.cancelPrompt', { count: cancellable.length }))
    if (!reason) return
    setBusy(true)
    const result = await each(cancellable, (o) => o.number, (o) => admin.cancelOrder(o.id, reason), errorMessage)
    setBusy(false)
    setBulk(result)
    ticks.clear()
    refresh()
  }
  const chosenCsv = () => downloadText('orders-selected.csv', csvText(['number', 'customer code', 'customer', 'warehouse', 'total', 'currency', 'status', 'date'], ticks.chosen.map((o) => [o.number, o.customerCode, o.customerName, o.warehouseName, o.pricesHidden ? null : o.total, o.currency, o.status, o.createdAt.slice(0, 10)])), 'text/csv;charset=utf-8')

  async function loadMore() {
    try {
      const page = await admin.orders(items[items.length - 1])
      setMore([...more, ...page])
      if (page.length < 50) setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  const refresh = () => {
    setMore([])
    setDone(false)
    first.reload()
  }

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.orders.title')}>
        {can(me, ...Permissions.createOrders) && <AddButton label={t('web.orders.new')} onClick={() => { setPlaced(null); setCreating(true) }} />}
      </PageHead>
      {placed && <p role="status" className="tile text-sm text-green-800">{placed}</p>}
      {bulk && <BulkResult result={bulk} />}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <ListState load={first} none={t('web.orders.none')} />
      {first.data && first.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <TickAll ticks={ticks} />
              <th className="py-2">{t('web.orders.number')}</th>
              <th>{t('web.orders.customer')}</th>
              <th>{t('web.orders.warehouse')}</th>
              <th>{t('web.orders.total')}</th>
              <th>{t('web.orders.status')}</th>
              <th>{t('web.orders.date')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((o) => (
              <tr key={o.id} className="border-b">
                <Tick ticks={ticks} id={o.id} name={o.number} />
                <td className="whitespace-nowrap py-2">{o.number}</td>
                <td>
                  {o.customerCode} · {o.customerName}
                </td>
                <td>{o.warehouseName}</td>
                <td>
                  {money(o.total)} {o.currency}
                </td>
                <td><Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status></td>
                <td className="whitespace-nowrap">{o.createdAt.slice(0, 10)}</td>
                <td className="text-end">
                  <button className="rounded border px-2 py-1" aria-label={t('web.orders.details', { number: o.number })} onClick={() => setOpen(o)}>
                    {t('web.orders.view')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {first.data && first.data.length === 50 && !done && (
        <button className="rounded border px-3 py-1 text-sm" onClick={() => void loadMore()}>
          {t('web.action.loadMore')}
        </button>
      )}
      {open && (
        <FormModal title={t('web.orders.details', { number: open.number })} wide onClose={() => setOpen(null)}>
          <OrderDetails key={open.id} admin={admin} me={me} orderId={open.id} onChanged={refresh} />
        </FormModal>
      )}
      <BulkBar ticks={ticks}>
        <button className="tool-button" onClick={chosenCsv}><Download className="size-4" aria-hidden="true" />{t('web.bulk.csv')}</button>
        {cancellable.length > 0 && <button className="tool-button text-red-700" disabled={busy} onClick={() => void cancelChosen()}>{t('web.bulk.cancelOrders', { count: cancellable.length })}</button>}
      </BulkBar>
      <OrdersExport admin={admin} />
      <DeliveryIssues admin={admin} />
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
  const views: View[] = [
    ...(manage ? [{ id: 'list', label: t('web.warehouses.list'), content: () => <Warehouses admin={admin} /> }] : []),
    { id: 'stock', label: t('web.warehouses.tabStock'), content: () => <WarehouseStock admin={admin} canEdit={manage} /> },
    ...(manage ? [{ id: 'shortages', label: t('web.warehouses.tabShortages'), content: () => <StockShortages admin={admin} /> }] : []),
    { id: 'movements', label: t('web.warehouses.tabMovements'), content: () => <StockMovements admin={admin} /> },
    { id: 'expiring', label: t('web.warehouses.tabExpiring'), content: () => <ExpiringStock admin={admin} /> },
    ...(manage ? [{ id: 'tracking', label: t('web.warehouses.tabTracking'), content: () => <ExpiryFlags admin={admin} /> }] : []),
  ]
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.orders.warehouses')} />
      <Views name="warehouses" label={t('web.orders.warehouses')} items={views} />
    </section>
  )
}

function OrderDetails({ admin, me, orderId, onChanged }: { admin: AdminApi; me: Me; orderId: string; onChanged: () => void }) {
  const order = useLoad(useCallback(() => admin.order(orderId), [admin, orderId]))
  const action = useAction(() => {
    order.reload()
    onChanged()
  })
  const o = order.data
  const canCancel = o !== undefined && o !== null && mayCancel(o, me)

  async function cancel() {
    if (!o) return
    const reason = await askReason(t('web.orders.cancelPrompt', { number: o.number }))
    if (reason) void action.run(() => admin.cancelOrder(o.id, reason))
  }

  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      {(order.error ?? action.error) && <p role="alert" className="text-red-700">{order.error ?? action.error}</p>}
      {o && (
        <>
          <h3 className="font-semibold">{t('web.orders.details', { number: o.number })}</h3>
          <OrderSteps order={o} />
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
          {can(me, ...Permissions.finalizeOrders) && (o.status === 'placed' || o.status === 'preparing') && <FinalizeOrder key={`${o.id}-${o.finalizedAt ?? ''}`} admin={admin} order={o} onDone={() => { order.reload(); onChanged() }} />}
          {o.delivery?.failureReason && <p className="text-red-700">{t('web.orders.failure', { reason: o.delivery.failureReason })}</p>}
          {o.history && o.history.length > 0 && (
            <div>
              <p className="font-semibold">{t('web.orders.history')}</p>
              {o.history.map((h, i) => (
                <p key={i} className="text-slate-600">
                  {time.format(new Date(h.at))} · {t(`web.orders.status.${h.status}` as TextKey)} · {h.actorEmail ?? ''}{h.note ? ` · ${h.note}` : ''}{h.distanceMeters != null ? ` · ${t('web.orders.distance', { meters: h.distanceMeters })}` : ''}
                </p>
              ))}
            </div>
          )}
          {canCancel && (
            <button className="rounded border px-3 py-1 text-red-700" disabled={action.busy} onClick={cancel}>
              {t('web.orders.cancel')}
            </button>
          )}
        </>
      )}
    </div>
  )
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
  const action = useAction()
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

  async function place() {
    const created = await action.run(() =>
      admin.createOrder({
        customerId: customer, warehouseId: warehouse, clientRef, note: note.trim() || null,
        items: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
      }),
    )
    if (!created) return
    const placedText = t('web.orders.placed', { number: created.number, total: `${money(created.total)} ${created.currency}` })
    onPlaced(created.stockWarnings?.length ? `${placedText} ${t('web.orders.stockWarning', { products: created.stockWarnings.join(', ') })}` : placedText)
    setLines([])
    setNote('')
    setClientRef(crypto.randomUUID())
  }

  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{t('web.orders.new')}</h3>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.orders.customer')} className="rounded border px-2 py-1" disabled={!!fixedCustomer} value={customer} onChange={(e) => { setCustomer(e.target.value); setLines([]) }}>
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
        <Field><select aria-label={t(kind === 'wholesaler' ? 'web.orders.wholesaler' : 'web.orders.warehouse')} className="rounded border px-2 py-1" value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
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
          {mixed && <p role="alert" className="text-red-700">{t('web.orders.mixedCurrency')}</p>}
          <Field wide><input aria-label={t('web.orders.note')} maxLength={500} className="w-full rounded border px-2 py-1" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <button className="bg-brand-700 px-4 py-2 text-white" disabled={!ready || action.busy} onClick={() => void place()}>
            {t('web.orders.place')}
          </button>
        </>
      )}
    </div>
  )
}

export function Warehouses({ admin }: { admin: AdminApi }) {
  const list = useLoad(useCallback(() => admin.warehouses(true), [admin]))
  const action = useAction(list.reload)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'company' | 'wholesaler'>('company')
  const [cityId, setCityId] = useState('')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  // A wholesaler warehouse is a customer of type Wholesaler (step 5.59): the list of those customers, and the chosen one.
  const [wholesalers, setWholesalers] = useState<Customer[]>([])
  const [customerId, setCustomerId] = useState('')
  useEffect(() => {
    admin.customers(undefined, false, '', { type: 'Wholesaler' }).then(setWholesalers, () => setWholesalers([]))
  }, [admin])
  // The cities for the warehouse form; the list stays empty when the user may not read places.
  const [cities, setCities] = useState<Place[]>([])
  useEffect(() => {
    admin.places(null).then(setCities, () => setCities([]))
  }, [admin])
  const [staffFor, setStaffFor] = useState<Warehouse | null>(null)
  // The cities each company warehouse serves (step 5.67): an order for a customer of a city goes to that city's warehouse.
  const served = useLoad(useCallback(() => admin.cityWarehouses(), [admin]))
  const [citiesFor, setCitiesFor] = useState<Warehouse | null>(null)
  const citiesOf = (id: string) => (served.data ?? []).filter((c) => c.warehouseId === id).map((c) => c.cityName)

  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState<string | null>(null)

  async function add(e: FormEvent) {
    e.preventDefault()
    const done = await action.run(async () => (await admin.createWarehouse(code.trim(), name.trim(), kind, { cityId, address: address.trim(), phone: phone.trim(), customerId: kind === 'wholesaler' ? customerId : '' }), true))
    if (!done) return
    setAdded(name.trim())
    setAdding(false)
    setCustomerId('')
    setCode('')
    setName('')
    setAddress('')
    setPhone('')
  }

  const toggle = (w: Warehouse) => void action.run(() => admin.updateWarehouse(w.id, w.name, w.status === 'active' ? 'inactive' : 'active', { cityId: w.cityId, address: w.address, phone: w.phone, customerId: w.customerId }))

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {added ? <p role="status" className="tile text-green-800">{t('web.warehouses.added', { name: added })}</p> : <span />}
        <AddButton label={t('web.orders.addWarehouse')} onClick={() => { setAdded(null); setAdding(true) }} />
      </div>
      {!adding && action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <Loaded load={list} none={t('web.reports.none')}>{(all) => (
        <div className="table-scroll"><table className="w-full">
          <thead>
            <tr>
              <th>{t('web.orders.warehouse')}</th>
              <th>{t('web.orders.kind')}</th>
              <th>{t('web.orders.warehouseCity')}</th>
              <th>{t('web.warehouses.servedHead')}</th>
              <th>{t('web.orders.intakePolicy.label')}</th>
              <th>{t('web.orders.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {all.map((w) => {
              const wholesaler = w.kind === 'wholesaler'
              return (
                <tr key={w.id}>
                  <td>{w.name}<span className="block text-xs font-normal text-slate-500">{[w.code, w.phone, w.address].filter(Boolean).join(' · ')}</span></td>
                  <td>
                    {t(wholesaler ? 'web.orders.kind.wholesaler' : 'web.orders.kind.company')}
                    {wholesaler && w.customerName && <span className="block text-xs text-slate-500">{w.customerName}</span>}
                    {wholesaler && !w.customerId && (
                      <select aria-label={t('web.orders.linkCustomer', { name: w.name })} className="mt-1 block" value="" disabled={action.busy}
                        onChange={(e) => e.target.value && void action.run(() => admin.updateWarehouse(w.id, w.name, w.status, { cityId: w.cityId, address: w.address, phone: w.phone, customerId: e.target.value }))}>
                        <option value="">{t('web.orders.wholesalerCustomer')}</option>
                        {wholesalers.filter((c) => !all.some((x) => x.customerId === c.id)).map((c) => (
                          <option key={c.id} value={c.id}>{c.code} · {c.name}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>{w.cityName ?? '—'}</td>
                  <td>{citiesOf(w.id).join('، ') || '—'}</td>
                  <td>
                    {wholesaler ? '—' : (
                      <select aria-label={`${t('web.orders.intakePolicy.label')}: ${w.name}`} value={w.intakePolicy ?? 'manager_approval'} disabled={action.busy}
                        onChange={(e) => void action.run(() => admin.updateWarehouse(w.id, w.name, w.status, { cityId: w.cityId, address: w.address, phone: w.phone, customerId: w.customerId }, e.target.value as 'manager_approval' | 'require_batch'))}>
                        <option value="manager_approval">{t('web.orders.intakePolicy.manager_approval')}</option>
                        <option value="require_batch">{t('web.orders.intakePolicy.require_batch')}</option>
                      </select>
                    )}
                  </td>
                  <td><Status value={w.status}>{t(w.status === 'active' ? 'web.places.status.active' : 'web.places.status.inactive')}</Status></td>
                  <td>
                    <div className="flex justify-end gap-2">
                      {!wholesaler && <button className="border px-2 py-1" aria-label={t('web.orders.citiesOf', { name: w.name })} onClick={() => setCitiesFor(w)}>{t('web.orders.cities')}</button>}
                      <button className="border px-2 py-1" aria-label={t('web.orders.staffOf', { name: w.name })} onClick={() => setStaffFor(w)}>{t('web.orders.staff')}</button>
                      <button className="border px-2 py-1" disabled={action.busy} onClick={() => toggle(w)}>{t(w.status === 'active' ? 'web.orders.deactivate' : 'web.orders.activate')}</button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}</Loaded>
      {citiesFor && <FormModal title={t('web.orders.citiesOf', { name: citiesFor.name })} wide onClose={() => setCitiesFor(null)}><WarehouseCities key={citiesFor.id} admin={admin} warehouse={citiesFor} onSaved={() => { served.reload(); setCitiesFor(null) }} /></FormModal>}
      {staffFor && <FormModal title={t('web.orders.staffOf', { name: staffFor.name })} onClose={() => setStaffFor(null)}><WarehouseStaff key={staffFor.id} admin={admin} warehouse={staffFor} /></FormModal>}
      {adding && (
        <FormModal title={t('web.orders.addWarehouse')} wide onClose={() => setAdding(false)}>
          <form onSubmit={(e) => void add(e)} className="grid gap-4 sm:grid-cols-2">
            {action.error && <p role="alert" className="text-red-700 sm:col-span-2">{action.error}</p>}
            <Field><select aria-label={t('web.orders.kind')} value={kind} onChange={(e) => setKind(e.target.value as 'company' | 'wholesaler')}>
              <option value="company">{t('web.orders.kind.company')}</option>
              <option value="wholesaler">{t('web.orders.kind.wholesaler')}</option>
            </select></Field>
            {kind === 'wholesaler' && (
              <Field><select aria-label={t('web.orders.wholesalerCustomer')} value={customerId} onChange={(e) => {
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
            <Field><input aria-label={t('web.orders.warehouseCode')} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <Field><input aria-label={t('web.orders.warehouseName')} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field><select aria-label={t('web.orders.warehouseCity')} value={cityId} onChange={(e) => setCityId(e.target.value)}>
              <option value="">{t('web.orders.warehouseCity')}</option>
              {cities.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select></Field>
            <Field><input aria-label={t('web.orders.warehousePhone')} maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
            <Field wide><input aria-label={t('web.orders.warehouseAddress')} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
            <div className="text-end sm:col-span-2">
              <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !code.trim() || !name.trim()}>{t('web.places.save')}</button>
            </div>
          </form>
        </FormModal>
      )}
    </div>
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
        <label className="flex items-center gap-2">
          {t('web.orders.tickProvince')}
          <select aria-label={t('web.orders.tickProvince')} className="rounded border px-2 py-1" value="" onChange={(e) => {
            const wanted = (cities.data ?? []).filter((c) => c.provinceId === e.target.value).map((c) => c.id)
            if (wanted.length > 0) setChosen(new Set([...current, ...wanted]))
          }}>
            <option value="">—</option>
            {(provinces.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      )}
      <div className="grid max-h-[45vh] gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {(cities.data ?? []).map((c) => (
          <label key={c.id} className="flex items-center gap-1">
            <input type="checkbox" checked={current.has(c.id)} onChange={() => toggle(c.id)} />
            {c.name}
            {ofOthers.has(c.id) && <em className="text-xs text-slate-600">({t('web.orders.cityNow', { warehouse: ofOthers.get(c.id)! })})</em>}
          </label>
        ))}
      </div>
      <div className="text-end"><button className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !served.data} onClick={() => void action.run(() => admin.setWarehouseCities(warehouse.id, [...current]))}>
        {t('web.orders.saveCities')}
      </button></div>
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
        <div key={s.userId} className="flex items-center gap-3">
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
