import { useCallback, useState, type FormEvent } from 'react'
import { ArrowRight, Plus, X } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type PurchaseOrder, type PurchaseOrderDetail, type PurchaseOrderItem, type PurchaseStatus, type PurchasingOptions, type Supplier } from '../api/admin.ts'
import { purchaseOrderSheet } from './documentData.ts'
import { PaperButton } from './PaperButton.tsx'
import { t, type TextKey } from '../i18n.ts'
import { ask, confirmAction } from './ask.tsx'
import { Badge, type Tone } from './Badge.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { amount, money } from './money.ts'
import { AddButton, Card, Facts, PageHead, Share } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { DocNumber, ltr, MoreRows } from './purchaseParts.tsx'
import { lineAmount, parsePrice, parseQuantity } from './quantity.ts'
import { LoadFailed, LoadState, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { usePages } from './usePages.ts'
import { iraqTime } from './when.ts'

const statuses = ['draft', 'submitted', 'approved', 'receivable', 'rejected', 'closed', 'cancelled'] as const
const tones: Record<PurchaseStatus, Tone> = { draft: 'neutral', submitted: 'warn', approved: 'info', rejected: 'bad', closed: 'good', cancelled: 'neutral' }
const noFilter = { status: '', supplierId: '', q: '' }

export const PurchaseBadge = ({ status }: { status: PurchaseStatus }) => <Badge tone={tones[status]}>{t(`web.buy.status.${status}`)}</Badge>

/** Orders to suppliers: a draft is sent, the finance manager approves it, the goods come (plan step 5.152). */
export function PurchaseOrders({ admin, me, onNew, onEdit, onReceive, onChanged }: { admin: AdminApi; me: Me; onNew: () => void; onEdit: (order: PurchaseOrderDetail) => void; onReceive: (orderId: string) => void; onChanged: () => void }) {
  const prices = can(me, ...Permissions.purchasePrices)
  const [typed, setTyped] = useState(noFilter)
  const [filter, setFilter] = useState(noFilter)
  const [open, setOpen] = useState<string | null>(null)
  const suppliers = useLoad(useCallback(() => admin.suppliers(), [admin]))
  const list = usePages(useCallback((before?: number) => admin.purchaseOrders(filter, before), [admin, filter]))
  const filtered = filter !== noFilter
  const choose = (next: typeof noFilter) => { setTyped(next); setFilter(next) }
  return (
    <Block title={t('web.soon.tabPo')} hint={t('web.soon.poHint')} end={can(me, ...Permissions.managePurchasing) && <AddButton label={t('web.soon.newPo')} onClick={onNew} />}>
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setFilter({ ...typed }) }}>
        <Field><input type="search" aria-label={t('web.buy.searchOrder')} maxLength={100} value={typed.q} onChange={(e) => setTyped({ ...typed, q: e.target.value })} /></Field>
        <Field><select aria-label={t('web.payments.status')} value={typed.status} onChange={(e) => choose({ ...typed, status: e.target.value })}><option value="">{t('web.payments.all')}</option>{statuses.map((s) => <option key={s} value={s}>{t(`web.buy.status.${s}`)}</option>)}</select></Field>
        <Field><select aria-label={t('web.soon.supplier')} value={typed.supplierId} onChange={(e) => choose({ ...typed, supplierId: e.target.value })}><option value="">{t('web.buy.allSuppliers')}</option>{suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <button className="tool-button">{t('web.action.search')}</button>
        {filtered && <button type="button" className="tool-button" onClick={() => choose(noFilter)}>{t('web.state.clearFilters')}</button>}
      </form>
      <LoadState load={list.first} empty={t(filtered ? 'web.buy.noneFound' : 'web.buy.noOrders')} />
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.tabPo')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.payments.status')}</th><th>{t('web.soon.supplier')}</th>{prices && <th>{t('web.buy.lineTotal')}</th>}<th>{t('web.soon.progress')}</th><th>{t('web.soon.destination')}</th><th>{t('web.soon.expectedDate')}</th></tr></thead>
          <tbody>{list.rows.map((o) => (
            <tr key={o.id}>
              <td><DocNumber number={o.number} date={o.date} onOpen={() => setOpen(o.id)} /></td><td><PurchaseBadge status={o.status} /></td><td>{o.supplierName}</td>
              {prices && <td className="whitespace-nowrap">{o.total === null ? '—' : money(o.total, o.currency)}</td>}
              <td className="whitespace-nowrap">{t('web.buy.receivedOf', { received: amount(o.received), ordered: amount(o.ordered) })}<Share value={o.received} of={o.ordered} /></td>
              <td>{o.warehouseName}</td><td>{o.expectedDate ? <bdi dir="ltr" className={`whitespace-nowrap ${o.expectedDate < iraqToday() && o.status === 'approved' && o.received < o.ordered ? 'text-red-700' : ''}`}>{o.expectedDate}</bdi> : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <MoreRows list={list} />
      {open && <OrderWindow admin={admin} me={me} id={open} onEdit={onEdit} onReceive={onReceive} onClose={() => setOpen(null)} onChanged={() => { list.first.reload(); onChanged() }} />}
    </Block>
  )
}

function OrderWindow({ admin, me, id, onEdit, onReceive, onClose, onChanged }: {
  admin: AdminApi; me: Me; id: string; onEdit: (order: PurchaseOrderDetail) => void; onReceive: (orderId: string) => void; onClose: () => void; onChanged: () => void
}) {
  const load = useLoad(useCallback(() => admin.purchaseOrder(id), [admin, id]))
  const options = useLoad(useCallback(() => admin.purchasingOptions(), [admin]))
  const action = useAction(() => { load.reload(); onChanged() })
  const order = load.data?.order
  return (
    <FormModal title={order ? `${t('web.soon.po')} ${ltr(order.number)}` : t('web.soon.po')} wide onClose={onClose}>
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {!load.data && !load.error && <Skeleton />}
      {load.data && order && (
        <div className="space-y-5 text-sm">
          <Facts items={[
            [t('web.payments.status'), <span key="s"><PurchaseBadge status={order.status} />{order.firstApprovedBy && <span className="block text-xs text-slate-600">{t('web.approve.firstBy', { name: ltr(order.firstApprovedBy) })}</span>}</span>], [t('web.soon.supplier'), order.supplierName], [t('web.soon.destination'), order.warehouseName],
            [t('web.soon.orderDate'), <bdi key="d" dir="ltr">{order.date}</bdi>], [t('web.soon.expectedDate'), order.expectedDate && <bdi key="e" dir="ltr">{order.expectedDate}</bdi>],
            [t('web.buy.lineTotal'), order.total === null ? null : money(order.total, order.currency)], [t('web.payments.note'), order.note],
          ]} />
          <OrderItems detail={load.data} mayChange={order.status === 'approved' && can(me, ...Permissions.approveFinance)} busy={action.busy} onChange={(item, quantity, reason) => void action.run(() => admin.changePurchaseQuantity(order.id, item.id, quantity, reason))} />
          <PaperButton admin={admin} sheet={() => purchaseOrderSheet(load.data!)} /><OrderActions detail={load.data} me={me} busy={action.busy} mayReceive={options.data?.warehouses.some((w) => w.id === order.warehouseId && w.mayReceive) ?? false} onEdit={onEdit} onReceive={onReceive}
            onStatus={(status, note) => void action.run(() => admin.setPurchaseStatus(order.id, status, note, order.version))} />
          {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
          <section className="space-y-2" aria-label={t('web.payments.history')}>
            <h3 className="font-semibold">{t('web.payments.history')}</h3>
            <ul className="space-y-1">{load.data.events.map((e, i) => (
              <li key={i}>{t(e.action === 'created' || e.action === 'quantity_changed' || e.action === 'first_approval' ? `web.buy.event.${e.action}` : `web.buy.status.${e.action}`)} · <bdi dir="ltr">{e.actor ?? '—'}</bdi> · {iraqTime().format(new Date(e.at))}{e.note && <span className="block text-slate-600">{e.note}</span>}</li>
            ))}</ul>
          </section>
        </div>
      )}
    </FormModal>
  )
}

function OrderItems({ detail, mayChange, busy, onChange }: { detail: PurchaseOrderDetail; mayChange: boolean; busy: boolean; onChange: (item: PurchaseOrderItem, quantity: number, reason: string) => void }) {
  const { order, items } = detail
  const prices = order.total !== null
  async function change(item: PurchaseOrderItem) {
    const values = await ask({
      title: t('web.buy.changeQuantityOf', { name: item.productName }), confirm: t('web.buy.changeQuantity'),
      fields: [
        { label: t('web.buy.quantity'), required: true, initial: String(item.quantity), check: (v) => { const q = parseQuantity(v); return !q ? t('web.error.badData') : q < item.received ? t('web.buy.lessThanReceived', { quantity: amount(item.received) }) : null } },
        { label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 },
      ],
    })
    if (values) onChange(item, parseQuantity(values[0]!)!, values[1]!)
  }
  return (
    <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.soon.sectionGoods')}>
      <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.buy.ordered')}</th><th>{t('web.buy.received')}</th>{prices && <><th>{t('web.buy.unitPrice')}</th><th>{t('web.buy.lineTotal')}</th></>}{mayChange && <th />}</tr></thead>
      <tbody>{items.map((i) => (
        <tr key={i.id}>
          <td>{i.productName}<span className="block text-slate-600"><bdi dir="ltr">{i.productCode}</bdi></span></td><td className="whitespace-nowrap">{amount(i.quantity)} {i.unit}</td><td>{amount(i.received)}</td>
          {prices && <><td className="whitespace-nowrap">{i.unitPrice === null ? '—' : money(i.unitPrice, order.currency)}</td><td className="whitespace-nowrap">{i.unitPrice === null ? '—' : money(lineAmount(i.quantity, i.unitPrice), order.currency)}</td></>}
          {mayChange && <td><button className="tool-button" disabled={busy} aria-label={t('web.buy.changeQuantityOf', { name: i.productName })} onClick={() => void change(i)}>{t('web.gl.edit')}</button></td>}
        </tr>
      ))}</tbody>
    </table></div>
  )
}

function OrderActions({ detail, me, busy, mayReceive, onEdit, onReceive, onStatus }: {
  detail: PurchaseOrderDetail; me: Me; busy: boolean; mayReceive: boolean; onEdit: (order: PurchaseOrderDetail) => void; onReceive: (orderId: string) => void; onStatus: (status: PurchaseStatus, note: string | null) => void
}) {
  const { order } = detail
  const manage = can(me, ...Permissions.managePurchasing)
  const approve = can(me, ...Permissions.approveFinance)
  const open = order.status === 'draft' || order.status === 'rejected'
  async function step(status: PurchaseStatus, label: TextKey, reason: boolean, text?: string) {
    if (!reason) return (await confirmAction({ title: `${t(label)}: ${ltr(order.number)}`, text, confirm: t(label) })) && onStatus(status, null)
    const values = await ask({ title: `${t(label)}: ${ltr(order.number)}`, text, confirm: t(label), danger: status !== 'closed', fields: [{ label: t('web.buy.why'), required: true, multiline: true, maxLength: 500 }] })
    if (values) onStatus(status, values[0]!)
  }
  const button = (show: boolean, status: PurchaseStatus, label: TextKey, look: string, reason: boolean, text?: string) =>
    show && <button className={`tool-button ${look}`} disabled={busy} onClick={() => void step(status, label, reason, text)}>{t(label)}</button>
  return (
    <div className="flex flex-wrap gap-2">
      {button(open && manage, 'submitted', 'web.buy.action.submitted', 'bg-brand-700', false)}
      {open && manage && <button className="tool-button" disabled={busy} onClick={() => onEdit(detail)}>{t('web.gl.edit')}</button>}
      {button(order.status === 'submitted' && approve, 'approved', 'web.buy.action.approved', 'bg-brand-700', false, order.total === null ? undefined : `${order.supplierName} · ${money(order.total, order.currency)}`)}
      {button(order.status === 'submitted' && approve, 'rejected', 'web.buy.action.rejected', 'danger-button', true)}
      {order.status === 'approved' && mayReceive && order.received < order.ordered && <button className="tool-button bg-brand-700" onClick={() => onReceive(order.id)}>{t('web.buy.receive')}</button>}
      {button(order.status === 'approved' && manage, 'closed', 'web.buy.action.closed', '', true, t('web.buy.closeHint'))}
      {button(order.status === 'closed' && approve, 'approved', 'web.buy.action.reopen', '', false)}
      {button(manage && (open || order.status === 'submitted' || (order.status === 'approved' && order.received === 0)), 'cancelled', 'web.buy.action.cancelled', 'danger-button', true)}
    </div>
  )
}

interface Line { key: string; productId: string; quantity: string; price: string }
const emptyLine = (): Line => ({ key: crypto.randomUUID(), productId: '', quantity: '', price: '' })

export function PurchaseOrderForm({ admin, order, onDone, onBack }: { admin: AdminApi; order: PurchaseOrderDetail | null; onDone: (message: string) => void; onBack: () => void }) {
  const load = useLoad(useCallback(async () => { const [suppliers, options] = await Promise.all([admin.suppliers(), admin.purchasingOptions()]); return { suppliers, options } }, [admin]))
  return (
    <section className="space-y-6">
      <PageHead title={order ? t('web.buy.editOrder', { number: ltr(order.order.number) }) : t('web.soon.newPo')}><button className="tool-button" onClick={onBack}><ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />{t('web.ask.back')}</button></PageHead>
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {!load.data && !load.error && <Skeleton />}
      {load.data && <OrderFields admin={admin} old={order} suppliers={load.data.suppliers} options={load.data.options} onDone={onDone} />}
    </section>
  )
}

function OrderFields({ admin, old, suppliers, options, onDone }: { admin: AdminApi; old: PurchaseOrderDetail | null; suppliers: Supplier[]; options: PurchasingOptions; onDone: (message: string) => void }) {
  const today = iraqToday()
  const was: PurchaseOrder | undefined = old?.order
  const [id] = useState(() => was?.id ?? crypto.randomUUID())
  const [head, setHead] = useState({
    supplierId: was?.supplierId ?? '', warehouseId: was?.warehouseId ?? (options.warehouses.length === 1 ? options.warehouses[0]!.id : ''), currency: was?.currency ?? 'IQD', date: was?.date ?? today, expectedDate: was?.expectedDate ?? '', note: was?.note ?? '',
  })
  const [lines, setLines] = useState<Line[]>(() => old?.items.map((i) => ({ key: i.id, productId: i.productId, quantity: String(i.quantity), price: String(i.unitPrice ?? '') })) ?? [emptyLine()])
  const action = useAction()
  const read = lines.map((l) => ({ ...l, q: parseQuantity(l.quantity), p: l.price.trim() ? parsePrice(l.price, head.currency) : null }))
  const good = read.every((l) => l.productId && l.q && l.p !== null) && lines.length > 0
  const total = read.reduce((sum, l) => sum + lineAmount(l.q ?? 0, l.p ?? 0), 0)
  const set = (key: string, change: Partial<Line>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const named = (field: TextKey, i: number) => t('web.buy.lineOf', { field: t(field), number: i + 1 })
  async function submit(event: FormEvent) {
    event.preventDefault()
    const saved = await action.run(async () => {
      await admin.savePurchaseOrder({
        id, version: was?.version ?? null, supplierId: head.supplierId, warehouseId: head.warehouseId, currency: head.currency, date: head.date, expectedDate: head.expectedDate || null, note: head.note.trim() || null,
        items: read.map((l) => ({ productId: l.productId, quantity: l.q!, unitPrice: l.p! })),
      })
      return true
    })
    if (saved) onDone(t('web.buy.orderSaved'))
  }
  return (
    <form className="space-y-5 text-sm" onSubmit={(e) => void submit(e)}>
      <Card title={t('web.soon.sectionOrder')}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field><select required aria-label={t('web.soon.supplier')} value={head.supplierId} onChange={(e) => setHead({ ...head, supplierId: e.target.value, currency: suppliers.find((s) => s.id === e.target.value)?.currency ?? head.currency })}>
            <option value="">—</option>{suppliers.filter((s) => s.isActive || s.id === head.supplierId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></Field>
          <Field><select required aria-label={t('web.soon.destination')} value={head.warehouseId} onChange={(e) => setHead({ ...head, warehouseId: e.target.value })}><option value="">—</option>{options.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
          <Field><select aria-label={t('web.daily.currency')} value={head.currency} onChange={(e) => setHead({ ...head, currency: e.target.value })}><option>IQD</option><option>USD</option></select></Field>
          <Field><input type="date" required max={today} aria-label={t('web.soon.orderDate')} value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
          <Field><input type="date" min={head.date} aria-label={t('web.soon.expectedDate')} value={head.expectedDate} onChange={(e) => setHead({ ...head, expectedDate: e.target.value })} /></Field>
          <Field><input aria-label={t('web.payments.note')} maxLength={500} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} /></Field>
        </div>
      </Card>
      <Card title={t('web.soon.sectionGoods')} actions={<button type="button" className="tool-button" onClick={() => setLines([...lines, emptyLine()])}><Plus className="size-4" aria-hidden="true" />{t('web.gl.addLine')}</button>}>
        <div className="space-y-3">{read.map((l, i) => (
          <div key={l.key} className="grid items-start gap-3 border-b pb-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Field><select required aria-label={named('web.buy.product', i)} value={l.productId} onChange={(e) => set(l.key, { productId: e.target.value })}>
              <option value="">—</option>{options.products.filter((p) => p.id === l.productId || !lines.some((x) => x.productId === p.id)).map((p) => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
            </select></Field>
            <Field><input type="number" dir="ltr" required min={0} step="any" aria-label={named('web.buy.quantity', i)} value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value })} /></Field>
            <Field problem={l.price.trim() && l.p === null ? t('web.money.invalid', { currency: head.currency }) : null}><input inputMode="decimal" dir="ltr" required aria-label={named('web.buy.unitPrice', i)} value={l.price} onChange={(e) => set(l.key, { price: e.target.value })} /></Field>
            <p className="self-end py-2 font-semibold whitespace-nowrap">{l.q && l.p !== null ? money(lineAmount(l.q, l.p), head.currency) : '—'}</p>
            <button type="button" className="icon-button self-end" disabled={lines.length === 1} aria-label={t('web.buy.removeLine', { number: i + 1 })} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><X className="size-4" aria-hidden="true" /></button>
          </div>
        ))}</div>
        <p className="text-base font-semibold">{t('web.buy.lineTotal')}: {money(Math.round(total * 1000) / 1000, head.currency)}</p>
      </Card>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <button className="tool-button bg-brand-700" disabled={action.busy || !good || !head.supplierId || !head.warehouseId}>{t('web.places.save')}</button>
    </form>
  )
}
