import { iraqTime } from '../components/when.ts'
import { LoadState } from '../components/states.tsx'
import { Facts, PageHead, Status } from '../components/PageHead.tsx'
import { BulkBar, BulkResultNote, runEach, SelectAll, useSelection, type BulkResult } from '../components/selection.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Field } from '../components/Field.tsx'
import { useCallback, useState } from 'react'
import { AdminApi, approves, can, Permissions, type Driver, type Me, type Order } from '../api/admin.ts'
import { DeliveryIssues } from '../components/DeliveryIssues.tsx'
import { FinalizeOrder } from '../components/FinalizeOrder.tsx'
import { t, type TextKey } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { WarehouseStock } from '../components/WarehouseStock.tsx'
import { SendForApproval } from '../components/WorkApprovals.tsx'
import { unitLabel } from './productView.ts'

const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const filters = ['', 'placed', 'preparing', 'ready', 'handed_over', 'cancelled']

// Warehouse work (plan step 2.3): the orders of the warehouses the user works in. Start preparing, say what was really prepared (less than
// ordered needs a reason), hand the order to a driver. The server checks every step again and allows only the orders of the user's warehouses.
// Step 5.102: the drivers of the order's warehouse (the ones that are staff of it); when none is, every driver, so an order is never stuck.
export function driversOf(all: Driver[], warehouseId: string): Driver[] {
  const own = all.filter((d) => d.warehouseIds?.includes(warehouseId))
  return own.length > 0 ? own : all
}

export function WarehousePage({ admin, me }: { admin: AdminApi; me?: Me }) {
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [number, setNumber] = useState('')   // kept: an order that is finished leaves the list while its window is still open
  const orders = useLoad(useCallback(() => admin.warehouseOrders(status), [admin, status]))
  // Many orders to one driver (step 5.173): only what is ready can be ticked, and each order goes through the same call and rule as its own button.
  const ready = (orders.data ?? []).filter((o) => o.status === 'ready')
  const selection = useSelection(ready.map((o) => o.id))
  const chosen = ready.filter((o) => selection.has(o.id))
  const drivers = useLoad(useCallback(() => admin.drivers().catch(() => [] as Driver[]), [admin]))
  const offered = chosen.reduce<Driver[] | null>((all, o) => { const own = driversOf(drivers.data ?? [], o.warehouseId); return all ? all.filter((d) => own.some((x) => x.id === d.id)) : own }, null) ?? []
  const [driver, setDriver] = useState('')
  const [bulk, setBulk] = useState<BulkResult | null>(null)
  const [busy, setBusy] = useState(false)
  async function handOverChosen() {
    setBusy(true)
    setBulk(null)
    const result = await runEach(chosen, (o) => o.number, (o) => admin.handOver(o.id, driver))
    setBusy(false)
    setBulk({ done: result.done, problems: result.failed.map((f) => f.text) })
    selection.set(result.failed.map((f) => f.row.id))
    orders.reload()
  }

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.warehouse.title')} />
      <div className="toolbar">
        <Field><select aria-label={t('web.warehouse.filter')} className="rounded border px-2 py-1 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setOpen(null) }}>
          {filters.map((f) => (
            <option key={f} value={f}>
              {f === '' ? t('web.warehouse.open') : t(`web.orders.status.${f}` as TextKey)}
            </option>
          ))}
        </select></Field>
      </div>
      <LoadState load={orders} empty={t('web.warehouse.none')} />
      {orders.data && orders.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              {ready.length > 0 && <th className="tick-cell"><SelectAll ids={ready.map((o) => o.id)} ticked={selection.ticked} onChange={selection.set} /></th>}
              <th className="py-2">{t('web.orders.number')}</th>
              <th>{t('web.orders.customer')}</th>
              <th>{t('web.orders.warehouse')}</th>
              <th>{t('web.orders.status')}</th>
              <th>{t('web.orders.date')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {orders.data.map((o) => (
              <tr key={o.id} className="border-b">
                {ready.length > 0 && <td className="tick-cell">{o.status === 'ready' && <input type="checkbox" aria-label={t('web.bulk.tick', { name: o.number })} checked={selection.has(o.id)} onChange={() => selection.toggle(o.id)} />}</td>}
                <td className="py-2">{o.number}</td>
                <td>
                  {o.customerCode} · {o.customerName}
                </td>
                <td>{o.warehouseName}</td>
                <td><Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status></td>
                <td>{o.createdAt.slice(0, 10)}</td>
                <td className="text-end">
                  <button className="tool-button" aria-label={t('web.orders.details', { number: o.number })} onClick={() => { setOpen(o.id); setNumber(o.number) }}>
                    {t('web.orders.view')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <BulkResultNote result={bulk} />
      <BulkBar count={chosen.length} onClear={selection.clear}>
        <Field><select aria-label={t('web.orders.driver')} value={offered.some((d) => d.id === driver) ? driver : ''} onChange={(e) => setDriver(e.target.value)}>
          <option value="">{t('web.warehouse.chooseDriver')}</option>
          {offered.map((d) => <option key={d.id} value={d.id}>{d.email ?? d.id}</option>)}
        </select></Field>
        <button className="tool-button bg-brand-700" disabled={busy || !offered.some((d) => d.id === driver)} onClick={() => void handOverChosen()}>{t('web.warehouse.handOverMany', { count: chosen.length })}</button>
      </BulkBar>
      {open && (
        <FormModal title={t('web.orders.details', { number })} wide onClose={() => setOpen(null)}>
          <WorkOrder key={open} admin={admin} me={me} orderId={open} onChanged={orders.reload} />
        </FormModal>
      )}
      <h3 className="text-lg font-semibold">{t('web.issues.title')}</h3>
      <DeliveryIssues admin={admin} />
      <h3 className="text-lg font-semibold">{t('web.stock.title')}</h3>
      <WarehouseStock admin={admin} canEdit seesValue={!!me && can(me, ...Permissions.costs)} />
    </section>
  )
}

function WorkOrder({ admin, me, orderId, onChanged }: { admin: AdminApi; me?: Me; orderId: string; onChanged: () => void }) {
  const order = useLoad(useCallback(() => admin.warehouseOrder(orderId), [admin, orderId]))
  const drivers = useLoad(useCallback(() => admin.drivers(), [admin]))
  const action = useAction(() => {
    order.reload()
    onChanged()
  })
  const [quantities, setQuantities] = useState<Record<number, string>>({})
  const [reasons, setReasons] = useState<Record<number, string>>({})
  const [driver, setDriver] = useState('')
  const o: Order | null = order.data

  // What was prepared, by line; empty means "as ordered".
  const prepared = (lineNo: number, ordered: number) => (quantities[lineNo] === undefined || quantities[lineNo] === '' ? ordered : Number(quantities[lineNo]))
  const lines = (o?.items ?? []).map((l) => ({ line: l, quantity: prepared(l.lineNo, l.quantity) }))
  const valid = lines.every((l) => Number.isFinite(l.quantity) && l.quantity >= 0 && l.quantity <= l.line.quantity && (l.quantity === l.line.quantity || (reasons[l.line.lineNo] ?? '').trim() !== ''))
  const short = lines.some((l) => l.quantity < l.line.quantity && (reasons[l.line.lineNo] ?? '').trim() === '')

  function ready() {
    void action.run(() =>
      admin.markReady(orderId, lines.map((l) => ({ lineNo: l.line.lineNo, quantity: l.quantity, reason: l.quantity < l.line.quantity ? (reasons[l.line.lineNo] ?? '').trim() : null }))),
    )
  }

  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      {(order.error ?? action.error) && <p role="alert" className="text-red-700">{order.error ?? action.error}</p>}
      {o && (
        <>
          <Facts items={[
            [t('web.orders.customer'), `${o.customerCode} · ${o.customerName}`],
            [t('web.orders.warehouse'), o.warehouseName],
            [t('web.orders.status'), <Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status>],
            [t('web.orders.driver'), o.driverEmail],
            [t('web.orders.note'), o.note],
          ]} />
          <div className="table-scroll"><table className="w-full text-start">
            <thead>
              <tr className="border-b">
                <th className="py-1">{t('web.orders.product')}</th>
                <th>{t('web.orders.quantity')}</th>
                <th>{t('web.orders.prepared')}</th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((l) => (
                <tr key={l.lineNo} className="border-b align-top">
                  <td className="py-1">
                    {l.productCode} · {l.productName}
                  </td>
                  <td>
                    {money(l.quantity)} {unitLabel(l.unit)}
                    {(l.bonus ?? 0) > 0 && <span className={l.bonusOverLimit ? 'font-semibold text-red-700' : 'text-emerald-700'} title={l.bonusOverLimit ? t('web.finalize.overLimit') : undefined}> +{money(l.bonus!)} {t('web.finalize.bonus')}</span>}
                  </td>
                  <td>
                    {o.status === 'preparing' ? (
                      <div className="flex flex-wrap gap-2">
                        <input aria-label={t('web.warehouse.quantityFor', { code: l.productCode })} type="number" min={0} max={l.quantity} step="any" className="w-24 rounded border px-2 py-1" placeholder={String(l.quantity)} value={quantities[l.lineNo] ?? ''} onChange={(e) => setQuantities({ ...quantities, [l.lineNo]: e.target.value })} />
                        {prepared(l.lineNo, l.quantity) < l.quantity && (
                          <input aria-label={t('web.warehouse.reasonFor', { code: l.productCode })} placeholder={t('web.orders.shortage')} maxLength={300} className="min-w-48 rounded border px-2 py-1" value={reasons[l.lineNo] ?? ''} onChange={(e) => setReasons({ ...reasons, [l.lineNo]: e.target.value })} />
                        )}
                      </div>
                    ) : l.preparedQuantity == null ? (
                      ''
                    ) : (
                      `${money(l.preparedQuantity)}${l.shortageReason ? ` (${l.shortageReason})` : ''}`
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {me && can(me, ...Permissions.finalizeOrders) && (o.status === 'placed' || o.status === 'preparing') && (
            <FinalizeOrder key={`${o.id}-${o.finalizedAt ?? ''}`} admin={admin} order={o} onDone={() => { order.reload(); onChanged() }} />
          )}
          {o.status === 'placed' && (
            <button className="tool-button bg-brand-700" disabled={action.busy} onClick={() => void action.run(() => admin.startPreparing(orderId))}>
              {t('web.warehouse.start')}
            </button>
          )}
          {o.status === 'preparing' && (
            <>
              {short && <p className="text-amber-700">{t('web.warehouse.needReason')}</p>}
              <button className="tool-button bg-brand-700" disabled={action.busy || !valid} onClick={ready}>
                {t('web.warehouse.ready')}
              </button>
            </>
          )}
          {o.status === 'ready' && (
            <div className="flex flex-wrap items-center gap-2">
              <Field><select aria-label={t('web.orders.driver')} className="rounded border px-2 py-1" value={driver} onChange={(e) => setDriver(e.target.value)}>
                <option value="">{t('web.warehouse.chooseDriver')}</option>
                {driversOf(drivers.data ?? [], o.warehouseId).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.email ?? d.id}
                  </option>
                ))}
              </select></Field>
              <button className="tool-button bg-brand-700" disabled={action.busy || !driver} onClick={() => void action.run(() => admin.handOver(orderId, driver))}>
                {t('web.warehouse.handOver')}
              </button>
              {action.code === 'UNBATCHED_APPROVAL_REQUIRED' && (me && approves(me, 'unbatched_handover')
                ? <button className="tool-button" disabled={action.busy || !driver} onClick={() => void action.run(() => admin.handOver(orderId, driver, true))}>{t('web.work.letGo')}</button>
                : <div className="w-full"><SendForApproval admin={admin} request={() => ({ kind: 'unbatched_handover', orderId })} /></div>)}
              {drivers.data?.length === 0 && <span className="text-amber-700">{t('web.warehouse.noDrivers')}</span>}
            </div>
          )}
          {o.history && (
            <div>
              <p className="font-semibold">{t('web.orders.history')}</p>
              {o.history.map((h, i) => (
                <p key={i} className="text-slate-600">
                  {iraqTime().format(new Date(h.at))} · {t(`web.orders.status.${h.status}` as TextKey)} · {h.actorEmail ?? ''}{h.note ? ` · ${h.note}` : ''}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
